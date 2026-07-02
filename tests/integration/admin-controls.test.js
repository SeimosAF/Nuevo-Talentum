import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import { Server as SocketIOServer } from 'socket.io';
import { io } from 'socket.io-client';

import { WORD_DICTIONARY_TERMS } from '../../db/seed.js';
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

async function registerFieldAgent(socket, nickname, team) {
  const syncPromise = waitForEvent(socket, 'game:state_sync');
  const packetPromise = waitForEvent(socket, 'packet:assigned');
  socket.emit('player:register', { nickname, team });

  const [sync, packet] = await Promise.all([syncPromise, packetPromise]);
  return { player: sync.player, packet };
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

test('admin controls assign captains and choose a random eligible captain', async () => {
  const harness = await createAdminHarness();
  let adminSocket;
  let alphaOneSocket;
  let alphaTwoSocket;
  let alphaThreeSocket;

  const originalRandom = Math.random;

  try {
    adminSocket = await connectClient(harness.port);
    alphaOneSocket = await connectClient(harness.port);
    alphaTwoSocket = await connectClient(harness.port);
    alphaThreeSocket = await connectClient(harness.port);
    await authenticateAdmin(adminSocket);

    const alphaOne = await registerPlayer(alphaOneSocket, 'Alpha One', 'Alpha');
    const alphaTwo = await registerPlayer(alphaTwoSocket, 'Alpha Two', 'Alpha');
    const alphaThree = await registerPlayer(alphaThreeSocket, 'Alpha Three', 'Alpha');

    await assignCaptain(adminSocket, alphaOneSocket, alphaOne.id, 'Alpha');
    assert.equal(harness.playersByToken.get(alphaOne.token).role, 'captain');

    Math.random = () => 0;
    const demotedSync = waitForEvent(alphaOneSocket, 'game:state_sync');
    const promotedSync = waitForEvent(alphaTwoSocket, 'game:state_sync');
    adminSocket.emit('admin:random_captain', { teamId: 'Alpha' });
    assert.equal((await demotedSync).player.role, 'field_agent');
    assert.equal((await promotedSync).player.role, 'captain');

    assert.equal(harness.playersByToken.get(alphaOne.token).role, 'field_agent');
    assert.equal(harness.playersByToken.get(alphaTwo.token).role, 'captain');
    assert.equal(harness.playersByToken.get(alphaThree.token).role, 'field_agent');
    assert.equal(
      [...harness.playersByToken.values()].filter(player => player.team === 'Alpha' && player.role === 'captain').length,
      1,
    );
  } finally {
    Math.random = originalRandom;
    await disconnectClient(alphaOneSocket);
    await disconnectClient(alphaTwoSocket);
    await disconnectClient(alphaThreeSocket);
    await disconnectClient(adminSocket);
    await harness.close();
  }
});

test('admin start requires captains, then pause resume reset and threshold updates work', async () => {
  const harness = await createAdminHarness();
  let adminSocket;
  let alphaSocket;
  let omegaSocket;

  try {
    adminSocket = await connectClient(harness.port);
    alphaSocket = await connectClient(harness.port);
    omegaSocket = await connectClient(harness.port);
    await authenticateAdmin(adminSocket);

    const alpha = await registerPlayer(alphaSocket, 'Alpha One', 'Alpha');
    const omega = await registerPlayer(omegaSocket, 'Omega One', 'Omega');

    const missingCaptainsError = waitForEvent(adminSocket, 'admin:error');
    adminSocket.emit('admin:start');
    assert.deepEqual(await missingCaptainsError, {
      code: 'missing_captains',
      message: 'Each team needs a captain before starting.',
    });
    assert.equal(harness.state.status, 'lobby');

    await assignCaptain(adminSocket, alphaSocket, alpha.id, 'Alpha');
    await assignCaptain(adminSocket, omegaSocket, omega.id, 'Omega');

    const started = waitForEvent(adminSocket, 'game:started');
    adminSocket.emit('admin:start');
    await started;
    assert.equal(harness.state.status, 'active');

    const pauseEvent = waitForEvent(adminSocket, 'game:paused');
    adminSocket.emit('admin:pause');
    await pauseEvent;
    assert.equal(harness.state.status, 'paused');

    const resumeEvent = waitForEvent(adminSocket, 'game:resumed');
    adminSocket.emit('admin:resume');
    await resumeEvent;
    assert.equal(harness.state.status, 'active');

    const notLobbyThresholdError = waitForEvent(adminSocket, 'admin:error');
    adminSocket.emit('admin:set_solve_threshold', { level: 1, value: 99 });
    assert.deepEqual(await notLobbyThresholdError, {
      code: 'not_in_lobby',
      message: 'Solve thresholds can only be changed in the lobby.',
    });
    assert.equal(harness.state.thresholds[1], 2);

    harness.state.teams.Alpha.level = 3;
    harness.state.teams.Alpha.solves = 12;
    harness.state.teams.Alpha.brute_force_progress = 88;
    harness.state.teams.Alpha.servers_defeated = 2;
    harness.state.activePackets.set('packet-1', { id: 'packet-1' });

    const resetEvent = waitForEvent(adminSocket, 'game:reset');
    adminSocket.emit('admin:reset');
    await resetEvent;

    assert.equal(harness.state.status, 'lobby');
    assert.equal(harness.state.ended, false);
    assert.equal(harness.state.activePackets.size, 0);
    assert.deepEqual(harness.state.teams.Alpha, {
      level: 1,
      solves: 0,
      brute_force_progress: 0,
      servers_defeated: 0,
    });
    assert.deepEqual(harness.state.teams.Omega, {
      level: 1,
      solves: 0,
      brute_force_progress: 0,
      servers_defeated: 0,
    });

    adminSocket.emit('admin:set_solve_threshold', { level: 1, value: 42 });
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(harness.state.thresholds[1], 42);
  } finally {
    await disconnectClient(alphaSocket);
    await disconnectClient(omegaSocket);
    await disconnectClient(adminSocket);
    await harness.close();
  }
});

test('admin resume re-emits existing active packet assignment to connected field agents', async () => {
  const harness = await createAdminHarness();
  let adminSocket;
  let alphaCaptainSocket;
  let alphaAgentSocket;
  let omegaCaptainSocket;

  try {
    adminSocket = await connectClient(harness.port);
    alphaCaptainSocket = await connectClient(harness.port);
    alphaAgentSocket = await connectClient(harness.port);
    omegaCaptainSocket = await connectClient(harness.port);
    await authenticateAdmin(adminSocket);

    const alphaCaptain = await registerPlayer(alphaCaptainSocket, 'Alpha Captain', 'Alpha');
    const alphaAgent = await registerPlayer(alphaAgentSocket, 'Alpha Agent', 'Alpha');
    const omegaCaptain = await registerPlayer(omegaCaptainSocket, 'Omega Captain', 'Omega');

    await assignCaptain(adminSocket, alphaCaptainSocket, alphaCaptain.id, 'Alpha');
    await assignCaptain(adminSocket, omegaCaptainSocket, omegaCaptain.id, 'Omega');

    const initialPacketPromise = waitForEvent(alphaAgentSocket, 'packet:assigned');
    adminSocket.emit('admin:start');
    const initialPacket = await initialPacketPromise;

    assert.equal(initialPacket.playerId, alphaAgent.id);
    assert.equal(harness.state.activePackets.has(initialPacket.id), true);

    const pauseEvent = waitForEvent(adminSocket, 'game:paused');
    adminSocket.emit('admin:pause');
    await pauseEvent;
    assert.equal(harness.state.status, 'paused');

    const resumePacketPromise = waitForEvent(alphaAgentSocket, 'packet:assigned');
    const resumeEvent = waitForEvent(adminSocket, 'game:resumed');
    adminSocket.emit('admin:resume');
    await resumeEvent;
    const resumedPacket = await resumePacketPromise;

    assert.equal(harness.state.status, 'active');
    assert.equal(resumedPacket.id, initialPacket.id);
    assert.equal(resumedPacket.playerId, alphaAgent.id);
  } finally {
    await disconnectClient(alphaCaptainSocket);
    await disconnectClient(alphaAgentSocket);
    await disconnectClient(omegaCaptainSocket);
    await disconnectClient(adminSocket);
    await harness.close();
  }
});

test('unauthorized admin actions are rejected', async () => {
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

test('admin authentication requires the configured key', async () => {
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

test('malformed admin payloads are rejected', async () => {
  const harness = await createAdminHarness();
  let adminSocket;
  let playerSocket;

  try {
    adminSocket = await connectClient(harness.port);
    await authenticateAdmin(adminSocket);
    playerSocket = await connectClient(harness.port);

    const player = await registerPlayer(playerSocket, 'Alpha One', 'Alpha');

    const assignCaptainError = waitForEvent(adminSocket, 'admin:error');
    adminSocket.emit('admin:assign_captain', { playerId: player.id });
    assert.deepEqual(await assignCaptainError, {
      code: 'INVALID_PAYLOAD',
      message: 'Admin payload is invalid.',
    });
    assert.equal(harness.playersByToken.get(player.token).role, 'field_agent');

    const thresholdError = waitForEvent(adminSocket, 'admin:error');
    adminSocket.emit('admin:set_solve_threshold', { level: 'bad', value: -1 });
    assert.deepEqual(await thresholdError, {
      code: 'INVALID_PAYLOAD',
      message: 'Admin payload is invalid.',
    });
    assert.equal(harness.state.thresholds[1], 2);
  } finally {
    await disconnectClient(playerSocket);
    await disconnectClient(adminSocket);
    await harness.close();
  }
});

test('active captain reassignment keeps packets consistent', async () => {
  const harness = await createAdminHarness();
  let adminSocket;
  let alphaOneSocket;
  let alphaTwoSocket;

  try {
    harness.state.status = 'active';

    adminSocket = await connectClient(harness.port);
    await authenticateAdmin(adminSocket);
    alphaOneSocket = await connectClient(harness.port);
    alphaTwoSocket = await connectClient(harness.port);

    const { player: alphaOne, packet: alphaOnePacket } = await registerFieldAgent(
      alphaOneSocket,
      'Alpha One',
      'Alpha',
    );
    const { player: alphaTwo, packet: alphaTwoPacket } = await registerFieldAgent(
      alphaTwoSocket,
      'Alpha Two',
      'Alpha',
    );

    const alphaOneCaptainSync = waitForEvent(alphaOneSocket, 'game:state_sync');
    adminSocket.emit('admin:assign_captain', { playerId: alphaOne.id, teamId: 'Alpha' });
    assert.equal((await alphaOneCaptainSync).player.role, 'captain');
    assert.equal(harness.playersByToken.get(alphaOne.token).role, 'captain');
    assert.equal(harness.state.activePackets.has(alphaOnePacket.id), false);

    const alphaOneDemotedPacket = waitForEvent(alphaOneSocket, 'packet:assigned');
    const alphaOneDemotedSync = waitForEvent(alphaOneSocket, 'game:state_sync');
    const alphaTwoPromotedSync = waitForEvent(alphaTwoSocket, 'game:state_sync');
    adminSocket.emit('admin:assign_captain', { playerId: alphaTwo.id, teamId: 'Alpha' });

    const [alphaOneSync, alphaTwoSync, newPacket] = await Promise.all([
      alphaOneDemotedSync,
      alphaTwoPromotedSync,
      alphaOneDemotedPacket,
    ]);

    assert.equal(alphaOneSync.player.role, 'field_agent');
    assert.equal(alphaTwoSync.player.role, 'captain');
    assert.equal(harness.playersByToken.get(alphaOne.token).role, 'field_agent');
    assert.equal(harness.playersByToken.get(alphaTwo.token).role, 'captain');
    assert.equal(harness.state.activePackets.has(alphaOnePacket.id), false);
    assert.equal(harness.state.activePackets.has(alphaTwoPacket.id), false);
    assert.equal(harness.state.activePackets.has(newPacket.id), true);
    assert.equal(newPacket.playerId, alphaOne.id);
    assert.equal(newPacket.team, 'Alpha');
  } finally {
    await disconnectClient(alphaOneSocket);
    await disconnectClient(alphaTwoSocket);
    await disconnectClient(adminSocket);
    await harness.close();
  }
});

test('reassign captain when previous captain offline does not crash', async () => {
const harness = await createAdminHarness();
let adminSocket;

try {
  adminSocket = await connectClient(harness.port);
  await authenticateAdmin(adminSocket);

  // Register one player and make them captain, then disconnect them (simulate offline)
  const alphaOneSocket = await connectClient(harness.port);
  const alphaOne = await registerPlayer(alphaOneSocket, 'Alpha One', 'Alpha');
  await assignCaptain(adminSocket, alphaOneSocket, alphaOne.id, 'Alpha');

  // disconnect the captain (simulate offline)
  await disconnectClient(alphaOneSocket);

  // Register a new player to promote
  const alphaTwoSocket = await connectClient(harness.port);
  const alphaTwo = await registerPlayer(alphaTwoSocket, 'Alpha Two', 'Alpha');

  // Reassign captain to alphaTwo while previous captain is offline
  const promotedSync = waitForEvent(alphaTwoSocket, 'game:state_sync');
  adminSocket.emit('admin:assign_captain', { playerId: alphaTwo.id, teamId: 'Alpha' });
  const promoted = await promotedSync;

  // ensure no crash (test would have thrown) and roles updated
  assert.equal(harness.playersByToken.get(alphaOne.token).role, 'field_agent');
  assert.equal(harness.playersByToken.get(alphaTwo.token).role, 'captain');
} finally {
  await disconnectClient(adminSocket);
  await harness.close();
}
});

test('admin:start assigns packets to eligible field agents', async () => {
  const harness = await createAdminHarness();
  let adminSocket;
  let alphaOneSocket;
  let alphaTwoSocket;
  let omegaOneSocket;
  let omegaTwoSocket;

  try {
    adminSocket = await connectClient(harness.port);
    alphaOneSocket = await connectClient(harness.port);
    alphaTwoSocket = await connectClient(harness.port);
    omegaOneSocket = await connectClient(harness.port);
    omegaTwoSocket = await connectClient(harness.port);
    await authenticateAdmin(adminSocket);

    const alphaOne = await registerPlayer(alphaOneSocket, 'Alpha One', 'Alpha');
    const alphaTwo = await registerPlayer(alphaTwoSocket, 'Alpha Two', 'Alpha');
    const omegaOne = await registerPlayer(omegaOneSocket, 'Omega One', 'Omega');
    const omegaTwo = await registerPlayer(omegaTwoSocket, 'Omega Two', 'Omega');

    // Assign captains so game start is allowed
    await assignCaptain(adminSocket, alphaOneSocket, alphaOne.id, 'Alpha');
    await assignCaptain(adminSocket, omegaOneSocket, omegaOne.id, 'Omega');

    // Expect at least one non-captain in each team to receive a packet when the admin starts the game
    const alphaPacket = waitForEvent(alphaTwoSocket, 'packet:assigned');
    const omegaPacket = waitForEvent(omegaTwoSocket, 'packet:assigned');
    adminSocket.emit('admin:start');

    const [aPacket, oPacket] = await Promise.all([alphaPacket, omegaPacket]);
    assert.ok(aPacket && aPacket.playerId);
    assert.ok(oPacket && oPacket.playerId);

    const spanishWordSet = new Set(
      WORD_DICTIONARY_TERMS
        .filter(term => term.category === 'spanish')
        .map(term => term.word),
    );
    assert.equal(spanishWordSet.has(String(aPacket.plaintext).toLowerCase()), true);
    assert.equal(spanishWordSet.has(String(oPacket.plaintext).toLowerCase()), true);
  } finally {
    await disconnectClient(alphaOneSocket);
    await disconnectClient(alphaTwoSocket);
    await disconnectClient(omegaOneSocket);
    await disconnectClient(omegaTwoSocket);
    await disconnectClient(adminSocket);
    await harness.close();
  }
});

test('admin snapshot includes winner team when game has ended', async () => {
  const harness = await createAdminHarness();
  let adminSocket;

  try {
    harness.state.status = 'ended';
    harness.state.ended = true;
    harness.state.winnerTeam = 'Omega';

    adminSocket = await connectClient(harness.port);
    const snapshotPromise = waitForEvent(adminSocket, 'admin:state_update');
    await authenticateAdmin(adminSocket);
    const snapshot = await snapshotPromise;

    assert.equal(snapshot.state.status, 'ended');
    assert.equal(snapshot.state.winnerTeam, 'Omega');
  } finally {
    await disconnectClient(adminSocket);
    await harness.close();
  }
});

test('captain fragment submission is acknowledged and admin snapshots omit player tokens', async () => {
  const harness = await createAdminHarness();
  let adminSocket;
  let captainSocket;
  let agentSocket;

  try {
    harness.state.status = 'active';
    adminSocket = await connectClient(harness.port);
    captainSocket = await connectClient(harness.port);
    agentSocket = await connectClient(harness.port);
    await authenticateAdmin(adminSocket);

    const captain = await registerPlayer(captainSocket, 'Alpha Captain', 'Alpha');
    const alphaAgent = await registerPlayer(agentSocket, 'Alpha Agent', 'Alpha');
    await assignCaptain(adminSocket, captainSocket, captain.id, 'Alpha');

    const packetPromise = waitForEvent(agentSocket, 'packet:assigned');
    agentSocket.emit('player:reconnect', { token: alphaAgent.token });
    const packet = await packetPromise;

    const fragmentPromise = waitForEvent(captainSocket, 'fragment:candidate');
    const solvedPromise = waitForEvent(agentSocket, 'packet:result');
    agentSocket.emit('packet:submit', { packetId: packet.id, answer: packet.plaintext });
    await solvedPromise;
    const fragment = await fragmentPromise;

    const ackPromise = waitForEvent(captainSocket, 'captain:review_result');
    const adminStatePromise = waitForEvent(adminSocket, 'admin:state_update');
    captainSocket.emit('captain:review_fragment', {
      fragmentId: fragment.fragmentId,
      decision: 'approve',
    });
    const [ack, adminState] = await Promise.all([ackPromise, adminStatePromise]);

    assert.equal(ack.fragmentId, fragment.fragmentId);
    assert.equal(ack.accepted, true);
    assert.equal(adminState.players.some(player => Object.prototype.hasOwnProperty.call(player, 'token')), false);
  } finally {
    await disconnectClient(agentSocket);
    await disconnectClient(captainSocket);
    await disconnectClient(adminSocket);
    await harness.close();
  }
});
