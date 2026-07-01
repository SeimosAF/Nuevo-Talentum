import { createSocketClient, getStoredToken, setStoredToken } from './socket-client.js';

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

  // Guard: require a stored token. Do not rely on a global player role here —
  // admin auth is handled via socket events (admin:authenticate -> admin:authenticated/admin:error).
  const token = getStoredToken();

  if (!token) {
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

  const tokenInput = mount.querySelector?.('[data-token-input]');
  if (tokenInput) {
    const storedToken = getStoredToken();
    if (storedToken && !tokenInput.value) {
      tokenInput.value = storedToken;
    }

    tokenInput.addEventListener?.('change', () => {
      setStoredToken(tokenInput.value);
      // if client exists, attempt to re-authenticate with the updated key
      if (client?.socket?.emit) {
        try {
          client.socket.emit('admin:authenticate', { key: tokenInput.value });
        } catch {}
      }
    });
  }

  // Create socket client and attempt admin authentication if socket available.
  const client = createSocketClient({
    role: 'admin',
    onConnect: api => {
      // prefer explicit key input, then stored key
      const attemptKey = tokenInput?.value || getStoredToken() || token;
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
    token,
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
