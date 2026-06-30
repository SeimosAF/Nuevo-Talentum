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
  const activeSocketsByToken = new Map();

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

      socket.data.playerId = player.id;
      claimOwnership(token, socket);
      ensurePlayerRoom(socket, player);
      syncPlayer(socket, state, normalizePlayer(player));
    });
  });

  return { state, playersByToken };
}
