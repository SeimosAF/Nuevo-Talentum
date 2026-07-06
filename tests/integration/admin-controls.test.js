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

async function assertNoEvent(socket, event, timeoutMs = 150) {
  let seen = false;
  const onEvent = () => {
    seen = true;
  };
  socket.on(event, onEvent);
  await new Promise(resolve => setTimeout(resolve, timeoutMs));
  socket.off(event, onEvent);
  assert.equal(seen, false);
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

test('admin:start reparte pool 50/50, autoasigna capitanes y reparte paquetes', async () => {
  const harness = await createAdminHarness();
  let adminSocket;
  const playerSockets = [];

  try {
    adminSocket = await connectClient(harness.port);
    await authenticateAdmin(adminSocket);

    for (const nickname of ['Uno', 'Dos', 'Tres', 'Cuatro']) {
      const socket = await connectClient(harness.port);
      playerSockets.push(socket);
      const player = await registerPlayer(socket, nickname);
      assert.equal(player.team, null);
    }

    const started = waitForEvent(adminSocket, 'game:started');
    adminSocket.emit('admin:start');
    await started;
    await new Promise(resolve => setTimeout(resolve, 120));

    const players = [...harness.playersByToken.values()];
    const alphaCount = players.filter(player => player.team === 'Alpha').length;
    const omegaCount = players.filter(player => player.team === 'Omega').length;
    assert.equal(alphaCount + omegaCount, players.length);
    assert.ok(Math.abs(alphaCount - omegaCount) <= 1);
    assert.equal(players.filter(player => player.team === 'Alpha' && player.role === 'captain').length, 1);
    assert.equal(players.filter(player => player.team === 'Omega' && player.role === 'captain').length, 1);

    const fieldAgents = players.filter(player => player.role === 'field_agent');
    assert.equal(harness.state.activePackets.size, fieldAgents.length);
    const plaintexts = [...harness.state.activePackets.values()].map(packet => packet.plaintext);
    assert.equal(new Set(plaintexts).size, plaintexts.length);
  } finally {
    for (const socket of playerSockets) {
      await disconnectClient(socket);
    }
    await disconnectClient(adminSocket);
    await harness.close();
  }
});

test('admin:start exige suficientes jugadores para capitanes y agentes de campo', async () => {
  const harness = await createAdminHarness();
  let adminSocket;
  const playerSockets = [];

  try {
    adminSocket = await connectClient(harness.port);
    await authenticateAdmin(adminSocket);

    for (const nickname of ['Uno', 'Dos', 'Tres']) {
      const socket = await connectClient(harness.port);
      playerSockets.push(socket);
      await registerPlayer(socket, nickname);
    }

    const missingPlayers = waitForEvent(adminSocket, 'admin:error');
    adminSocket.emit('admin:start');
    assert.deepEqual(await missingPlayers, {
      code: 'missing_players',
      message: 'Se necesitan al menos 4 jugadores para iniciar.',
    });
  } finally {
    for (const socket of playerSockets) {
      await disconnectClient(socket);
    }
    await disconnectClient(adminSocket);
    await harness.close();
  }
});

test('player:reconnect de capitanes o jugadores sin equipo no emite deck_empty', async () => {
  const harness = await createAdminHarness();
  let adminSocket;
  let captainSocket;
  let unassignedSocket;

  try {
    harness.state.status = 'active';
    adminSocket = await connectClient(harness.port);
    await authenticateAdmin(adminSocket);

    const adminErrors = [];
    adminSocket.on('admin:error', error => {
      adminErrors.push(error);
    });

    const captainToken = 'captain-token';
    harness.playersByToken.set(captainToken, {
      id: 'captain-id',
      nickname: 'Cap',
      team: 'Alpha',
      token: captainToken,
      role: 'captain',
    });

    const unassignedToken = 'unassigned-token';
    harness.playersByToken.set(unassignedToken, {
      id: 'unassigned-id',
      nickname: 'Pool',
      team: null,
      token: unassignedToken,
      role: 'field_agent',
    });

    captainSocket = await connectClient(harness.port);
    const captainSyncPromise = waitForEvent(captainSocket, 'game:state_sync');
    captainSocket.emit('player:reconnect', { token: captainToken });
    await captainSyncPromise;
    await assertNoEvent(captainSocket, 'packet:result');

    unassignedSocket = await connectClient(harness.port);
    const unassignedSyncPromise = waitForEvent(unassignedSocket, 'game:state_sync');
    unassignedSocket.emit('player:reconnect', { token: unassignedToken });
    await unassignedSyncPromise;
    await assertNoEvent(unassignedSocket, 'packet:result');

    assert.equal(adminErrors.some(error => error?.code === 'deck_empty'), false);
  } finally {
    await disconnectClient(unassignedSocket);
    await disconnectClient(captainSocket);
    await disconnectClient(adminSocket);
    await harness.close();
  }
});

test('acciones admin sin autenticación son rechazadas', async () => {
  const harness = await createAdminHarness();
  let adminSocket;

  try {
    harness.state.status = 'active';
    harness.state.activePackets.set('packet-1', { id: 'packet-1' });
    adminSocket = await connectClient(harness.port);

    const unauthorizedError = waitForEvent(adminSocket, 'admin:error');
    adminSocket.emit('admin:reset');

    assert.deepEqual(await unauthorizedError, {
      code: 'UNAUTHORIZED',
      message: 'Admin authentication required.',
    });
    assert.equal(harness.state.status, 'active');
    assert.equal(harness.state.activePackets.has('packet-1'), true);
  } finally {
    await disconnectClient(adminSocket);
    await harness.close();
  }
});

test('autenticación admin requiere la clave configurada', async () => {
  const harness = await createAdminHarness('unit-test-key');
  let adminSocket;

  try {
    adminSocket = await connectClient(harness.port);

    const unauthorizedError = waitForEvent(adminSocket, 'admin:error');
    adminSocket.emit('admin:authenticate', { key: 'wrong-key' });
    assert.deepEqual(await unauthorizedError, {
      code: 'UNAUTHORIZED',
      message: 'Admin authentication required.',
    });

    const authPromise = waitForEvent(adminSocket, 'admin:authenticated');
    adminSocket.emit('admin:authenticate', { key: 'unit-test-key' });
    assert.deepEqual(await authPromise, { authorized: true });
  } finally {
    await disconnectClient(adminSocket);
    await harness.close();
  }
});

test('admin:reset devuelve jugadores al pool sin equipo', async () => {
  const harness = await createAdminHarness();
  let adminSocket;
  let playerOneSocket;
  let playerTwoSocket;
  let playerThreeSocket;
  let playerFourSocket;

  try {
    adminSocket = await connectClient(harness.port);
    playerOneSocket = await connectClient(harness.port);
    playerTwoSocket = await connectClient(harness.port);
    playerThreeSocket = await connectClient(harness.port);
    playerFourSocket = await connectClient(harness.port);
    await authenticateAdmin(adminSocket);

    await registerPlayer(playerOneSocket, 'Uno');
    await registerPlayer(playerTwoSocket, 'Dos');
    await registerPlayer(playerThreeSocket, 'Tres');
    await registerPlayer(playerFourSocket, 'Cuatro');

    const started = waitForEvent(adminSocket, 'game:started');
    adminSocket.emit('admin:start');
    await started;

    const resetEvent = waitForEvent(adminSocket, 'game:reset');
    adminSocket.emit('admin:reset');
    await resetEvent;

    const players = [...harness.playersByToken.values()];
    assert.equal(harness.state.status, 'lobby');
    assert.equal(harness.state.activePackets.size, 0);
    assert.equal(players.every(player => player.team === null), true);
    assert.equal(players.every(player => player.role === 'field_agent'), true);
  } finally {
    await disconnectClient(playerFourSocket);
    await disconnectClient(playerThreeSocket);
    await disconnectClient(playerOneSocket);
    await disconnectClient(playerTwoSocket);
    await disconnectClient(adminSocket);
    await harness.close();
  }
});

test('captain:review_batch devuelve resultados y snapshot admin no expone tokens', async () => {
  const harness = await createAdminHarness();
  let adminSocket;
  const playerSockets = new Map();

  try {
    adminSocket = await connectClient(harness.port);
    await authenticateAdmin(adminSocket);

    const registeredPlayers = [];
    for (const nickname of ['Alpha Uno', 'Alpha Dos', 'Omega Uno', 'Omega Dos']) {
      const socket = await connectClient(harness.port);
      const player = await registerPlayer(socket, nickname);
      playerSockets.set(player.token, socket);
      registeredPlayers.push(player);
    }

    const started = waitForEvent(adminSocket, 'game:started');
    adminSocket.emit('admin:start');
    await started;

    const playersById = new Map([...harness.playersByToken.values()].map(player => [player.id, player]));
    const alphaCaptain = [...playersById.values()].find(player => player.team === 'Alpha' && player.role === 'captain');
    const alphaAgent = [...playersById.values()].find(player => player.team === 'Alpha' && player.role === 'field_agent');
    assert.ok(alphaCaptain);
    assert.ok(alphaAgent);

    const captainSocket = playerSockets.get(alphaCaptain.token);
    const agentSocket = playerSockets.get(alphaAgent.token);
    const activePacket = [...harness.state.activePackets.values()].find(packet => packet.playerId === alphaAgent.id);
    assert.ok(activePacket);

    const fragmentPromise = waitForEvent(captainSocket, 'fragment:candidate');
    const submitResultPromise = waitForEvent(agentSocket, 'packet:result');
    agentSocket.emit('packet:submit', { packetId: activePacket.id, answer: activePacket.plaintext });
    await submitResultPromise;
    const fragment = await fragmentPromise;

    const batchResultPromise = waitForEvent(captainSocket, 'captain:review_batch_result');
    const adminStatePromise = waitForEvent(adminSocket, 'admin:state_update');
    captainSocket.emit('captain:review_batch', {
      items: [{ fragmentId: fragment.fragmentId, decision: 'approve' }],
    });

    const [batchResult, adminState] = await Promise.all([batchResultPromise, adminStatePromise]);
    assert.equal(batchResult.results.length, 1);
    assert.equal(batchResult.results[0].accepted, true);
    assert.equal(batchResult.results[0].fragmentId, fragment.fragmentId);
    assert.equal(Object.hasOwn(batchResult.results[0], 'correct'), true);
    assert.equal(adminState.players.some(player => Object.prototype.hasOwnProperty.call(player, 'token')), false);
  } finally {
    for (const socket of playerSockets.values()) {
      await disconnectClient(socket);
    }
    await disconnectClient(adminSocket);
    await harness.close();
  }
});
