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

async function registerPlayer(socket, nickname, team) {
  const syncPromise = waitForEvent(socket, 'game:state_sync');
  socket.emit('player:register', { nickname, team });
  const sync = await syncPromise;
  return sync.player;
}

async function authenticateAdmin(socket, key = 'dev-admin') {
  const authPromise = waitForEvent(socket, 'admin:authenticated');
  socket.emit('admin:authenticate', { key });
  await authPromise;
}

async function assignCaptain(adminSocket, playerSocket, playerId, teamId) {
  const syncPromise = waitForEvent(playerSocket, 'game:state_sync');
  adminSocket.emit('admin:assign_captain', { playerId, teamId });
  await syncPromise;
}

test('offline players do not receive active packets on admin:start', async () => {
  const harness = await createAdminHarness();
  let adminSocket;
  let alphaOnlineSocket;
  let alphaOfflineSocket;

  try {
    adminSocket = await connectClient(harness.port);
    alphaOnlineSocket = await connectClient(harness.port);
    alphaOfflineSocket = await connectClient(harness.port);

    await authenticateAdmin(adminSocket);

    // Register two players in Alpha; we'll disconnect one to simulate offline
    const onlinePlayer = await registerPlayer(alphaOnlineSocket, 'Alpha Online', 'Alpha');
    const offlinePlayer = await registerPlayer(alphaOfflineSocket, 'Alpha Offline', 'Alpha');

    // Make the other team valid by adding a captain there too
    const omegaSocket = await connectClient(harness.port);
    const omegaPlayer = await registerPlayer(omegaSocket, 'Omega One', 'Omega');

    // Assign captains
    await assignCaptain(adminSocket, alphaOnlineSocket, onlinePlayer.id, 'Alpha');
    await assignCaptain(adminSocket, omegaSocket, omegaPlayer.id, 'Omega');

    // Disconnect the offline player before starting the game
    await disconnectClient(alphaOfflineSocket);

    // Start the game
    const started = waitForEvent(adminSocket, 'game:started');
    adminSocket.emit('admin:start');
    await started;

    // Ensure no active packet exists for the offline player
    const hasPacketForOffline = [...harness.state.activePackets.values()].some(p => p.playerId === offlinePlayer.id);
    assert.equal(hasPacketForOffline, false);

    await disconnectClient(omegaSocket);
  } finally {
    await disconnectClient(alphaOnlineSocket);
    await disconnectClient(adminSocket);
    await harness.close();
  }
});
