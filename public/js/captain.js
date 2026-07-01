import { createSocketClient, getStoredToken, requireRole, setStoredToken } from './socket-client.js';

const TAB_NAMES = ['feed', 'attack', 'status'];

function normalizeTab(value) {
  if (typeof value !== 'string') return null;

  const tab = value.trim().toLowerCase();
  return TAB_NAMES.includes(tab) ? tab : null;
}

export function nextTabState(current, requested) {
  const activeTab = normalizeTab(requested) ?? normalizeTab(current) ?? 'feed';

  return {
    feed: activeTab === 'feed',
    attack: activeTab === 'attack',
    status: activeTab === 'status',
  };
}

function activeTabFromState(state) {
  if (state.feed) return 'feed';
  if (state.attack) return 'attack';
  return 'status';
}

function redirectTo(path) {
  const location = globalThis.window?.location ?? globalThis.location ?? null;
  if (typeof location?.replace === 'function') {
    location.replace(path);
    return true;
  }

  return false;
}

function applyCaptainTabState(root, state) {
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

function handleCaptainStateSync(mount, payload) {
  const player = payload?.player ?? null;
  globalThis.__NUEVO_TALENTUM_PLAYER__ = player;

  if (!player) {
    setStoredToken(null);
    redirectTo('/');
    return;
  }

  mount.dataset.playerRole = player.role ?? '';

  if (!requireRole('captain', player)) {
    redirectTo('/field-agent');
  }
}

export function bootCaptainController(root = globalThis.document) {
  if (!root?.querySelector) return null;

  const mount = root.querySelector('[data-captain-app]');
  if (!mount) return null;

  if (!getStoredToken()) {
    redirectTo('/');
    return null;
  }

  const state = nextTabState('feed', mount.dataset?.activeTab);

  mount.dataset.controllerReady = 'true';
  applyCaptainTabState(mount, state);

  mount.querySelectorAll?.('[data-tab]')?.forEach(button => {
    button.addEventListener?.('click', () => {
      const nextState = nextTabState(activeTabFromState(state), button.dataset?.tab);
      state.feed = nextState.feed;
      state.attack = nextState.attack;
      state.status = nextState.status;
      applyCaptainTabState(mount, state);
    });
  });

  const client = createSocketClient({
    role: 'captain',
    onStateSync: payload => {
      handleCaptainStateSync(mount, payload);
    },
  });

  return {
    mount,
    state,
    client,
  };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      bootCaptainController();
    });
  } else {
    bootCaptainController();
  }
}
