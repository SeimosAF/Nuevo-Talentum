import { randomUUID } from 'node:crypto';

import { normalizeAnswer } from './cipher.js';
import {
  applyFragment,
  cipherForTeam,
  createGameState,
  resetGameState,
  setSolveThreshold,
} from './state.js';
import { WORD_DICTIONARY_GAMEPLAY_WORDS } from '../db/seed.js';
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

function serializeState(state) {
  const teams = Object.fromEntries(
    Object.entries(state.teams ?? {}).map(([teamId, team]) => [
      teamId,
      {
        level: team.level,
        solves: team.solves,
        brute_force_progress: team.brute_force_progress,
        servers_defeated: team.servers_defeated,
      },
    ]),
  );

  return {
    status: state.status,
    ended: Boolean(state.ended),
    winnerTeam: state.winnerTeam ?? null,
    thresholds: { ...(state.thresholds ?? {}) },
    teams,
  };
}

function logEvent(logger, level, event, data) {
  if (!logger || typeof logger[level] !== 'function') {
    return null;
  }

  return logger[level](event, data);
}

function teamCandidateStore(candidatesByTeam, teamId) {
  if (!candidatesByTeam.has(teamId)) {
    candidatesByTeam.set(teamId, new Map());
  }

  return candidatesByTeam.get(teamId);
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
    logger = null,
    getRuntimeInfo = () => null,
  } = {},
) {
  const activeSocketsByToken = new Map();
  const candidatesByTeam = new Map();
  const packetFactory =
    providedPacketFactory ?? createPacketFactory({ words: WORD_DICTIONARY_GAMEPLAY_WORDS });
  const configuredAdminAuthKey =
    typeof adminAuthKey === 'string' && adminAuthKey.trim() ? adminAuthKey : 'dev-admin';

  function buildAdminSnapshot() {
    return {
      runtime: getRuntimeInfo?.() ?? null,
      log: [...(logger?.entries ?? [])],
      state: serializeState(state),
      players: [...playersByToken.values()]
        .map(player => {
          const activeSocket = getConnectedPlayerSocket(activeSocketsByToken, player);
          return {
            id: player.id,
            nickname: player.nickname,
            team: player.team,
            role: player.role ?? 'field_agent',
            connected: Boolean(activeSocket?.connected),
          };
        })
        .sort((left, right) => `${left.team}:${left.nickname}`.localeCompare(`${right.team}:${right.nickname}`)),
    };
  }

  function emitAdminState() {
    const snapshot = buildAdminSnapshot();
    for (const adminSocket of io.sockets.sockets.values()) {
      if (adminSocket.data.adminAuthorized) {
        adminSocket.emit('admin:state_update', snapshot);
      }
    }
    return snapshot;
  }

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
    emitAdminState();

    socket.on('disconnect', reason => {
      const player = socket.data.playerToken ? playersByToken.get(socket.data.playerToken) : null;
      if (player) {
        logEvent(logger, 'info', 'player.disconnected', {
          playerId: player.id,
          nickname: player.nickname,
          team: player.team,
          reason,
        });
      } else if (socket.data.adminAuthorized) {
        logEvent(logger, 'info', 'admin.disconnected', { reason });
      }

      emitAdminState();
    });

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
      logEvent(logger, 'info', 'player.registered', {
        playerId: player.id,
        nickname: player.nickname,
        team: player.team,
      });
      emitAdminState();
    });

    socket.on('player:reconnect', payload => {
      const token = payload?.token;
      const player = token ? playersByToken.get(token) : null;

      if (!player) {
        syncPlayer(socket, state, null);
        logEvent(logger, 'warn', 'player.reconnect_missing', { token });
        emitAdminState();
        return;
      }

      socket.data.playerId = player.id;
      claimOwnership(token, socket);
      ensurePlayerRooms(socket, player);
      syncPlayer(socket, state, normalizePlayer(player));
      if (state.status === 'active') {
        assignPacketToPlayer(socket, state, normalizePlayer(player), packetFactory);
      }
      logEvent(logger, 'info', 'player.reconnected', {
        playerId: player.id,
        nickname: player.nickname,
        team: player.team,
      });
      emitAdminState();
    });

    socket.on('admin:authenticate', payload => {
      const key = isPlainObject(payload) && typeof payload.key === 'string' ? payload.key : null;

      if (key !== configuredAdminAuthKey) {
        logEvent(logger, 'warn', 'admin.authentication_failed', {});
        emitAdminError(socket, 'UNAUTHORIZED', 'Admin authentication required.');
        return;
      }

      socket.data.adminAuthorized = true;
      socket.emit('admin:authenticated', { authorized: true });
      logEvent(logger, 'info', 'admin.authenticated', {});
      socket.emit('admin:state_update', buildAdminSnapshot());
    });

    socket.on('packet:submit', payload => {
      const token = socket.data.playerToken;
      const player = token ? playersByToken.get(token) : null;
      const packetId = payload?.packetId;
      const packet = packetId ? getActivePacket(state, packetId) : null;
      const answer = normalizeAnswer(payload?.answer);

      if (state.status !== 'active') {
        socket.emit('packet:result', {
          accepted: false,
          correct: false,
          packetId: packetId ?? null,
          message: 'La partida no está activa.',
        });
        return;
      }

      if (!player || !packet || packet.playerId !== player.id) {
        socket.emit('packet:result', {
          accepted: false,
          correct: false,
          packetId: packetId ?? null,
          message: 'Paquete no disponible para este agente.',
        });
        return;
      }

      const isCorrect = normalizeAnswer(packet.plaintext) === answer;

      packet.status = 'submitted';
      packet.submitted_at = new Date().toISOString();
      removeActivePacket(state, packet.id);

      socket.emit('packet:result', {
        accepted: true,
        correct: isCorrect,
        packetId: packet.id,
        message: 'Envío recibido. El capitán lo revisará.',
      });

      const candidate = {
        fragmentId: randomUUID(),
        packetId: packet.id,
        teamId: packet.team,
        agentId: player.id,
        agentNickname: player.nickname,
        submittedText: answer,
        expectedText: normalizeAnswer(packet.plaintext),
        correct: isCorrect,
        decision: null,
        reviewed: false,
        timestamp: Date.now(),
      };

      teamCandidateStore(candidatesByTeam, packet.team).set(candidate.fragmentId, candidate);
      io.to(captainRoom(packet.team)).emit('fragment:candidate', {
        fragmentId: candidate.fragmentId,
        packetId: candidate.packetId,
        teamId: candidate.teamId,
        agentNickname: candidate.agentNickname,
        submittedText: candidate.submittedText,
        correct: candidate.correct,
        timestamp: candidate.timestamp,
      });

      logEvent(logger, 'info', 'packet.submitted', {
        packetId: packet.id,
        playerId: player.id,
        teamId: packet.team,
        correct: isCorrect,
      });

      if (state.status === 'active') {
        assignPacketToPlayer(socket, state, player, packetFactory);
      }
      emitAdminState();
    });

    socket.on('captain:review_fragment', payload => {
      const token = socket.data.playerToken;
      const player = token ? playersByToken.get(token) : null;
      const fragmentId = payload?.fragmentId;
      const decision = payload?.decision === 'approve' || payload?.decision === 'reject'
        ? payload.decision
        : null;

      if (!player || player.role !== 'captain') {
        socket.emit('captain:review_result', {
          accepted: false,
          fragmentId: fragmentId ?? null,
          message: 'Solo el capitán puede revisar envíos.',
        });
        return;
      }

      if (!decision) {
        socket.emit('captain:review_result', {
          accepted: false,
          fragmentId: fragmentId ?? null,
          message: 'Decisión inválida.',
        });
        return;
      }

      const candidates = teamCandidateStore(candidatesByTeam, player.team);
      const candidate = typeof fragmentId === 'string' ? candidates.get(fragmentId) ?? null : null;

      if (!candidate) {
        socket.emit('captain:review_result', {
          accepted: false,
          fragmentId: fragmentId ?? null,
          message: 'Envío no encontrado.',
        });
        return;
      }

      if (candidate.reviewed) {
        socket.emit('captain:review_result', {
          accepted: false,
          fragmentId,
          message: 'Envío ya revisado.',
        });
        return;
      }

      if (state.status !== 'active') {
        socket.emit('captain:review_result', {
          accepted: false,
          fragmentId: candidate.fragmentId,
          message: 'La partida debe estar activa para revisar envíos.',
        });
        return;
      }

      candidate.reviewed = true;
      candidate.decision = decision;
      candidate.reviewedBy = player.id;
      candidate.reviewedAt = Date.now();

      let progressed = false;
      let ended = false;
      let levelUp = false;

      if (decision === 'approve' && candidate.correct) {
        const result = applyFragment(state, player.team);
        progressed = true;
        levelUp = result.levelUp;
        ended = result.ended;

        const team = state.teams[player.team];
        io.emit('team:progress_update', {
          teamId: player.team,
          progress: team.brute_force_progress,
          level: team.level,
        });

        if (levelUp) {
          io.emit('team:level_up', {
            teamId: player.team,
            newLevel: team.level,
            cipherType: cipherForTeam(team.level),
          });
          logEvent(logger, 'info', 'team.level_up', {
            teamId: player.team,
            level: team.level,
          });
        }

        if (ended) {
          if (state.activePackets instanceof Map) {
            state.activePackets.clear();
          }
          const winnerTeam = state.winnerTeam ?? player.team;
          io.emit('game:ended', {
            winnerTeam,
          });
          logEvent(logger, 'info', 'game.ended', {
            winnerTeam,
          });
        }
      }

      io.to(captainRoom(player.team)).emit('fragment:reviewed', {
        fragmentId: candidate.fragmentId,
        teamId: player.team,
        decision,
        correct: candidate.correct,
        progressed,
      });

      socket.emit('captain:review_result', {
        accepted: true,
        fragmentId: candidate.fragmentId,
        decision,
        correct: candidate.correct,
        progressed,
        message: progressed
          ? 'Revisión aplicada.'
          : decision === 'approve'
            ? 'Aprobado sin progreso (envío incorrecto).'
            : 'Revisión rechazada.',
      });

      logEvent(logger, 'info', 'captain.fragment_reviewed', {
        fragmentId: candidate.fragmentId,
        teamId: player.team,
        captainId: player.id,
        decision,
        correct: candidate.correct,
        progressed,
      });

      emitAdminState();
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
        return;
      }
      logEvent(logger, 'info', 'admin.assign_captain', {
        playerId: payload?.playerId,
        teamId: payload?.teamId,
      });
      emitAdminState();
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
      logEvent(logger, 'info', 'admin.random_captain', {
        playerId: chosenPlayer.id,
        teamId,
      });
      emitAdminState();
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
      state.winnerTeam = null;
      io.emit('game:started', {});
      logEvent(logger, 'info', 'game.started', {});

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
      emitAdminState();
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
      logEvent(logger, 'info', 'game.paused', {});
      emitAdminState();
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
      logEvent(logger, 'info', 'game.resumed', {});

      for (const player of playersByToken.values()) {
        if (!player || player.role === 'captain') {
          continue;
        }

        const connectedSocket = getConnectedPlayerSocket(activeSocketsByToken, player);
        if (connectedSocket && connectedSocket.connected) {
          assignPacketToPlayer(connectedSocket, state, player, packetFactory);
        }
      }

      emitAdminState();
    });

    socket.on('admin:reset', payload => {
      if (!requireAdminAuthorization(socket) || !validateEmptyAdminPayload(socket, payload)) {
        return;
      }

      resetGameState(state);
      for (const fragments of candidatesByTeam.values()) {
        fragments.clear();
      }

      for (const player of playersByToken.values()) {
        player.role = 'field_agent';
        syncConnectedPlayer(getConnectedPlayerSocket(activeSocketsByToken, player), state, player);
      }

      io.emit('game:reset', {});
      logEvent(logger, 'info', 'game.reset', {});
      emitAdminState();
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
      logEvent(logger, 'info', 'admin.set_solve_threshold', { level, value });
      emitAdminState();
    });
  });

  return { state, playersByToken };
}
