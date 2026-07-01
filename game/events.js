import { randomUUID } from 'node:crypto';

import { normalizeAnswer } from './cipher.js';
import { cipherForTeam, applyFragment, createGameState } from './state.js';
import { WORD_DICTIONARY_WORDS } from '../db/seed.js';
import {
  createPacketFactory,
  getActivePacket,
  registerActivePacket,
  removeActivePacket,
} from './packets.js';

function teamRoom(team) {
  return `team:${team}`;
}

function captainRoom(team) {
  return `captain:${team}`;
}

function syncPlayer(socket, state, player) {
  socket.emit('game:state_sync', { state, player });
}

function ensurePlayerRooms(socket, player) {
  const nextRooms = [teamRoom(player.team)];

  if (player.role === 'captain') {
    nextRooms.push(captainRoom(player.team));
  }

  const previousRooms = socket.data.playerRooms ?? [];
  for (const room of previousRooms) {
    if (!nextRooms.includes(room)) {
      socket.leave(room);
    }
  }

  for (const room of nextRooms) {
    socket.join(room);
  }

  socket.data.playerRooms = nextRooms;
}

function normalizePlayer(player) {
  return {
    ...player,
    role: player.role ?? 'field_agent',
  };
}

function getActivePacketForPlayer(state, playerId) {
  for (const packet of state.activePackets?.values() ?? []) {
    if (packet.playerId === playerId && packet.status === 'active') {
      return packet;
    }
  }

  return null;
}

function assignPacketToPlayer(socket, state, player, packetFactory) {
  if (state.status !== 'active') {
    return null;
  }

  if (!player || player.role === 'captain') {
    return null;
  }

  const existingPacket = getActivePacketForPlayer(state, player.id);
  if (existingPacket) {
    socket.emit('packet:assigned', existingPacket);
    return existingPacket;
  }

  const packet = packetFactory.nextPacket({
    team: player.team,
    playerId: player.id,
    cipherType: cipherForTeam(state.teams[player.team]),
  });

  if (!packet) {
    return null;
  }

  registerActivePacket(state, packet);
  socket.emit('packet:assigned', packet);
  return packet;
}

export function registerGameEvents(
  io,
  {
    state = createGameState(),
    playersByToken = new Map(),
    packetFactory: providedPacketFactory,
  } = {},
) {
  const activeSocketsByToken = new Map();
  const packetFactory =
    providedPacketFactory ?? createPacketFactory({ words: WORD_DICTIONARY_WORDS });

  function claimOwnership(token, socket) {
    const previousSocket = activeSocketsByToken.get(token);

    activeSocketsByToken.set(token, socket);
    socket.data.playerToken = token;

    socket.once('disconnect', () => {
      if (activeSocketsByToken.get(token) === socket) {
        activeSocketsByToken.delete(token);
      }
    });

    if (previousSocket && previousSocket !== socket && previousSocket.connected) {
      previousSocket.disconnect(true);
    }
  }

  io.on('connection', socket => {
    socket.on('player:register', payload => {
      const token = randomUUID();
      const player = normalizePlayer({
        id: randomUUID(),
        nickname: payload?.nickname ?? 'Anonymous',
        team: payload?.team ?? 'Alpha',
        token,
        role: 'field_agent',
      });

      playersByToken.set(token, player);
      socket.data.playerId = player.id;
      claimOwnership(token, socket);
      ensurePlayerRooms(socket, player);
      syncPlayer(socket, state, player);
      if (state.status === 'active') {
        assignPacketToPlayer(socket, state, player, packetFactory);
      }
    });

    socket.on('player:reconnect', payload => {
      const token = payload?.token;
      const player = token ? playersByToken.get(token) : null;

      if (!player) {
        syncPlayer(socket, state, null);
        return;
      }

      socket.data.playerId = player.id;
      claimOwnership(token, socket);
      ensurePlayerRooms(socket, player);
      syncPlayer(socket, state, normalizePlayer(player));
      if (state.status === 'active') {
        assignPacketToPlayer(socket, state, normalizePlayer(player), packetFactory);
      }
    });

    socket.on('packet:submit', payload => {
      const token = socket.data.playerToken;
      const player = token ? playersByToken.get(token) : null;
      const packetId = payload?.packetId;
      const packet = packetId ? getActivePacket(state, packetId) : null;
      const answer = normalizeAnswer(payload?.answer);

      if (state.status !== 'active') {
        socket.emit('packet:result', {
          correct: false,
          packetId,
          message: 'Game is not active.',
        });
        return;
      }

      const isCorrect =
        Boolean(player && packet) &&
        packet.playerId === player.id &&
        normalizeAnswer(packet.plaintext) === answer;

      if (!isCorrect) {
        socket.emit('packet:result', {
          correct: false,
          packetId,
          message: 'Incorrect submission.',
        });
        return;
      }

      packet.status = 'solved';
      packet.solved_at = new Date().toISOString();
      removeActivePacket(state, packet.id);

      socket.emit('packet:result', {
        correct: true,
        packetId: packet.id,
        message: 'Correct submission.',
      });

      const fragment = {
        word: packet.plaintext,
        agentNickname: player.nickname,
        agent: player.nickname,
        fragmentId: randomUUID(),
        timestamp: Date.now(),
      };

      io.to(captainRoom(packet.team)).emit('fragment:new', fragment);

      const { levelUp, ended } = applyFragment(state, packet.team);
      const team = state.teams[packet.team];

      io.emit('team:progress_update', {
              teamId: packet.team,
        progress: team.brute_force_progress,
        level: team.level,
      });

      if (levelUp) {
        io.emit('team:level_up', {
                teamId: packet.team,
          newLevel: team.level,
          cipherType: cipherForTeam(team.level),
        });
      }

      if (ended) {
        io.emit('game:ended', {
                winnerTeam: packet.team,
        });
        return;
      }

      if (state.status === 'active') {
        assignPacketToPlayer(socket, state, player, packetFactory);
      }
    });
  });

  return { state, playersByToken };
}
