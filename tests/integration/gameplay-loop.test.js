import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import { Server as SocketIOServer } from 'socket.io';
import { io } from 'socket.io-client';

import { WORD_DICTIONARY_WORDS } from '../../db/seed.js';
import { registerGameEvents } from '../../game/events.js';
import { createGameState } from '../../game/state.js';
import { createPacketFactory } from '../../game/packets.js';

function waitForEvent(socket, event, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      socket.off(event, onEvent);
      socket.off('connect_error', onError);
    };

    const onEvent = payload => {
      cleanup();
      resolve(payload);
    };

    const onError = error => {
      cleanup();
      reject(error);
    };

    socket.once(event, onEvent);
    socket.once('connect_error', onError);
  });
}

async function connectClient(port) {
  const socket = io(`http://127.0.0.1:${port}`, {
    forceNew: true,
    reconnection: false,
    transports: ['websocket'],
  });

  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });

  return socket;
}

async function disconnectClient(socket) {
  if (!socket?.connected) return;
  const disconnected = new Promise(resolve => socket.once('disconnect', resolve));
  socket.disconnect();
  await disconnected;
}

async function createGameLoopHarness() {
  const app = http.createServer();
  const ioServer = new SocketIOServer(app);
  const state = createGameState({ thresholds: { 1: 2, 2: 1, 3: 1 } });
  state.status = 'active';
  state.activePackets = new Map();
  const playersByToken = new Map();
  const packetFactory = createPacketFactory({ words: WORD_DICTIONARY_WORDS });

  registerGameEvents(ioServer, { state, playersByToken, packetFactory });

  await new Promise((resolve, reject) => {
    app.listen(0, '127.0.0.1');
    app.once('listening', resolve);
    app.once('error', reject);
  });

  const { port } = app.address();

  return {
    ioServer,
    state,
    playersByToken,
    port,
    async close() {
      await new Promise((resolve, reject) => ioServer.close(err => (err ? reject(err) : resolve())));
    },
  };
}

async function registerPlayer(socket, nickname, team) {
  const syncPromise = waitForEvent(socket, 'game:state_sync');
  socket.emit('player:register', { nickname, team });
  const sync = await syncPromise;
  return sync.player;
}

async function registerFieldAgent(socket, nickname, team, playersByToken) {
  const registered = await registerPlayer(socket, nickname, team);
  const storedPlayer = playersByToken.get(registered.token);
  if (storedPlayer) {
    storedPlayer.team = team;
    storedPlayer.role = 'field_agent';
  }

  const syncPromise = waitForEvent(socket, 'game:state_sync');
  const packetPromise = waitForEvent(socket, 'packet:assigned');
  socket.emit('player:reconnect', { token: registered.token });

  const [sync, packet] = await Promise.all([syncPromise, packetPromise]);
  return { player: sync.player, packet };
}

