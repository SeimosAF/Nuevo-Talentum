import { getStoredToken, requireRole, setStoredToken } from './socket-client.js';

function getAdminPlayer(root = globalThis) {
  return root?.__NUEVO_TALENTUM_PLAYER__ ?? null;
}

export function bootAdminController(root = globalThis.document) {
  if (!root?.querySelector) return null;

  const mount = root.querySelector('[data-admin-app]');
  if (!mount) return null;

  const player = getAdminPlayer(globalThis);
  if (player && !requireRole('admin', player)) {
    return null;
  }

  mount.dataset.controllerReady = 'true';

  const tokenInput = mount.querySelector?.('[data-token-input]');
  if (tokenInput) {
    const storedToken = getStoredToken();
    if (storedToken && !tokenInput.value) {
      tokenInput.value = storedToken;
    }

    tokenInput.addEventListener?.('change', () => {
      setStoredToken(tokenInput.value);
    });
  }

  return {
    mount,
    token: getStoredToken(),
  };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      bootAdminController();
    });
  } else {
    bootAdminController();
  }
}
