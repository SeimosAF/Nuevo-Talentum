import assert from 'node:assert/strict';
import test from 'node:test';
import { io } from 'socket.io-client';

import { createServer } from '../../server.js';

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

async function authenticateAdmin(socket, key = 'dev-admin') {
  const authPromise = waitForEvent(socket, 'admin:authenticated');
  socket.emit('admin:authenticate', { key });
  await authPromise;
}

test('player register issues a server token and reconnect restores identity', async () => {
  const { appServer, port } = await createServer({ port: 0, inMemoryDb: true });

  try {
    const firstSocket = await connectClient(port);

    const firstSyncPromise = waitForEvent(firstSocket, 'game:state_sync');
    firstSocket.emit('player:register', {
      nickname: 'Nova',
      team: 'Alpha',
      token: 'token-123',
    });

    const firstSync = await firstSyncPromise;
    assert.equal(firstSync.player.nickname, 'Nova');
    assert.equal(firstSync.player.team, null);
    assert.notEqual(firstSync.player.token, 'token-123');
    assert.equal(firstSync.player.role, 'field_agent');
    assert.equal(firstSync.state.status, 'lobby');

    const issuedToken = firstSync.player.token;
    const playerId = firstSync.player.id;
    await disconnectClient(firstSocket);

    const secondSocket = await connectClient(port);
    const secondSyncPromise = waitForEvent(secondSocket, 'game:state_sync');
    secondSocket.emit('player:reconnect', { token: issuedToken });

    const secondSync = await secondSyncPromise;
    assert.equal(secondSync.player.id, playerId);
    assert.equal(secondSync.player.nickname, 'Nova');
    assert.equal(secondSync.player.team, null);
    assert.equal(secondSync.player.role, 'field_agent');

    await disconnectClient(secondSocket);
  } finally {
    await appServer.close();
  }
});

test('registration while lobby does not assign a packet', async () => {
  const { appServer, port } = await createServer({ port: 0, inMemoryDb: true });

  try {
    const socket = await connectClient(port);
    let assignedPacket = null;
    socket.on('packet:assigned', packet => {
      assignedPacket = packet;
    });

    const syncPromise = waitForEvent(socket, 'game:state_sync');
    socket.emit('player:register', {
      nickname: 'Nova',
      team: 'Alpha',
    });

    const sync = await syncPromise;
    assert.equal(sync.state.status, 'lobby');

    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(assignedPacket, null);

    await disconnectClient(socket);
  } finally {
    await appServer.close();
  }
});

test('registration during active game still joins pool without team assignment', async () => {
  const { appServer, port } = await createServer({ port: 0, inMemoryDb: true });

  let adminSocket;
  let playerOne;
  let playerTwo;
  let playerThree;
  let playerFour;
  let latePlayer;
  try {
    adminSocket = await connectClient(port);
    await authenticateAdmin(adminSocket);

    playerOne = await connectClient(port);
    playerTwo = await connectClient(port);
    playerThree = await connectClient(port);
    playerFour = await connectClient(port);

    const firstSyncPromise = waitForEvent(playerOne, 'game:state_sync');
    playerOne.emit('player:register', { nickname: 'Uno' });
    await firstSyncPromise;

    const secondSyncPromise = waitForEvent(playerTwo, 'game:state_sync');
    playerTwo.emit('player:register', { nickname: 'Dos' });
    await secondSyncPromise;

    const thirdSyncPromise = waitForEvent(playerThree, 'game:state_sync');
    playerThree.emit('player:register', { nickname: 'Tres' });
    await thirdSyncPromise;

    const fourthSyncPromise = waitForEvent(playerFour, 'game:state_sync');
    playerFour.emit('player:register', { nickname: 'Cuatro' });
    await fourthSyncPromise;

    const started = waitForEvent(adminSocket, 'game:started');
    adminSocket.emit('admin:start');
    await started;

    latePlayer = await connectClient(port);
    let lateAssignedPacket = null;
    latePlayer.on('packet:assigned', packet => {
      lateAssignedPacket = packet;
    });

    const lateSyncPromise = waitForEvent(latePlayer, 'game:state_sync');
    latePlayer.emit('player:register', { nickname: 'Late', team: 'Alpha' });
    const lateSync = await lateSyncPromise;

    assert.equal(lateSync.player.team, null);
    assert.equal(lateSync.player.role, 'field_agent');
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(lateAssignedPacket, null);
  } finally {
    await disconnectClient(latePlayer);
    await disconnectClient(playerFour);
    await disconnectClient(playerThree);
    await disconnectClient(playerTwo);
    await disconnectClient(playerOne);
    await disconnectClient(adminSocket);
    await appServer.close();
  }
});

