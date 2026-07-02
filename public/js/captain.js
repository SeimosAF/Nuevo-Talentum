import { createSocketClient, getStoredToken, requireRole, setStoredToken } from './socket-client.js';
import { createBruteForceBar } from './components/brute-force-bar.js';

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

function resolvePanels(mount) {
  const panels = mount?.querySelectorAll?.('[data-tab-panel]') ?? [];
  return {
    feed: panels[0] ?? mount,
    attack: panels[1] ?? mount,
    status: panels[2] ?? mount,
  };
}

function renderFeedPanel(panel, viewState, selectedId, statusText) {
  if (!panel) {
    return;
  }

  const fragmentList = panel.querySelector?.('[data-fragment-list]');
  const fragmentStatus = panel.querySelector?.('[data-fragment-status]');
  
  if (!fragmentList) {
    // Fallback for tests that don't have the new structure
    const fragments = viewState.fragments.length === 0
      ? ['No fragments yet.']
      : viewState.fragments.map(fragment => {
        const used = viewState.usedFragments.has(fragment.fragmentId) ? '✓' : '•';
        const selected = fragment.fragmentId === selectedId ? ' [selected]' : '';
        return `${used} ${fragment.word} — ${fragment.agentNickname}${selected}`;
      });

    panel.textContent = [
      'Feed',
      `Status: ${statusText}`,
      ...fragments,
    ].join('\n');
    return;
  }

  // New interactive rendering
  if (viewState.fragments.length === 0) {
    fragmentList.innerHTML = '<p>No fragments yet.</p>';
  } else {
    const fragmentsHTML = viewState.fragments.map(fragment => {
      const used = viewState.usedFragments.has(fragment.fragmentId) ? '✓' : '•';
      const selected = fragment.fragmentId === selectedId ? ' [SELECTED]' : '';
      return `<button type="button" data-select-fragment data-fragment-id="${fragment.fragmentId}">${used} ${fragment.word} — ${fragment.agentNickname}${selected}</button>`;
    }).join('');
    fragmentList.innerHTML = fragmentsHTML;
  }

  if (fragmentStatus) {
    fragmentStatus.textContent = `Status: ${statusText}`;
  }

  // Update attack panel selected fragment display
  const attackPanel = panel.parentElement?.querySelector?.('[data-tab="attack"]');
  const selectedFragmentEl = attackPanel?.querySelector?.('[data-selected-fragment]');
  if (selectedFragmentEl) {
    const selectedFragment = viewState.fragments.find(f => f.fragmentId === selectedId);
    selectedFragmentEl.textContent = selectedFragment
      ? `Selected: ${selectedFragment.word} — ${selectedFragment.agentNickname}`
      : 'No fragment selected.';
  }
}

function renderStatusPanel(panel, viewState) {
  if (!panel) {
    return;
  }

  const teamLines = Object.entries(viewState.teams).map(([teamId, team]) => (
    `${teamId}: level ${team.level}, ${team.brute_force_progress}% progress, solves ${team.solves}`
  ));

  panel.textContent = [
    'Status',
    ...teamLines,
  ].join('\n');
}

