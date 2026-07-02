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

function candidateStateLabel(candidate) {
  if (!candidate) return 'sin seleccionar';
  if (!candidate.reviewed) return 'pendiente';
  return candidate.decision === 'approve' ? 'aprobado' : 'rechazado';
}

function candidateTeamLabel(candidate) {
  const teamId = candidate?.teamId ?? candidate?.team ?? null;
  return teamId ? ` [Equipo ${teamId}]` : '';
}

function clearNodeContent(node) {
  if (!node) return;
  if (typeof node.replaceChildren === 'function') {
    node.replaceChildren();
    return;
  }
  if ('textContent' in node) {
    node.textContent = '';
  }
}

function renderFeedPanel(panel, viewState, selectedId, statusText) {
  if (!panel) {
    return;
  }

  const fragmentList = panel.querySelector?.('[data-fragment-list]');
  const fragmentStatus = panel.querySelector?.('[data-fragment-status]');
  const doc = panel.ownerDocument ?? globalThis.document ?? null;
  const sortedCandidates = [...viewState.fragments].sort((left, right) => right.timestamp - left.timestamp);

  if (!fragmentList) {
    const fragments = sortedCandidates.length === 0
      ? ['Sin envíos para revisar.']
      : sortedCandidates.map(candidate => {
        const correctness = candidate.correct ? '✓ correcto' : '✗ incorrecto';
        const reviewTag = candidate.reviewed ? `[${candidate.decision}]` : '[pendiente]';
        const selected = candidate.fragmentId === selectedId ? ' [seleccionado]' : '';
        return `${reviewTag} ${candidate.submittedText} — ${candidate.agentNickname}${candidateTeamLabel(candidate)} (${correctness})${selected}`;
      });

    panel.textContent = [
      'Revisión',
      `Estado: ${statusText}`,
      ...fragments,
    ].join('\n');
    return;
  }

  if (sortedCandidates.length === 0) {
    if (doc?.createElement && typeof fragmentList.appendChild === 'function') {
      clearNodeContent(fragmentList);
      const emptyState = doc.createElement('p');
      emptyState.textContent = 'Sin envíos para revisar.';
      fragmentList.appendChild(emptyState);
    } else {
      fragmentList.textContent = 'Sin envíos para revisar.';
    }
  } else {
    const fragmentLines = sortedCandidates.map(candidate => {
      const correctness = candidate.correct ? '✅ correcto' : '❌ incorrecto';
      const reviewTag = candidate.reviewed ? `(${candidate.decision === 'approve' ? 'aprobado' : 'rechazado'})` : '(pendiente)';
      const selected = candidate.fragmentId === selectedId ? ' [SELECCIONADO]' : '';
      return `${correctness} ${candidate.submittedText} — ${candidate.agentNickname}${candidateTeamLabel(candidate)} ${reviewTag}${selected}`;
    });

    if (doc?.createElement && typeof fragmentList.appendChild === 'function') {
      clearNodeContent(fragmentList);
      sortedCandidates.forEach((candidate, index) => {
        const button = doc.createElement('button');
        button.type = 'button';
        button.dataset.selectFragment = '';
        button.dataset.fragmentId = candidate.fragmentId;
        button.textContent = fragmentLines[index];
        fragmentList.appendChild(button);
      });
    } else {
      fragmentList.textContent = fragmentLines.join('\n');
    }
  }

  if (fragmentStatus) {
    fragmentStatus.textContent = `Estado: ${statusText}`;
  }

  const attackPanel = panel.parentElement?.querySelector?.('[data-tab="attack"]');
  const selectedFragmentEl = attackPanel?.querySelector?.('[data-selected-fragment]');
  if (selectedFragmentEl) {
    const selectedCandidate = viewState.fragments.find(f => f.fragmentId === selectedId);
    selectedFragmentEl.textContent = selectedCandidate
      ? `Seleccionado: ${selectedCandidate.submittedText} — ${selectedCandidate.agentNickname}${candidateTeamLabel(selectedCandidate)} (${selectedCandidate.correct ? 'correcto' : 'incorrecto'})`
      : 'Ningún envío seleccionado.';
  }
}