test('reused registration token cannot mutate an existing player', async () => {
  const { appServer, port } = await createServer({ port: 0, inMemoryDb: true });

  try {
    const firstSocket = await connectClient(port);
    const firstSyncPromise = waitForEvent(firstSocket, 'game:state_sync');
    firstSocket.emit('player:register', {
      nickname: 'Nova',
      team: 'Alpha',
    });

    const firstSync = await firstSyncPromise;
    const originalToken = firstSync.player.token;

    const attackerSocket = await connectClient(port);
    const attackerSyncPromise = waitForEvent(attackerSocket, 'game:state_sync');
    attackerSocket.emit('player:register', {
      nickname: 'Viper',
      team: 'Beta',
      token: originalToken,
    });

    const attackerSync = await attackerSyncPromise;
    assert.notEqual(attackerSync.player.token, originalToken);
    assert.notEqual(attackerSync.player.id, firstSync.player.id);
    assert.equal(attackerSync.player.nickname, 'Viper');
    assert.equal(attackerSync.player.team, null);

    await disconnectClient(firstSocket);

    const probeSocket = await connectClient(port);
    const probeSyncPromise = waitForEvent(probeSocket, 'game:state_sync');
    probeSocket.emit('player:reconnect', { token: originalToken });

    const probeSync = await probeSyncPromise;
    assert.equal(probeSync.player.id, firstSync.player.id);
    assert.equal(probeSync.player.nickname, 'Nova');
    assert.equal(probeSync.player.team, null);

    await disconnectClient(attackerSocket);
    await disconnectClient(probeSocket);
  } finally {
    await appServer.close();
  }
});

test('unknown reconnect token returns a null player', async () => {
  const { appServer, port } = await createServer({ port: 0, inMemoryDb: true });

  try {
    const socket = await connectClient(port);
    const syncPromise = waitForEvent(socket, 'game:state_sync');
    socket.emit('player:reconnect', { token: 'missing-token' });

    const sync = await syncPromise;
    assert.equal(sync.player, null);

    await disconnectClient(socket);
  } finally {
    await appServer.close();
  }
});

test('reconnect transfers ownership to the latest socket', async () => {
  const { appServer, port } = await createServer({ port: 0, inMemoryDb: true });

  try {
    const firstSocket = await connectClient(port);
    const firstSyncPromise = waitForEvent(firstSocket, 'game:state_sync');
    firstSocket.emit('player:register', {
      nickname: 'Nova',
      team: 'Alpha',
    });

    const firstSync = await firstSyncPromise;
    const token = firstSync.player.token;

    const secondSocket = await connectClient(port);
    const firstDisconnectPromise = new Promise(resolve => firstSocket.once('disconnect', resolve));
    const secondSyncPromise = waitForEvent(secondSocket, 'game:state_sync');
    secondSocket.emit('player:reconnect', { token });

    const secondSync = await secondSyncPromise;
    assert.equal(secondSync.player.token, token);
    await firstDisconnectPromise;
    assert.equal(firstSocket.connected, false);

    await disconnectClient(secondSocket);
  } finally {
    await appServer.close();
  }
});

test('register payload role escalation is ignored', async () => {
  const { appServer, port } = await createServer({ port: 0, inMemoryDb: true });

  try {
    const sock = await connectClient(port);
    const syncPromise = waitForEvent(sock, 'game:state_sync');
    sock.emit('player:register', {
      nickname: 'Rogue',
      team: 'Gamma',
      role: 'captain', // attacker-supplied role
    });

    const sync = await syncPromise;
    assert.equal(sync.player.nickname, 'Rogue');
    assert.equal(sync.player.team, null);
    // server must normalize/ignore attacker role
    assert.equal(sync.player.role, 'field_agent');

    await disconnectClient(sock);
  } finally {
    await appServer.close();
  }
});

test('reconnect payload role override is ignored', async () => {
  const { appServer, port } = await createServer({ port: 0, inMemoryDb: true });

  try {
    const firstSocket = await connectClient(port);
    const firstSyncPromise = waitForEvent(firstSocket, 'game:state_sync');
    firstSocket.emit('player:register', {
      nickname: 'Scout',
      team: 'Delta',
    });

    const firstSync = await firstSyncPromise;
    const issuedToken = firstSync.player.token;
    const playerId = firstSync.player.id;
    await disconnectClient(firstSocket);

    const attackerSocket = await connectClient(port);
    const attackerSyncPromise = waitForEvent(attackerSocket, 'game:state_sync');
    // attacker attempts to override role via reconnect payload
    attackerSocket.emit('player:reconnect', { token: issuedToken, role: 'captain' });

    const attackerSync = await attackerSyncPromise;
    assert.equal(attackerSync.player.id, playerId);
    // server must preserve stored role rather than accept payload
    assert.equal(attackerSync.player.role, 'field_agent');

    await disconnectClient(attackerSocket);
  } finally {
    await appServer.close();
  }
});
