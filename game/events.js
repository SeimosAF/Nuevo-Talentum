import { randomUUID } from 'node:crypto';

import { createGameState } from './state.js';

function teamRoom(team) {
  return `team:${team}`;
}

function syncPlayer(socket, state, player) {
  socket.emit('game:state_sync', { state, player });
}

function ensurePlayerRoom(socket, player) {
  const nextRoom = teamRoom(player.team);
  const previousRoom = socket.data.teamRoom;

  if (previousRoom && previousRoom !== nextRoom) {
    socket.leave(previousRoom);
  }

  socket.join(nextRoom);
  socket.data.teamRoom = nextRoom;
}

function normalizePlayer(player) {
  return {
    ...player,
    role: player.role ?? 'field_agent',
  };
}

export function registerGameEvents(io, { state = createGameState(), playersByToken = new Map() } = {}) {
  io.on('connection', socket => {
    socket.on('player:register', payload => {
      const token = payload?.token ?? randomUUID();
      const existing = playersByToken.get(token);
      const player = normalizePlayer(
        existing
          ? {
              ...existing,
              nickname: payload?.nickname ?? existing.nickname,
              team: payload?.team ?? existing.team,
            }
          : {
              id: randomUUID(),
              nickname: payload?.nickname ?? 'Anonymous',
              team: payload?.team ?? 'Alpha',
              token,
              role: 'field_agent',
            },
      );

      playersByToken.set(token, player);
      socket.data.playerToken = token;
      socket.data.playerId = player.id;
      ensurePlayerRoom(socket, player);
      syncPlayer(socket, state, player);
    });

    socket.on('player:reconnect', payload => {
      const token = payload?.token;
      const player = token ? playersByToken.get(token) : null;

      if (!player) {
        syncPlayer(socket, state, null);
        return;
      }

      socket.data.playerToken = token;
      socket.data.playerId = player.id;
      ensurePlayerRoom(socket, player);
      syncPlayer(socket, state, normalizePlayer(player));
    });
  });

  return { state, playersByToken };
}