test('submission sends captain candidate and only approved+correct reviews progress the game', async () => {
  const harness = await createGameLoopHarness();
  let captainSocket;
  let agentSocket;
  try {
    captainSocket = await connectClient(harness.port);
    const captainPlayer = await registerPlayer(captainSocket, 'Cap', 'Alpha');
    const captainRecord = harness.playersByToken.get(captainPlayer.token);
    captainRecord.role = 'captain';
    captainRecord.team = 'Alpha';

    const captainReconnectPromise = waitForEvent(captainSocket, 'game:state_sync');
    captainSocket.emit('player:reconnect', { token: captainPlayer.token });
    await captainReconnectPromise;

    agentSocket = await connectClient(harness.port);
    const { player: agentPlayer, packet } = await registerFieldAgent(agentSocket, 'Nova', 'Alpha', harness.playersByToken);

    assert.equal(packet.playerId, agentPlayer.id);
    assert.equal(packet.team, 'Alpha');
    assert.equal(harness.state.activePackets.has(packet.id), true);

    const candidatePromise = waitForEvent(captainSocket, 'fragment:candidate');
    const resultPromise = waitForEvent(agentSocket, 'packet:result');
    const nextPacketPromise = waitForEvent(agentSocket, 'packet:assigned');

    agentSocket.emit('packet:submit', { packetId: packet.id, answer: packet.plaintext });

    const result = await resultPromise;
    const candidate = await candidatePromise;
    const nextPacket = await nextPacketPromise;

    assert.deepEqual(result, {
      accepted: true,
      correct: true,
      packetId: packet.id,
      message: 'Envío recibido. El capitán lo revisará.',
    });
    assert.equal(harness.state.activePackets.has(packet.id), false);
    assert.equal(nextPacket.playerId, agentPlayer.id);
    assert.equal(nextPacket.team, 'Alpha');
    assert.notEqual(nextPacket.id, packet.id);
    assert.equal(harness.state.activePackets.has(nextPacket.id), true);

    assert.equal(candidate.submittedText, packet.plaintext.toUpperCase());
    assert.equal(candidate.agentNickname, 'Nova');
    assert.equal(Object.hasOwn(candidate, 'correct'), false);
    assert.equal(candidate.fragmentId.length > 0, true);

    assert.equal(harness.state.teams.Alpha.brute_force_progress, 0);

    const progressPromiseAgent = waitForEvent(agentSocket, 'team:progress_update');
    const progressPromiseCaptain = waitForEvent(captainSocket, 'team:progress_update');
    const reviewResultPromise = waitForEvent(captainSocket, 'captain:review_result');
    captainSocket.emit('captain:review_fragment', {
      fragmentId: candidate.fragmentId,
      decision: 'approve',
    });

    const reviewResult = await reviewResultPromise;
    const progressAgent = await progressPromiseAgent;
    const progressCaptain = await progressPromiseCaptain;

    assert.equal(reviewResult.accepted, true);
    assert.equal(reviewResult.correct, true);
    assert.equal(reviewResult.progressed, true);
    assert.deepEqual(progressAgent, {
      teamId: 'Alpha',
      progress: 50,
      level: 1,
    });
    assert.deepEqual(progressCaptain, progressAgent);
  } finally {
    await disconnectClient(captainSocket);
    await disconnectClient(agentSocket);
    await harness.close();
  }
});

test('captain approval while paused is rejected without consuming the candidate', async () => {
  const harness = await createGameLoopHarness();
  let captainSocket;
  let agentSocket;
  try {
    captainSocket = await connectClient(harness.port);
    const captainPlayer = await registerPlayer(captainSocket, 'Cap', 'Alpha');
    const captainRecord = harness.playersByToken.get(captainPlayer.token);
    captainRecord.role = 'captain';
    captainRecord.team = 'Alpha';
    const captainReconnectPromise = waitForEvent(captainSocket, 'game:state_sync');
    captainSocket.emit('player:reconnect', { token: captainPlayer.token });
    await captainReconnectPromise;

    agentSocket = await connectClient(harness.port);
    const { packet } = await registerFieldAgent(agentSocket, 'Nova', 'Alpha', harness.playersByToken);

    const candidatePromise = waitForEvent(captainSocket, 'fragment:candidate');
    const resultPromise = waitForEvent(agentSocket, 'packet:result');
    const nextPacketPromise = waitForEvent(agentSocket, 'packet:assigned');
    agentSocket.emit('packet:submit', { packetId: packet.id, answer: packet.plaintext });

    const [candidate, submitResult, nextPacket] = await Promise.all([
      candidatePromise,
      resultPromise,
      nextPacketPromise,
    ]);

    assert.equal(submitResult.accepted, true);
    assert.equal(nextPacket.playerId.length > 0, true);

    harness.state.status = 'paused';
    let sawReviewedBroadcast = false;
    captainSocket.on('fragment:reviewed', () => {
      sawReviewedBroadcast = true;
    });

    const pausedReviewPromise = waitForEvent(captainSocket, 'captain:review_result');
    captainSocket.emit('captain:review_fragment', {
      fragmentId: candidate.fragmentId,
      decision: 'approve',
    });
    const pausedReview = await pausedReviewPromise;

    assert.equal(pausedReview.accepted, false);
    assert.match(pausedReview.message, /activa/i);
    assert.equal(harness.state.teams.Alpha.brute_force_progress, 0);
    assert.equal(sawReviewedBroadcast, false);

    harness.state.status = 'active';
    const progressPromise = waitForEvent(captainSocket, 'team:progress_update');
    const resumedReviewPromise = waitForEvent(captainSocket, 'captain:review_result');
    captainSocket.emit('captain:review_fragment', {
      fragmentId: candidate.fragmentId,
      decision: 'approve',
    });

    const resumedReview = await resumedReviewPromise;
    const progress = await progressPromise;
    assert.equal(resumedReview.accepted, true);
    assert.equal(resumedReview.progressed, true);
    assert.equal(progress.teamId, 'Alpha');
  } finally {
    await disconnectClient(captainSocket);
    await disconnectClient(agentSocket);
    await harness.close();
  }
});

