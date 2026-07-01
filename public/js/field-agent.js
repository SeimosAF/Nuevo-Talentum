import { createSocketClient, getStoredToken, requireRole, setStoredToken } from './socket-client.js';

function redirectTo(path) {
  const location = globalThis.window?.location ?? globalThis.location ?? null;
  if (typeof location?.replace === 'function') {
    location.replace(path);
    return true;
  }

  return false;
}

export function bootFieldAgentController(root = globalThis.document) {
  if (!root?.querySelector) return null;

  const mount = root.querySelector('[data-field-agent-app]');
  if (!mount) return null;

  if (!getStoredToken()) {
    redirectTo('/');
    return null;
  }

  mount.dataset.controllerReady = 'true';

  const client = createSocketClient({
    role: 'field_agent',
    onStateSync: payload => {
      const player = payload?.player ?? null;
      globalThis.__NUEVO_TALENTUM_PLAYER__ = player;

      if (!player) {
        setStoredToken(null);
        redirectTo('/');
        return;
      }

      mount.dataset.playerRole = player.role ?? '';

      if (requireRole('captain', player)) {
        redirectTo('/captain');
      } else if (!requireRole('field_agent', player)) {
        redirectTo('/');
      }
    },
  });

  return {
    mount,
    client,
    token: getStoredToken(),
  };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      bootFieldAgentController();
    });
  } else {
    bootFieldAgentController();
  }
}
