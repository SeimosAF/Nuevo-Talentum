import { getStoredToken, setStoredToken, requireRole } from './socket-client.js';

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

  // Guard: require a stored token and a player with admin/facilitator role.
  const token = getStoredToken();
  const player = globalThis.__NUEVO_TALENTUM_PLAYER__ ?? null;

  if (!token) {
    redirectTo('/');
    return null;
  }

  if (!player || !(requireRole('admin', player) || requireRole('facilitator', player))) {
    redirectTo('/');
    return null;
  }

  mount.dataset.controllerReady = 'true';

  // reflect role on mount for tests and behavior parity with other controllers
  mount.dataset.playerRole = player.role ?? '';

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
    });
  }

  return {
    mount,
    state,
    token,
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