test('paused submit is rejected and packet remains active until resumed', async () => {
  const harness = await createGameLoopHarness();
  let agentSocket;
  try {
    agentSocket = await connectClient(harness.port);
    const { player: agentPlayer, packet } = await registerFieldAgent(agentSocket, 'Nova', 'Alpha', harness.playersByToken);

    harness.state.status = 'paused';

    let replacementPacket = null;
    let sawCandidate = false;
    let sawTeamProgress = false;
    let sawTeamLevelUp = false;
    let sawGameEnded = false;
    agentSocket.on('packet:assigned', nextPacket => {
      replacementPacket = nextPacket;
    });
    agentSocket.on('fragment:candidate', () => { sawCandidate = true; });
    agentSocket.on('team:progress_update', () => { sawTeamProgress = true; });
    agentSocket.on('team:level_up', () => { sawTeamLevelUp = true; });
    agentSocket.on('game:ended', () => { sawGameEnded = true; });

    const resultPromise = waitForEvent(agentSocket, 'packet:result');
    agentSocket.emit('packet:submit', { packetId: packet.id, answer: packet.plaintext });

    const result = await resultPromise;
    await new Promise(resolve => setTimeout(resolve, 100));

    assert.equal(result.correct, false);
    assert.equal(harness.state.activePackets.has(packet.id), true);
    assert.equal(replacementPacket, null);
    assert.equal(sawCandidate, false);
    assert.equal(sawTeamProgress, false);
    assert.equal(sawTeamLevelUp, false);
    assert.equal(sawGameEnded, false);

    harness.state.status = 'active';

    const result2Promise = waitForEvent(agentSocket, 'packet:result');
    const nextPacketPromise = waitForEvent(agentSocket, 'packet:assigned');
    agentSocket.emit('packet:submit', { packetId: packet.id, answer: packet.plaintext });

    const result2 = await result2Promise;
    const nextPacket = await nextPacketPromise;

    assert.equal(result2.correct, true);
    assert.equal(harness.state.activePackets.has(packet.id), false);
    assert.equal(nextPacket.playerId, agentPlayer.id);
    assert.equal(nextPacket.team, 'Alpha');
    assert.notEqual(nextPacket.id, packet.id);
    assert.equal(harness.state.activePackets.has(nextPacket.id), true);
  } finally {
    await disconnectClient(agentSocket);
    await harness.close();
  }
});

