const TOKEN_STORAGE_KEY = 'nuevo-talentum:socket-token';

function getStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function getStoredToken() {
  const storage = getStorage();
  if (!storage) return null;

  const token = storage.getItem(TOKEN_STORAGE_KEY);
  return token && token.trim() ? token : null;
}

export function setStoredToken(token) {
  const storage = getStorage();
  const normalized = typeof token === 'string' ? token.trim() : '';

  if (!storage) {
    return normalized || null;
  }

  if (normalized) {
    storage.setItem(TOKEN_STORAGE_KEY, normalized);
  } else {
    storage.removeItem(TOKEN_STORAGE_KEY);
  }

  return normalized || null;
}

function getSocketFactory(socketFactory) {
  if (typeof socketFactory === 'function') {
    return socketFactory;
  }

  const browserWindow = globalThis.window ?? null;
  if (typeof browserWindow?.io === 'function') {
    return browserWindow.io.bind(browserWindow);
  }

  if (typeof globalThis.io === 'function') {
    return globalThis.io;
  }

  return null;
}

function getSocketUrl() {
  const origin = globalThis.window?.location?.origin ?? globalThis.location?.origin ?? '';
  return typeof origin === 'string' && origin.trim() ? origin : undefined;
}

function resolvePayload(payload, api) {
  if (typeof payload === 'function') {
    return payload(api);
  }

  return payload ?? null;
}

function createNoopSocketClient() {
  return {
    socket: null,
    role: null,
    status: 'unavailable',
    connected: false,
    lastSync: null,
    lastIdentity: null,
    connect() {
      return null;
    },
    disconnect() {
      return null;
    },
    reconnect() {
      return null;
    },
    sendIdentity() {
      return null;
    },
    register() {
      return null;
    },
    getStoredToken,
    setStoredToken,
  };
}

export function createSocketClient({
  role = null,
  onStateSync,
  registerPayload,
  socketFactory,
  onConnect,
  onDisconnect,
  onConnectError,
  autoConnect = true,
} = {}) {
  const ioFactory = getSocketFactory(socketFactory);
  if (!ioFactory) {
    return createNoopSocketClient();
  }

  const socket = ioFactory(getSocketUrl(), {
    autoConnect: false,
    reconnection: true,
  });

  const state = {
    connected: Boolean(socket.connected),
    lastSync: null,
    lastIdentity: null,
  };

  let api;

  function emitRegister() {
    const payload = resolvePayload(registerPayload, api);
    if (!payload || typeof payload !== 'object') {
      return null;
    }

    const nextPayload = { ...payload };
    socket.emit('player:register', nextPayload);
    state.lastIdentity = { type: 'register', payload: nextPayload };
    return state.lastIdentity;
  }

  function emitReconnect() {
    const token = getStoredToken();
    if (!token) {
      return null;
    }

    socket.emit('player:reconnect', { token });
    state.lastIdentity = { type: 'reconnect', token };
    return state.lastIdentity;
  }

  function sendIdentity() {
    return emitReconnect() ?? emitRegister();
  }

  api = {
    socket,
    role,
    get status() {
      return state.connected ? 'connected' : 'disconnected';
    },
    get connected() {
      return state.connected;
    },
    get lastSync() {
      return state.lastSync;
    },
    get lastIdentity() {
      return state.lastIdentity;
    },
    connect() {
      socket.connect();
      return api;
    },
    disconnect() {
      socket.disconnect();
      return api;
    },
    reconnect() {
      return sendIdentity();
    },
    sendIdentity,
    register: emitRegister,
    getStoredToken,
    setStoredToken,
  };

  socket.on('connect', () => {
    state.connected = true;
    sendIdentity();
    onConnect?.(api);
  });

  socket.on('disconnect', reason => {
    state.connected = false;
    onDisconnect?.(reason, api);
  });

  socket.on('connect_error', error => {
    onConnectError?.(error, api);
  });

  socket.on('game:state_sync', payload => {
    state.lastSync = payload ?? null;

    const playerToken = payload?.player?.token;
    if (typeof playerToken === 'string' && playerToken.trim()) {
      setStoredToken(playerToken);
    } else if (payload && Object.prototype.hasOwnProperty.call(payload, 'player') && payload.player === null) {
      setStoredToken(null);
    }

    onStateSync?.(payload, api);
  });

  if (autoConnect) {
    socket.connect();
  }

  return api;
}

export function requireRole(role, player) {
  return typeof role === 'string' && role.length > 0 && Boolean(player) && player.role === role;
}