function handleCaptainStateSync(mount, viewState, payload) {
  const player = payload?.player ?? null;
  globalThis.__NUEVO_TALENTUM_PLAYER__ = player;

  if (!player) {
    setStoredToken(null);
    redirectTo('/');
    return false;
  }

  viewState.player = player;
  viewState.status = payload?.state?.status ?? viewState.status;
  viewState.teams = {
    ...viewState.teams,
    ...(payload?.state?.teams ?? {}),
  };

  mount.dataset.playerRole = player.role ?? '';
  mount.dataset.currentTeam = player.team ?? '';

  if (!requireRole('captain', player)) {
    redirectTo('/field-agent');
    return false;
  }

  return true;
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
  const panels = resolvePanels(mount);
  // Render bar into its sub-container so it doesn't wipe the submit button
  const bruteForceContainer = panels.attack?.querySelector?.('[data-brute-force-display]') ?? panels.attack;
  const attackBar = createBruteForceBar(bruteForceContainer);
  const viewState = {
    fragments: [],
    usedFragments: new Set(),
    selectedFragmentId: null,
    player: null,
    status: 'lobby',
    teams: {
      Alpha: { level: 1, brute_force_progress: 0, solves: 0 },
      Omega: { level: 1, brute_force_progress: 0, solves: 0 },
    },
  };

  function syncPanels() {
    renderFeedPanel(panels.feed, viewState, viewState.selectedFragmentId, mount.dataset.fragmentStatus ?? 'idle');
    renderStatusPanel(panels.status, viewState);
    if (viewState.player?.team) {
      const team = viewState.teams[viewState.player.team] ?? { level: 1, brute_force_progress: 0 };
      attackBar.setProgress({
        teamId: viewState.player.team,
        progress: team.brute_force_progress ?? 0,
        level: team.level ?? 1,
      });
    }
  }

  function selectFragment(fragmentId) {
    viewState.selectedFragmentId = fragmentId ?? null;
    mount.dataset.selectedFragmentId = viewState.selectedFragmentId ?? '';
    mount.dataset.fragmentStatus = 'selected';
    syncPanels();
    return viewState.fragments.find(fragment => fragment.fragmentId === fragmentId) ?? null;
  }

  function submitSelectedFragment() {
    if (!viewState.selectedFragmentId) {
      mount.dataset.fragmentStatus = 'missing';
      syncPanels();
      return null;
    }

    if (viewState.usedFragments.has(viewState.selectedFragmentId)) {
      mount.dataset.fragmentStatus = 'blocked';
      syncPanels();
      return null;
    }

    const payload = { fragmentId: viewState.selectedFragmentId };
    mount.dataset.fragmentStatus = 'pending';
    syncPanels();
    client?.socket?.emit?.('captain:submit_fragment', payload);
    return payload;
  }

  mount.dataset.controllerReady = 'true';
  mount.dataset.fragmentStatus = 'idle';
  applyCaptainTabState(mount, state);
  syncPanels();

  mount.querySelectorAll?.('[data-tab]')?.forEach(button => {
    button.addEventListener?.('click', () => {
      const nextState = nextTabState(activeTabFromState(state), button.dataset?.tab);
      state.feed = nextState.feed;
      state.attack = nextState.attack;
      state.status = nextState.status;
      applyCaptainTabState(mount, state);
    });
  });

  // Wire fragment selection via event delegation on feed panel
  if (panels.feed?.addEventListener) {
    panels.feed.addEventListener('click', e => {
      const btn = e.target.closest('[data-select-fragment]');
      if (!btn) return;
      selectFragment(btn.dataset.fragmentId);
    });
  }

  // Wire submit fragment button
  const submitFragmentBtn = mount.querySelector('[data-submit-fragment]');
  submitFragmentBtn?.addEventListener?.('click', () => {
    submitSelectedFragment();
  });

  const client = createSocketClient({
    role: 'captain',
    onStateSync: payload => {
      if (handleCaptainStateSync(mount, viewState, payload)) {
        syncPanels();
      }
    },
  });

  if (client?.socket) {
    client.socket.on('fragment:new', fragment => {
      viewState.fragments = [fragment, ...viewState.fragments];
      mount.dataset.fragmentStatus = 'queued';
      syncPanels();
    });

    client.socket.on('team:progress_update', payload => {
      const teamId = payload?.teamId;
      if (!teamId) return;
      viewState.teams[teamId] = {
        ...(viewState.teams[teamId] ?? {}),
        brute_force_progress: payload.progress ?? 0,
        level: payload.level ?? viewState.teams[teamId]?.level ?? 1,
      };
      syncPanels();
    });

    client.socket.on('team:level_up', payload => {
      const teamId = payload?.teamId;
      if (!teamId) return;
      viewState.teams[teamId] = {
        ...(viewState.teams[teamId] ?? {}),
        level: payload.newLevel ?? viewState.teams[teamId]?.level ?? 1,
        brute_force_progress: 0,
      };
      attackBar.reset(payload?.newLevel ?? 1);
      syncPanels();
    });

    client.socket.on('game:ended', payload => {
      mount.dataset.fragmentStatus = `winner:${payload?.winnerTeam ?? 'unknown'}`;
      syncPanels();
    });

    client.socket.on('captain:fragment_submitted', payload => {
      if (payload?.accepted === false) {
        mount.dataset.fragmentStatus = 'blocked';
      } else if (payload?.fragmentId) {
        viewState.usedFragments.add(payload.fragmentId);
        mount.dataset.fragmentStatus = 'submitted';
      }
      syncPanels();
    });

    client.socket.on('game:reset', () => {
      viewState.fragments = [];
      viewState.usedFragments = new Set();
      viewState.selectedFragmentId = null;
      mount.dataset.fragmentStatus = 'idle';
      syncPanels();
    });
  }

  return {
    mount,
    state,
    viewState,
    client,
    selectFragment,
    submitSelectedFragment,
    components: {
      attackBar,
    },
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
