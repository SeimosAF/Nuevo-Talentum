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

test('player register and reconnect restores identity from token', async () => {
  const { appServer, port } = await createServer({ port: 0, inMemoryDb: true });

  try {
    const token = 'token-123';
    const firstSocket = await connectClient(port);

    const firstSyncPromise = waitForEvent(firstSocket, 'game:state_sync');
    firstSocket.emit('player:register', {
      nickname: 'Nova',
      team: 'Alpha',
      token,
    });

    const firstSync = await firstSyncPromise;
    assert.equal(firstSync.player.nickname, 'Nova');
    assert.equal(firstSync.player.team, 'Alpha');
    assert.equal(firstSync.player.token, token);
    assert.equal(firstSync.player.role, 'field_agent');
    assert.equal(firstSync.state.status, 'lobby');

    const playerId = firstSync.player.id;
    const firstDisconnect = new Promise(resolve => firstSocket.once('disconnect', resolve));
    firstSocket.disconnect();
    await firstDisconnect;

    const secondSocket = await connectClient(port);
    const secondSyncPromise = waitForEvent(secondSocket, 'game:state_sync');
    secondSocket.emit('player:reconnect', { token });

    const secondSync = await secondSyncPromise;
    assert.equal(secondSync.player.id, playerId);
    assert.equal(secondSync.player.nickname, 'Nova');
    assert.equal(secondSync.player.team, 'Alpha');
    assert.equal(secondSync.player.role, 'field_agent');

    const secondDisconnect = new Promise(resolve => secondSocket.once('disconnect', resolve));
    secondSocket.disconnect();
    await secondDisconnect;
  } finally {
    await appServer.close();
  }
});