function renderStatusPanel(panel, viewState) {
  if (!panel) {
    return;
  }

  const teamLines = Object.entries(viewState.teams).map(([teamId, team]) => (
    `${teamId}: nivel ${team.level}, progreso ${team.brute_force_progress}%, aciertos ${team.solves}`
  ));

  panel.textContent = [
    'Estado',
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

function updateEndingPanel(endingPanel, player, winnerTeam) {
  const won = Boolean(player?.team) && winnerTeam === player.team;
  if (endingPanel) {
    endingPanel.hidden = false;
    endingPanel.dataset.result = won ? 'win' : 'lose';
    endingPanel.textContent = won
      ? '¡Victoria! Tu equipo dominó la misión.'
      : 'Derrota. El otro equipo completó el objetivo final.';
  }
  return won ? 'win' : 'lose';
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
  const endingPanel = mount.querySelector?.('[data-ending-screen]');
  // Render bar into its sub-container so it doesn't wipe the review controls
  const bruteForceContainer = panels.attack?.querySelector?.('[data-brute-force-display]') ?? panels.attack;
  const attackBar = createBruteForceBar(bruteForceContainer);
  const viewState = {
    fragments: [],
    selectedFragmentId: null,
    player: null,
    status: 'lobby',
    teams: {
      Alpha: { level: 1, brute_force_progress: 0, solves: 0 },
      Omega: { level: 1, brute_force_progress: 0, solves: 0 },
    },
  };

  function syncPanels() {
    renderFeedPanel(
      panels.feed,
      viewState,
      viewState.selectedFragmentId,
      mount.dataset.fragmentStatus ?? 'en espera',
    );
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

  function findCandidate(fragmentId) {
    return viewState.fragments.find(candidate => candidate.fragmentId === fragmentId) ?? null;
  }

  function selectFragment(fragmentId) {
    viewState.selectedFragmentId = fragmentId ?? null;
    mount.dataset.selectedFragmentId = viewState.selectedFragmentId ?? '';
    mount.dataset.fragmentStatus = candidateStateLabel(findCandidate(viewState.selectedFragmentId));
    syncPanels();
    return findCandidate(fragmentId);
  }

  function reviewSelectedFragment(decision) {
    const selected = findCandidate(viewState.selectedFragmentId);
    if (!selected) {
      mount.dataset.fragmentStatus = 'sin selección';
      syncPanels();
      return null;
    }

    if (selected.reviewed) {
      mount.dataset.fragmentStatus = 'ya revisado';
      syncPanels();
      return null;
    }

    const payload = { fragmentId: selected.fragmentId, decision };
    mount.dataset.fragmentStatus = `enviando ${decision}`;
    syncPanels();
    client?.socket?.emit?.('captain:review_fragment', payload);
    return payload;
  }

  mount.dataset.controllerReady = 'true';
  mount.dataset.fragmentStatus = 'en espera';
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

  if (panels.feed?.addEventListener) {
    panels.feed.addEventListener('click', event => {
      const button = event.target.closest('[data-select-fragment]');
      if (!button) return;
      selectFragment(button.dataset.fragmentId);
    });
  }

  const approveBtn = mount.querySelector('[data-review-approve]');
  const rejectBtn = mount.querySelector('[data-review-reject]');
  approveBtn?.addEventListener?.('click', () => {
    reviewSelectedFragment('approve');
  });
  rejectBtn?.addEventListener?.('click', () => {
    reviewSelectedFragment('reject');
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
    client.socket.on('fragment:candidate', candidate => {
      viewState.fragments = [candidate, ...viewState.fragments];
      mount.dataset.fragmentStatus = 'nuevo envío';
      syncPanels();
    });

    client.socket.on('fragment:reviewed', payload => {
      const candidate = findCandidate(payload?.fragmentId);
      if (!candidate) return;
      candidate.reviewed = true;
      candidate.decision = payload?.decision;
      mount.dataset.fragmentStatus = candidateStateLabel(candidate);
      syncPanels();
    });

    client.socket.on('captain:review_result', payload => {
      if (payload?.accepted === false) {
        mount.dataset.fragmentStatus = payload?.message ?? 'bloqueado';
      } else if (payload?.fragmentId) {
        const candidate = findCandidate(payload.fragmentId);
        if (candidate) {
          candidate.reviewed = true;
          candidate.decision = payload.decision;
        }
        mount.dataset.fragmentStatus = payload?.message ?? candidateStateLabel(candidate);
      }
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
      mount.dataset.endResult = updateEndingPanel(endingPanel, viewState.player, payload?.winnerTeam ?? null);
      mount.dataset.fragmentStatus = 'partida finalizada';
      syncPanels();
    });

    client.socket.on('game:reset', () => {
      viewState.fragments = [];
      viewState.selectedFragmentId = null;
      mount.dataset.fragmentStatus = 'en espera';
      mount.dataset.endResult = '';
      if (endingPanel) {
        endingPanel.hidden = true;
        endingPanel.dataset.result = '';
        endingPanel.textContent = '';
      }
      syncPanels();
    });
  }

  return {
    mount,
    state,
    viewState,
    client,
    selectFragment,
    reviewSelectedFragment,
    submitSelectedFragment() {
      return reviewSelectedFragment('approve');
    },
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
