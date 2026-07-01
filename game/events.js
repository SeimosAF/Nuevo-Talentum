import { randomUUID } from 'node:crypto';

import { normalizeAnswer } from './cipher.js';
import {
  applyFragment,
  cipherForTeam,
  createGameState,
  resetGameState,
  setSolveThreshold,
} from './state.js';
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

function emitAdminError(socket, code, message) {
  socket.emit('admin:error', { code, message });
}

function emitInvalidAdminPayload(socket) {
  emitAdminError(socket, 'INVALID_PAYLOAD', 'Admin payload is invalid.');
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function requireAdminAuthorization(socket) {
  if (socket.data.adminAuthorized) {
    return true;
  }

  emitAdminError(socket, 'UNAUTHORIZED', 'Admin authentication required.');
  return false;
}

function validateEmptyAdminPayload(socket, payload) {
  if (payload === undefined) {
    return true;
  }

  if (isPlainObject(payload) && Object.keys(payload).length === 0) {
    return true;
  }

  emitInvalidAdminPayload(socket);
  return false;
}

function validateAssignCaptainPayload(socket, payload) {
  if (!isPlainObject(payload)) {
    emitInvalidAdminPayload(socket);
    return false;
  }

  const { playerId, teamId } = payload;
  if (typeof playerId !== 'string' || playerId.trim() === '' || typeof teamId !== 'string' || teamId.trim() === '') {
    emitInvalidAdminPayload(socket);
    return false;
  }

  return true;
}

function validateRandomCaptainPayload(socket, payload) {
  if (!isPlainObject(payload) || typeof payload.teamId !== 'string' || payload.teamId.trim() === '') {
    emitInvalidAdminPayload(socket);
    return false;
  }

  return true;
}

function validateSolveThresholdPayload(socket, state, payload) {
  if (!isPlainObject(payload)) {
    emitInvalidAdminPayload(socket);
    return false;
  }

  const level = Number(payload.level);
  const value = Number(payload.value);

  if (
    !Number.isInteger(level) ||
    !Object.prototype.hasOwnProperty.call(state.thresholds ?? {}, level) ||
    !Number.isInteger(value) ||
    value <= 0
  ) {
    emitInvalidAdminPayload(socket);
    return false;
  }

  return true;
}

function getPlayerById(playersByToken, playerId) {
  for (const player of playersByToken.values()) {
    if (player.id === playerId) {
      return player;
    }
  }

  return null;
}

function getPlayersForTeam(playersByToken, teamId) {
  return [...playersByToken.values()].filter(player => player.team === teamId);
}

function getConnectedPlayerSocket(activeSocketsByToken, player) {
  return player?.token ? activeSocketsByToken.get(player.token) ?? null : null;
}

function syncConnectedPlayer(socket, state, player) {
  if (!socket || !player) {
    return;
  }

  ensurePlayerRooms(socket, player);
  syncPlayer(socket, state, normalizePlayer(player));
}

function revokeActivePacketForPlayer(state, playerId) {
  for (const packet of state.activePackets?.values() ?? []) {
    if (packet.playerId === playerId && packet.status === 'active') {
      packet.status = 'revoked';
      packet.revoked_at = new Date().toISOString();
      removeActivePacket(state, packet.id);
      return packet;
    }
  }

  return null;
}

function updatePlayerRole(state, playersByToken, activeSocketsByToken, player, role, packetFactory) {
  player.role = role;

  const connectedSocket = getConnectedPlayerSocket(activeSocketsByToken, player);
  if (role === 'captain') {
    revokeActivePacketForPlayer(state, player.id);
    syncConnectedPlayer(connectedSocket, state, player);
    return player;
  }

  syncConnectedPlayer(connectedSocket, state, player);
  if (state.status === 'active') {
    assignPacketToPlayer(connectedSocket, state, player, packetFactory);
  }

  return player;
}

function demoteCaptainsInTeam(state, playersByToken, activeSocketsByToken, teamId, exceptPlayerId, packetFactory) {
  for (const player of getPlayersForTeam(playersByToken, teamId)) {
    if (player.id === exceptPlayerId || player.role !== 'captain') {
      continue;
    }

    updatePlayerRole(state, playersByToken, activeSocketsByToken, player, 'field_agent', packetFactory);
  }
}

function promoteCaptain(state, playersByToken, activeSocketsByToken, player, packetFactory) {
  updatePlayerRole(state, playersByToken, activeSocketsByToken, player, 'captain', packetFactory);
  return player;
}

function assignCaptainToPlayer(state, playersByToken, activeSocketsByToken, teamId, playerId, packetFactory) {
  const team = state.teams?.[teamId];
  if (!team) {
    return { error: { code: 'team_not_found', message: `Unknown team: ${teamId}` } };
  }

  const player = getPlayerById(playersByToken, playerId);
  if (!player) {
    return { error: { code: 'player_not_found', message: `Unknown player: ${playerId}` } };
  }

  if (player.team !== teamId) {
    return {
      error: {
        code: 'player_not_on_team',
        message: `Player ${playerId} is not on team ${teamId}.`,
      },
    };
  }

  demoteCaptainsInTeam(state, playersByToken, activeSocketsByToken, teamId, player.id, packetFactory);
  promoteCaptain(state, playersByToken, activeSocketsByToken, player, packetFactory);

  return { player };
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
    if (socket && typeof socket.emit === 'function') {
      socket.emit('packet:assigned', existingPacket);
    }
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
  if (socket && typeof socket.emit === 'function') {
    socket.emit('packet:assigned', packet);
  }
  return packet;
}

export function registerGameEvents(
  io,
  {
    state = createGameState(),
    playersByToken = new Map(),
    packetFactory: providedPacketFactory,
    adminAuthKey = 'dev-admin',
  } = {},
) {
  const activeSocketsByToken = new Map();
  const packetFactory =
    providedPacketFactory ?? createPacketFactory({ words: WORD_DICTIONARY_WORDS });
  const configuredAdminAuthKey =
    typeof adminAuthKey === 'string' && adminAuthKey.trim() ? adminAuthKey : 'dev-admin';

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

    socket.on('admin:authenticate', payload => {
      const key = isPlainObject(payload) && typeof payload.key === 'string' ? payload.key : null;

      if (key !== configuredAdminAuthKey) {
        emitAdminError(socket, 'UNAUTHORIZED', 'Admin authentication required.');
        return;
      }

      socket.data.adminAuthorized = true;
      socket.emit('admin:authenticated', { authorized: true });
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

    socket.on('admin:assign_captain', payload => {
      if (!requireAdminAuthorization(socket) || !validateAssignCaptainPayload(socket, payload)) {
        return;
      }

      const result = assignCaptainToPlayer(
        state,
        playersByToken,
        activeSocketsByToken,
        payload?.teamId,
        payload?.playerId,
        packetFactory,
      );

      if (result.error) {
        emitAdminError(socket, result.error.code, result.error.message);
      }
    });

    socket.on('admin:random_captain', payload => {
      if (!requireAdminAuthorization(socket) || !validateRandomCaptainPayload(socket, payload)) {
        return;
      }

      const teamId = payload?.teamId;
      if (!state.teams?.[teamId]) {
        emitAdminError(socket, 'team_not_found', `Unknown team: ${teamId}`);
        return;
      }

      const eligiblePlayers = getPlayersForTeam(playersByToken, teamId).filter(
        player => player.role === 'field_agent',
      );

      if (eligiblePlayers.length === 0) {
        emitAdminError(socket, 'no_eligible_field_agents', `No eligible field agents found for ${teamId}.`);
        return;
      }

      const chosenPlayer = eligiblePlayers[Math.floor(Math.random() * eligiblePlayers.length)];
      assignCaptainToPlayer(state, playersByToken, activeSocketsByToken, teamId, chosenPlayer.id, packetFactory);
    });

    socket.on('admin:start', payload => {
      if (!requireAdminAuthorization(socket) || !validateEmptyAdminPayload(socket, payload)) {
        return;
      }

      if (state.status !== 'lobby') {
        emitAdminError(socket, 'not_in_lobby', 'Game can only be started from the lobby.');
        return;
      }

      for (const teamId of Object.keys(state.teams ?? {})) {
        const captainCount = getPlayersForTeam(playersByToken, teamId).filter(
          player => player.role === 'captain',
        ).length;

        if (captainCount === 0) {
          emitAdminError(socket, 'missing_captains', 'Each team needs a captain before starting.');
          return;
        }

        if (captainCount !== 1) {
          emitAdminError(socket, 'invalid_captain_setup', 'Each team must have exactly one captain before starting.');
          return;
        }
      }

      state.status = 'active';
      state.ended = false;
      io.emit('game:started', {});

      // Immediately assign packets only to connected non-captain field agents so the
      // active game starts pumping packets without waiting for player actions.
      for (const player of playersByToken.values()) {
        if (!player || player.role === 'captain') {
          continue;
        }

        const connectedSocket = getConnectedPlayerSocket(activeSocketsByToken, player);
        // Do not create active packets for offline players — only assign when a socket is connected.
        if (connectedSocket && connectedSocket.connected) {
          assignPacketToPlayer(connectedSocket, state, player, packetFactory);
        }
      }
    });

    socket.on('admin:pause', payload => {
      if (!requireAdminAuthorization(socket) || !validateEmptyAdminPayload(socket, payload)) {
        return;
      }

      if (state.status !== 'active') {
        emitAdminError(socket, 'not_active', 'Game must be active before it can be paused.');
        return;
      }

      state.status = 'paused';
      io.emit('game:paused', {});
    });

    socket.on('admin:resume', payload => {
      if (!requireAdminAuthorization(socket) || !validateEmptyAdminPayload(socket, payload)) {
        return;
      }

      if (state.status !== 'paused') {
        emitAdminError(socket, 'not_paused', 'Game must be paused before it can be resumed.');
        return;
      }

      state.status = 'active';
      io.emit('game:resumed', {});
    });

    socket.on('admin:reset', payload => {
      if (!requireAdminAuthorization(socket) || !validateEmptyAdminPayload(socket, payload)) {
        return;
      }

      resetGameState(state);

      for (const player of playersByToken.values()) {
        player.role = 'field_agent';
        syncConnectedPlayer(getConnectedPlayerSocket(activeSocketsByToken, player), state, player);
      }

      io.emit('game:reset', {});
    });

    socket.on('admin:set_solve_threshold', payload => {
      if (!requireAdminAuthorization(socket) || !validateSolveThresholdPayload(socket, state, payload)) {
        return;
      }

      if (state.status !== 'lobby') {
        emitAdminError(socket, 'not_in_lobby', 'Solve thresholds can only be changed in the lobby.');
        return;
      }

      const level = Number(payload?.level);
      const value = Number(payload?.value);

      setSolveThreshold(state, level, value);
    });
  });

  return { state, playersByToken };
}
