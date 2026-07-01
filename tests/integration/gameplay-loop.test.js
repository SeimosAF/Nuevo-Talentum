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
  if (!socket.connected) return;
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
    app,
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

async function registerFieldAgent(socket, nickname, team) {
  const syncPromise = waitForEvent(socket, 'game:state_sync');
  const packetPromise = waitForEvent(socket, 'packet:assigned');
  socket.emit('player:register', { nickname, team });

  const [sync, packet] = await Promise.all([syncPromise, packetPromise]);
  return { player: sync.player, packet };
}

test('correct packet submission emits fragment, progress, and next packet assignment', async () => {
  const harness = await createGameLoopHarness();
  let captainSocket;
  let agentSocket;
  try {
    captainSocket = await connectClient(harness.port);
    const captainPlayer = await registerPlayer(captainSocket, 'Cap', 'Alpha');
    harness.playersByToken.get(captainPlayer.token).role = 'captain';

    const captainReconnectPromise = waitForEvent(captainSocket, 'game:state_sync');
    captainSocket.emit('player:reconnect', { token: captainPlayer.token });
    await captainReconnectPromise;

    agentSocket = await connectClient(harness.port);
    const { player: agentPlayer, packet } = await registerFieldAgent(agentSocket, 'Nova', 'Alpha');

    assert.equal(packet.playerId, agentPlayer.id);
    assert.equal(packet.team, 'Alpha');
    assert.equal(harness.state.activePackets.has(packet.id), true);

    const fragmentPromise = waitForEvent(captainSocket, 'fragment:new');
    const progressPromiseAgent = waitForEvent(agentSocket, 'team:progress_update');
    const progressPromiseCaptain = waitForEvent(captainSocket, 'team:progress_update');
    const resultPromise = waitForEvent(agentSocket, 'packet:result');
    const nextPacketPromise = waitForEvent(agentSocket, 'packet:assigned');

    agentSocket.emit('packet:submit', { packetId: packet.id, answer: packet.plaintext });

    const result = await resultPromise;
    const fragment = await fragmentPromise;
    const progressAgent = await progressPromiseAgent;
    const progressCaptain = await progressPromiseCaptain;
    const nextPacket = await nextPacketPromise;

    assert.deepEqual(result, {
      correct: true,
      packetId: packet.id,
      message: 'Correct submission.',
    });
    assert.equal(harness.state.activePackets.has(packet.id), false);
    assert.equal(nextPacket.playerId, agentPlayer.id);
    assert.equal(nextPacket.team, 'Alpha');
    assert.equal(nextPacket.id !== packet.id, true);
    assert.equal(harness.state.activePackets.has(nextPacket.id), true);
    assert.equal(fragment.word, packet.plaintext);
    assert.equal(fragment.agentNickname, 'Nova');
    assert.equal(fragment.agent, 'Nova');
    assert.equal(fragment.fragmentId.length > 0, true);
    assert.equal(typeof fragment.timestamp, 'number');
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

test('paused submit is rejected and packet remains active until resumed', async () => {
  const harness = await createGameLoopHarness();
  let agentSocket;
  try {
    agentSocket = await connectClient(harness.port);
    const { player: agentPlayer, packet } = await registerFieldAgent(agentSocket, 'Nova', 'Alpha');

    // pause the game
    harness.state.status = 'paused';

    let replacementPacket = null;
    let sawFragmentNew = false;
    let sawTeamProgress = false;
    let sawTeamLevelUp = false;
    let sawGameEnded = false;
    agentSocket.on('packet:assigned', nextPacket => {
      replacementPacket = nextPacket;
    });
    agentSocket.on('fragment:new', () => { sawFragmentNew = true; });
    agentSocket.on('team:progress_update', () => { sawTeamProgress = true; });
    agentSocket.on('team:level_up', () => { sawTeamLevelUp = true; });
    agentSocket.on('game:ended', () => { sawGameEnded = true; });

    // attempt to submit while paused
    const resultPromise = waitForEvent(agentSocket, 'packet:result');
    agentSocket.emit('packet:submit', { packetId: packet.id, answer: packet.plaintext });

    const result = await resultPromise;
    await new Promise(resolve => setTimeout(resolve, 100));

    // submission should be rejected and packet should remain active
    assert.equal(result.correct, false);
    assert.equal(harness.state.activePackets.has(packet.id), true);
    assert.equal(replacementPacket, null);

        // no side-effect events should have been emitted while paused
        assert.equal(sawFragmentNew, false);
        assert.equal(sawTeamProgress, false);
        assert.equal(sawTeamLevelUp, false);
        assert.equal(sawGameEnded, false);

    // resume the game and submit again — it should now process normally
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
    assert.equal(nextPacket.id !== packet.id, true);
    assert.equal(harness.state.activePackets.has(nextPacket.id), true);
  } finally {
    await disconnectClient(agentSocket);
    await harness.close();
  }
});

test('incorrect packet submission keeps the packet active', async () => {
  const harness = await createGameLoopHarness();
  let agentSocket;
  try {
    agentSocket = await connectClient(harness.port);
    const agentPlayer = await registerPlayer(agentSocket, 'Nova', 'Alpha');

    const packet = createPacketFactory({ words: ['payload'] }).nextPacket({
      team: 'Alpha',
      playerId: agentPlayer.id,
      cipherType: 'caesar',
    });
    harness.state.activePackets.set(packet.id, packet);

    const resultPromise = waitForEvent(agentSocket, 'packet:result');
    agentSocket.emit('packet:submit', { packetId: packet.id, answer: 'wrong' });

    const result = await resultPromise;

    assert.deepEqual(result, {
      correct: false,
      packetId: packet.id,
      message: 'Incorrect submission.',
    });
    assert.equal(harness.state.activePackets.has(packet.id), true);
  } finally {
    await disconnectClient(agentSocket);
    await harness.close();
  }
});
