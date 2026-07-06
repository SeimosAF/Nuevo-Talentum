import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import { Server as SocketIOServer } from 'socket.io';
import { io } from 'socket.io-client';

import { registerGameEvents } from '../../game/events.js';
import { createGameState } from '../../game/state.js';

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
  if (!socket || !socket.connected) return;
  const disconnected = new Promise(resolve => socket.once('disconnect', resolve));
  socket.disconnect();
  await disconnected;
}

async function createAdminHarness(adminAuthKey = 'dev-admin') {
  const app = http.createServer();
  const ioServer = new SocketIOServer(app);
  const state = createGameState({ thresholds: { 1: 2, 2: 3, 3: 4 } });
  const playersByToken = new Map();

  registerGameEvents(ioServer, { state, playersByToken, adminAuthKey });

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

async function registerPlayer(socket, nickname) {
  const syncPromise = waitForEvent(socket, 'game:state_sync');
  socket.emit('player:register', { nickname });
  const sync = await syncPromise;
  return sync.player;
}

async function authenticateAdmin(socket, key = 'dev-admin') {
  const authPromise = waitForEvent(socket, 'admin:authenticated');
  socket.emit('admin:authenticate', { key });
  await authPromise;
}

test('offline players do not receive active packets on admin:start', async () => {
  const harness = await createAdminHarness();
  let adminSocket;
  let alphaOnlineSocket;
  let alphaOfflineSocket;
  let omegaOneSocket;
  let omegaTwoSocket;

  try {
    adminSocket = await connectClient(harness.port);
    alphaOnlineSocket = await connectClient(harness.port);
    alphaOfflineSocket = await connectClient(harness.port);

    await authenticateAdmin(adminSocket);

    const onlinePlayer = await registerPlayer(alphaOnlineSocket, 'Alpha Online');
    const offlinePlayer = await registerPlayer(alphaOfflineSocket, 'Alpha Offline');
    omegaOneSocket = await connectClient(harness.port);
    omegaTwoSocket = await connectClient(harness.port);
    await registerPlayer(omegaOneSocket, 'Omega One');
    await registerPlayer(omegaTwoSocket, 'Omega Two');

    await disconnectClient(alphaOfflineSocket);

    const started = waitForEvent(adminSocket, 'game:started');
    adminSocket.emit('admin:start');
    await started;
    await new Promise(resolve => setTimeout(resolve, 120));

    const hasPacketForOffline = [...harness.state.activePackets.values()].some(p => p.playerId === offlinePlayer.id);
    assert.equal(hasPacketForOffline, false);
    const onlinePlayerAfterStart = harness.playersByToken.get(onlinePlayer.token);
    const hasPacketForOnline = [...harness.state.activePackets.values()].some(p => p.playerId === onlinePlayer.id);
    assert.equal(hasPacketForOnline, onlinePlayerAfterStart?.role === 'field_agent');

  } finally {
    await disconnectClient(omegaTwoSocket);
    await disconnectClient(omegaOneSocket);
    await disconnectClient(alphaOnlineSocket);
    await disconnectClient(adminSocket);
    await harness.close();
  }
});
