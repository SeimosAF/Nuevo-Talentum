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

function waitForAdminStateStatus(socket, expectedStatuses, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const allowed = expectedStatuses instanceof Set ? expectedStatuses : new Set(expectedStatuses);
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for admin:state_update with expected status'));
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      socket.off('admin:state_update', onState);
      socket.off('connect_error', onError);
    };

    const onState = payload => {
      const status = payload?.state?.status;
      if (!allowed.has(status)) {
        return;
      }
      cleanup();
      resolve(payload);
    };

    const onError = error => {
      cleanup();
      reject(error);
    };

    socket.on('admin:state_update', onState);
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

async function registerPlayer(socket, nickname, team) {
  const syncPromise = waitForEvent(socket, 'game:state_sync');
  socket.emit('player:register', { nickname, team });
  const sync = await syncPromise;
  return sync.player;
}

async function authenticateAdmin(socket, key) {
  const authPromise = waitForEvent(socket, 'admin:authenticated');
  socket.emit('admin:authenticate', { key });
  await authPromise;
}

test('full gameplay flow emits game:ended once short thresholds are completed', async () => {
  const adminKey = 'smoke-key';
  const { appServer, port } = await createServer({
    port: 0,
    inMemoryDb: true,
    adminAuthKey: adminKey,
  });

  let adminSocket;
  const playerSockets = [];

  try {
    adminSocket = await connectClient(port);
    for (let index = 0; index < 4; index += 1) {
      playerSockets.push(await connectClient(port));
    }
    const latestPacketBySocket = new Map();
    for (const socket of playerSockets) {
      socket.on('packet:assigned', packet => {
        latestPacketBySocket.set(socket, packet);
      });
    }

    await authenticateAdmin(adminSocket, adminKey);

    const registeredPlayers = [];
    for (let index = 0; index < playerSockets.length; index += 1) {
      const player = await registerPlayer(playerSockets[index], `Player ${index + 1}`);
      assert.equal(player.team, null);
      registeredPlayers.push(player);
    }
    assert.equal(registeredPlayers.every(player => player.team === null), true);

    adminSocket.emit('admin:set_solve_threshold', { level: 1, value: 1 });
    adminSocket.emit('admin:set_solve_threshold', { level: 2, value: 1 });
    adminSocket.emit('admin:set_solve_threshold', { level: 3, value: 1 });
    await new Promise(resolve => setTimeout(resolve, 50));

    const syncAfterStartPromises = playerSockets.map(socket => waitForEvent(socket, 'game:state_sync'));
    const started = waitForEvent(adminSocket, 'game:started');
    adminSocket.emit('admin:start');
    await started;
    const syncedPlayers = await Promise.all(syncAfterStartPromises);

    const alphaCaptainSync = syncedPlayers.find(payload => payload?.player?.team === 'Alpha' && payload?.player?.role === 'captain');
    const alphaAgentSync = syncedPlayers.find(payload => payload?.player?.team === 'Alpha' && payload?.player?.role === 'field_agent');
    assert.ok(alphaCaptainSync);
    assert.ok(alphaAgentSync);

    const alphaCaptainSocket = playerSockets[syncedPlayers.indexOf(alphaCaptainSync)];
    const alphaAgentSocket = playerSockets[syncedPlayers.indexOf(alphaAgentSync)];

    let packet = latestPacketBySocket.get(alphaAgentSocket) ?? await waitForEvent(alphaAgentSocket, 'packet:assigned');
    assert.equal(packet.playerId, alphaAgentSync.player.id);

    for (let level = 1; level <= 3; level += 1) {
      const resultPromise = waitForEvent(alphaAgentSocket, 'packet:result');
      const candidatePromise = waitForEvent(alphaCaptainSocket, 'fragment:candidate');
      const levelUpPromise = level < 3 ? waitForEvent(alphaAgentSocket, 'team:level_up') : null;
      const nextPacketPromise = level < 3 ? waitForEvent(alphaAgentSocket, 'packet:assigned') : null;
      const endedPromise = level === 3 ? waitForEvent(alphaCaptainSocket, 'game:ended') : null;
      const adminStatePromise = level === 3
        ? waitForAdminStateStatus(adminSocket, ['ended', 'lobby'])
        : null;
      const reviewPromise = waitForEvent(alphaCaptainSocket, 'captain:review_batch_result');

      alphaAgentSocket.emit('packet:submit', { packetId: packet.id, answer: packet.plaintext });
      const result = await resultPromise;
      const candidate = await candidatePromise;
      assert.equal(result.correct, true);
      assert.equal(Object.hasOwn(candidate, 'correct'), false);

      alphaCaptainSocket.emit('captain:review_batch', {
        items: [{ fragmentId: candidate.fragmentId, decision: 'approve' }],
      });
      const reviewResult = await reviewPromise;
      assert.equal(reviewResult.results[0]?.accepted, true);
      assert.equal(Object.hasOwn(reviewResult.results[0], 'correct'), true);

      if (level < 3) {
        const levelUp = await levelUpPromise;
        assert.equal(levelUp.teamId, 'Alpha');
        packet = await nextPacketPromise;
      } else {
        const ended = await endedPromise;
        assert.deepEqual(ended, { winnerTeam: 'Alpha' });
        const adminState = await adminStatePromise;
        assert.match(adminState.state.status, /ended|lobby/);
      }
    }
  } finally {
    for (const socket of playerSockets) {
      await disconnectClient(socket);
    }
    await disconnectClient(adminSocket);
    await appServer.close();
  }
});
