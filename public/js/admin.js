import { createSocketClient, getStoredToken } from './socket-client.js';

const TAB_NAMES = ['players', 'controls', 'log'];

function normalizeTab(value) {
  if (typeof value !== 'string') return null;

  const tab = value.trim().toLowerCase();
  return TAB_NAMES.includes(tab) ? tab : null;
}

function nextTabState(current, requested) {
  const activeTab = normalizeTab(requested) ?? normalizeTab(current) ?? 'players';

  return {
    players: activeTab === 'players',
    controls: activeTab === 'controls',
    log: activeTab === 'log',
  };
}

function activeTabFromState(state) {
  if (state.players) return 'players';
  if (state.controls) return 'controls';
  return 'log';
}

function applyAdminTabState(root, state) {
  const activeTab = activeTabFromState(state);
  const tabButtons = root?.querySelectorAll?.('[data-tab]');
  const tabPanels = root?.querySelectorAll?.('[data-tab-panel]');

  tabButtons?.forEach(button => {
    const isActive = button.dataset?.tab === activeTab;
    button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });

  tabPanels?.forEach(panel => {
    panel.hidden = panel.dataset?.tab !== activeTab;
  });
}

function applyAdminStatus(root, status) {
  const statusText = typeof status === 'string' && status.trim() ? status.trim() : 'pending';
  const statusElement = root?.querySelector?.('[data-admin-status]');

  root.dataset.adminStatus = statusText;

  if (statusElement) {
    statusElement.textContent = statusText;
  }
}

function redirectTo(path) {
  const location = globalThis.window?.location ?? globalThis.location ?? null;
  if (typeof location?.replace === 'function') {
    location.replace(path);
    return true;
  }

  return false;
}

export function bootAdminController(root = globalThis.document) {
  if (!root?.querySelector) return null;

  const mount = root.querySelector('[data-admin-app]');
  if (!mount) return null;

  // Guard: require a stored player token. Do not rely on a global player role here —
  // admin auth is handled via socket events (admin:authenticate -> admin:authenticated/admin:error).
  const playerToken = getStoredToken();

  if (!playerToken) {
    redirectTo('/');
    return null;
  }

  mount.dataset.controllerReady = 'true';
  mount.dataset.adminAuthorized = 'false';
  applyAdminStatus(mount, 'pending');

  // reflect role on mount when available (tests and parity with other controllers)
  const player = globalThis.__NUEVO_TALENTUM_PLAYER__ ?? null;
  if (player) {
    mount.dataset.playerRole = player.role ?? '';
  } else {
    mount.dataset.playerRole = '';
  }

  const state = nextTabState('players', mount.dataset?.activeTab);
  applyAdminTabState(mount, state);

  mount.querySelectorAll?.('[data-tab]')?.forEach(button => {
    button.addEventListener?.('click', () => {
      const nextState = nextTabState(activeTabFromState(state), button.dataset?.tab);
      state.players = nextState.players;
      state.controls = nextState.controls;
      state.log = nextState.log;
      applyAdminTabState(mount, state);
    });
  });

  const adminKeyInput = mount.querySelector?.('[data-admin-key-input]');
  const ADMIN_KEY_STORAGE = 'nuevo-talentum:admin-key';
  function getAdminKey() {
    try {
      const storage = globalThis.localStorage ?? null;
      const k = storage?.getItem(ADMIN_KEY_STORAGE);
      return k && k.trim() ? k : null;
    } catch {
      return null;
    }
  }

  if (adminKeyInput) {
    const storedAdminKey = getAdminKey();
    if (storedAdminKey && !adminKeyInput.value) {
      adminKeyInput.value = storedAdminKey;
    }

    adminKeyInput.addEventListener?.('change', () => {
      try {
        const storage = globalThis.localStorage ?? null;
        const normalized = (adminKeyInput.value || '').trim();
        if (storage) {
          if (normalized) storage.setItem(ADMIN_KEY_STORAGE, normalized);
          else storage.removeItem(ADMIN_KEY_STORAGE);
        }
        // if client exists, attempt to re-authenticate with the updated key
        if (client?.socket?.emit) {
          try {
            client.socket.emit('admin:authenticate', { key: normalized });
          } catch {}
        }
      } catch {}
    });

    const adminSubmit = mount.querySelector?.('[data-admin-key-submit]');
    if (adminSubmit) {
      adminSubmit.addEventListener?.('click', () => {
        try {
          const normalized = (adminKeyInput?.value || '').trim();
          if (client?.socket?.emit) {
            try {
              client.socket.emit('admin:authenticate', { key: normalized });
            } catch {}
          }
          try {
            const storage = globalThis.localStorage ?? null;
            if (storage) {
              if (normalized) storage.setItem(ADMIN_KEY_STORAGE, normalized);
              else storage.removeItem(ADMIN_KEY_STORAGE);
            }
          } catch {}
        } catch {}
      });
    }
  }

  // Create socket client and attempt admin authentication if socket available.
  const client = createSocketClient({
    role: 'admin',
    onConnect: api => {
      // prefer explicit admin key input, then stored admin key, then player token
      const attemptKey = (adminKeyInput?.value || '').trim() || getAdminKey() || playerToken;
      if (attemptKey && api?.socket?.emit) {
        try {
          api.socket.emit('admin:authenticate', { key: attemptKey });
        } catch {}
      }
    },
    onDisconnect: () => {
      mount.dataset.adminAuthorized = 'false';
      applyAdminStatus(mount, 'pending');
    },
    onConnectError: () => {
      mount.dataset.adminAuthorized = 'false';
      applyAdminStatus(mount, 'pending');
    },
    onStateSync: payload => {
      const gameStatus = payload?.state?.status;
      if (typeof gameStatus === 'string' && gameStatus.trim()) {
        applyAdminStatus(mount, gameStatus);
      }
    },
  });

  if (client?.socket) {
    client.socket.on('admin:authenticated', payload => {
      mount.dataset.adminAuthorized = 'true';
      applyAdminStatus(mount, 'authenticated');
      const admin = payload?.admin ?? null;
      if (admin) {
        globalThis.__NUEVO_TALENTUM_PLAYER__ = admin;
        mount.dataset.playerRole = admin.role ?? '';
      }
    });

    client.socket.on('admin:error', () => {
      mount.dataset.adminAuthorized = 'false';
      applyAdminStatus(mount, 'unauthorized');
    });
  }

  return {
    mount,
    state,
    token: playerToken,
    client,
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
