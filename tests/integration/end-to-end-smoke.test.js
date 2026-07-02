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

async function assignCaptain(adminSocket, playerSocket, playerId, teamId) {
  const syncPromise = waitForEvent(playerSocket, 'game:state_sync');
  adminSocket.emit('admin:assign_captain', { playerId, teamId });
  await syncPromise;
}

test('full gameplay flow emits game:ended once short thresholds are completed', async () => {
  const adminKey = 'smoke-key';
  const { appServer, port } = await createServer({
    port: 0,
    inMemoryDb: true,
    adminAuthKey: adminKey,
  });

  let adminSocket;
  let alphaCaptainSocket;
  let alphaAgentSocket;
  let omegaCaptainSocket;

  try {
    adminSocket = await connectClient(port);
    alphaCaptainSocket = await connectClient(port);
    alphaAgentSocket = await connectClient(port);
    omegaCaptainSocket = await connectClient(port);

    await authenticateAdmin(adminSocket, adminKey);

    const alphaCaptain = await registerPlayer(alphaCaptainSocket, 'Alpha Captain', 'Alpha');
    const alphaAgent = await registerPlayer(alphaAgentSocket, 'Alpha Agent', 'Alpha');
    const omegaCaptain = await registerPlayer(omegaCaptainSocket, 'Omega Captain', 'Omega');

    await assignCaptain(adminSocket, alphaCaptainSocket, alphaCaptain.id, 'Alpha');
    await assignCaptain(adminSocket, omegaCaptainSocket, omegaCaptain.id, 'Omega');

    adminSocket.emit('admin:set_solve_threshold', { level: 1, value: 1 });
    adminSocket.emit('admin:set_solve_threshold', { level: 2, value: 1 });
    adminSocket.emit('admin:set_solve_threshold', { level: 3, value: 1 });
    await new Promise(resolve => setTimeout(resolve, 50));

    const firstPacket = waitForEvent(alphaAgentSocket, 'packet:assigned');
    const started = waitForEvent(adminSocket, 'game:started');
    adminSocket.emit('admin:start');
    await started;

    let packet = await firstPacket;
    assert.equal(packet.playerId, alphaAgent.id);

    for (let level = 1; level <= 3; level += 1) {
      const resultPromise = waitForEvent(alphaAgentSocket, 'packet:result');
      const candidatePromise = waitForEvent(alphaCaptainSocket, 'fragment:candidate');
      const levelUpPromise = level < 3 ? waitForEvent(alphaAgentSocket, 'team:level_up') : null;
      const nextPacketPromise = level < 3 ? waitForEvent(alphaAgentSocket, 'packet:assigned') : null;
      const endedPromise = level === 3 ? waitForEvent(alphaCaptainSocket, 'game:ended') : null;
      const reviewPromise = waitForEvent(alphaCaptainSocket, 'captain:review_result');

      alphaAgentSocket.emit('packet:submit', { packetId: packet.id, answer: packet.plaintext });
      const result = await resultPromise;
      const candidate = await candidatePromise;
      assert.equal(result.correct, true);

      alphaCaptainSocket.emit('captain:review_fragment', {
        fragmentId: candidate.fragmentId,
        decision: 'approve',
      });
      await reviewPromise;

      if (level < 3) {
        const levelUp = await levelUpPromise;
        assert.equal(levelUp.teamId, 'Alpha');
        packet = await nextPacketPromise;
      } else {
        const ended = await endedPromise;
        assert.deepEqual(ended, { winnerTeam: 'Alpha' });
      }
    }
  } finally {
    await disconnectClient(omegaCaptainSocket);
    await disconnectClient(alphaAgentSocket);
    await disconnectClient(alphaCaptainSocket);
    await disconnectClient(adminSocket);
    await appServer.close();
  }
});