test('incorrect submissions are cleared and reviewed by captain without progress', async () => {
  const harness = await createGameLoopHarness();
  let captainSocket;
  let agentSocket;
  try {
    captainSocket = await connectClient(harness.port);
    const captainPlayer = await registerPlayer(captainSocket, 'Cap', 'Alpha');
    const captainRecord = harness.playersByToken.get(captainPlayer.token);
    captainRecord.role = 'captain';
    captainRecord.team = 'Alpha';
    const captainReconnectPromise = waitForEvent(captainSocket, 'game:state_sync');
    captainSocket.emit('player:reconnect', { token: captainPlayer.token });
    await captainReconnectPromise;

    agentSocket = await connectClient(harness.port);
    const { packet } = await registerFieldAgent(agentSocket, 'Nova', 'Alpha', harness.playersByToken);

    const candidatePromise = waitForEvent(captainSocket, 'fragment:candidate');
    const resultPromise = waitForEvent(agentSocket, 'packet:result');
    const nextPacketPromise = waitForEvent(agentSocket, 'packet:assigned');
    agentSocket.emit('packet:submit', { packetId: packet.id, answer: 'incorrecto' });

    const result = await resultPromise;
    const candidate = await candidatePromise;
    const nextPacket = await nextPacketPromise;

    assert.equal(result.accepted, true);
    assert.equal(result.correct, false);
    assert.equal(harness.state.activePackets.has(packet.id), false);
    assert.ok(nextPacket);

    const reviewResultPromise = waitForEvent(captainSocket, 'captain:review_result');
    captainSocket.emit('captain:review_fragment', {
      fragmentId: candidate.fragmentId,
      decision: 'approve',
    });

    test('master override REQUESONDEPOLLA is accepted for active packets', async () => {
      const harness = await createGameLoopHarness();
      let captainSocket;
      let agentSocket;
      try {
        captainSocket = await connectClient(harness.port);
        const captainPlayer = await registerPlayer(captainSocket, 'Cap', 'Alpha');
        const captainRecord = harness.playersByToken.get(captainPlayer.token);
        captainRecord.role = 'captain';
        captainRecord.team = 'Alpha';
        const captainReconnectPromise = waitForEvent(captainSocket, 'game:state_sync');
        captainSocket.emit('player:reconnect', { token: captainPlayer.token });
        await captainReconnectPromise;

        agentSocket = await connectClient(harness.port);
        const { packet } = await registerFieldAgent(agentSocket, 'Nova', 'Alpha', harness.playersByToken);

        const candidatePromise = waitForEvent(captainSocket, 'fragment:candidate');
        const resultPromise = waitForEvent(agentSocket, 'packet:result');
        const nextPacketPromise = waitForEvent(agentSocket, 'packet:assigned');
        agentSocket.emit('packet:submit', { packetId: packet.id, answer: 'REQUESONDEPOLLA' });

        const result = await resultPromise;
        const candidate = await candidatePromise;
        const nextPacket = await nextPacketPromise;

        assert.equal(result.accepted, true);
        assert.equal(result.correct, true);
        assert.equal(candidate.submittedText, 'REQUESONDEPOLLA');
        assert.equal(Object.hasOwn(candidate, 'correct'), false);
        assert.ok(nextPacket);

        const reviewResultPromise = waitForEvent(captainSocket, 'captain:review_result');
        const progressPromise = waitForEvent(captainSocket, 'team:progress_update');
        captainSocket.emit('captain:review_fragment', {
          fragmentId: candidate.fragmentId,
          decision: 'approve',
        });
        const review = await reviewResultPromise;
        await progressPromise;

        assert.equal(review.accepted, true);
        assert.equal(review.correct, true);
        assert.equal(review.progressed, true);
      } finally {
        await disconnectClient(captainSocket);
        await disconnectClient(agentSocket);
        await harness.close();
      }
    });
    const review = await reviewResultPromise;

    assert.equal(review.accepted, true);
    assert.equal(review.correct, false);
    assert.equal(review.progressed, false);
    assert.equal(harness.state.teams.Alpha.brute_force_progress, 0);
  } finally {
    await disconnectClient(captainSocket);
    await disconnectClient(agentSocket);
    await harness.close();
  }
});
