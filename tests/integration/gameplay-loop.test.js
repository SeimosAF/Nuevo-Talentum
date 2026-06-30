import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import { Server as SocketIOServer } from 'socket.io';
import { io } from 'socket.io-client';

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

  registerGameEvents(ioServer, { state, playersByToken });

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

test('correct packet submission emits fragment and progress updates', async () => {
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
    const agentPlayer = await registerPlayer(agentSocket, 'Nova', 'Alpha');

    const packet = createPacketFactory({ words: ['root'] }).nextPacket({
      team: 'Alpha',
      playerId: agentPlayer.id,
      cipherType: 'caesar',
    });
    harness.state.activePackets.set(packet.id, packet);

    const fragmentPromise = waitForEvent(captainSocket, 'fragment:new');
    const progressPromiseAgent = waitForEvent(agentSocket, 'team:progress_update');
    const progressPromiseCaptain = waitForEvent(captainSocket, 'team:progress_update');
    const resultPromise = waitForEvent(agentSocket, 'packet:result');

    agentSocket.emit('packet:submit', { packetId: packet.id, answer: ' ROOT ' });

    const result = await resultPromise;
    const fragment = await fragmentPromise;
    const progressAgent = await progressPromiseAgent;
    const progressCaptain = await progressPromiseCaptain;

    assert.deepEqual(result, {
      correct: true,
      packetId: packet.id,
      message: 'Correct submission.',
    });
    assert.equal(harness.state.activePackets.has(packet.id), false);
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
