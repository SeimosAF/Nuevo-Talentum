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

export function requireRole(role, player) {
  return typeof role === 'string' && role.length > 0 && Boolean(player) && player.role === role;
}
