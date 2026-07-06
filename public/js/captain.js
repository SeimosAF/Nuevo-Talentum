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

function candidateTeamLabel(candidate) {
  const teamId = candidate?.teamId ?? candidate?.team ?? null;
  return teamId ? ` [Equipo ${teamId}]` : '';
}

function candidateStateLabel(candidate) {
  if (!candidate) return 'sin seleccionar';
  if (!candidate.reviewed) return `pendiente (${candidate.pendingDecision === 'reject' ? 'rechazar' : 'aprobar'})`;
  const decision = candidate.decision === 'approve' ? 'aprobado' : 'rechazado';
  if (candidate.correct === true) return `${decision} (correcto)`;
  if (candidate.correct === false) return `${decision} (incorrecto)`;
  return decision;
}

function normalizeCandidate(candidate) {
  return {
    ...candidate,
    selected: Boolean(candidate?.selected),
    pendingDecision: candidate?.pendingDecision === 'reject' ? 'reject' : 'approve',
    reviewed: Boolean(candidate?.reviewed),
  };
}

function renderFeedPanel(panel, viewState, statusText) {
  if (!panel) return;
  const fragmentList = panel.querySelector?.('[data-fragment-list]');
  const fragmentStatus = panel.querySelector?.('[data-fragment-status]');
  const doc = panel.ownerDocument ?? globalThis.document ?? null;
  const sortedCandidates = [...viewState.fragments].sort((left, right) => right.timestamp - left.timestamp);

  if (!fragmentList) {
    const fragments = sortedCandidates.length === 0
      ? ['Sin envíos para revisar.']
      : sortedCandidates.map(candidate => {
        const selected = candidate.selected ? '[seleccionado]' : '[sin seleccionar]';
        const stateLabel = candidateStateLabel(candidate);
        return `${selected} ${candidate.submittedText} — ${candidate.agentNickname}${candidateTeamLabel(candidate)} (${stateLabel})`;
      });
    panel.textContent = ['Revisión', `Estado: ${statusText}`, ...fragments].join('\n');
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
  } else if (doc?.createElement && typeof fragmentList.appendChild === 'function') {
    clearNodeContent(fragmentList);
    sortedCandidates.forEach(candidate => {
      const row = doc.createElement('div');

      const toggleButton = doc.createElement('button');
      toggleButton.type = 'button';
      toggleButton.dataset.toggleFragment = '';
      toggleButton.dataset.fragmentId = candidate.fragmentId;
      toggleButton.textContent = `${candidate.selected ? '☑' : '☐'} ${candidate.submittedText} — ${candidate.agentNickname}${candidateTeamLabel(candidate)} (${candidateStateLabel(candidate)})`;
      row.appendChild(toggleButton);

      if (!candidate.reviewed) {
        const decisionSelect = doc.createElement('select');
        decisionSelect.dataset.decisionFragment = '';
        decisionSelect.dataset.fragmentId = candidate.fragmentId;

        const approveOption = doc.createElement('option');
        approveOption.value = 'approve';
        approveOption.textContent = 'Aprobar';
        const rejectOption = doc.createElement('option');
        rejectOption.value = 'reject';
        rejectOption.textContent = 'Rechazar';
        decisionSelect.appendChild(approveOption);
        decisionSelect.appendChild(rejectOption);
        decisionSelect.value = candidate.pendingDecision === 'reject' ? 'reject' : 'approve';
        row.appendChild(decisionSelect);
      }

      fragmentList.appendChild(row);
    });
  } else {
    fragmentList.textContent = sortedCandidates.map(candidate => (
      `${candidate.selected ? '[x]' : '[ ]'} ${candidate.submittedText} — ${candidate.agentNickname}${candidateTeamLabel(candidate)} (${candidateStateLabel(candidate)})`
    )).join('\n');
  }

  if (fragmentStatus) {
    fragmentStatus.textContent = `Estado: ${statusText}`;
  }
}

function renderStatusPanel(panel, viewState) {
  if (!panel) return;
  const teamLines = Object.entries(viewState.teams).map(([teamId, team]) => (
    `${teamId}: nivel ${team.level}, progreso ${team.brute_force_progress}%, aciertos ${team.solves}`
  ));
  panel.textContent = ['Estado', ...teamLines].join('\n');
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
  const endingPanel = mount.querySelector?.('[data-ending-screen]');
  const bruteForceContainer = panels.attack?.querySelector?.('[data-brute-force-display]') ?? panels.attack;
  const attackBar = createBruteForceBar(bruteForceContainer);
  let endResetTimer = null;

  const viewState = {
    fragments: [],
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
    const selectedCandidate = findCandidate(fragmentId);
    if (!selectedCandidate || selectedCandidate.reviewed) return null;

    selectedCandidate.selected = !selectedCandidate.selected;
    mount.dataset.fragmentStatus = candidateStateLabel(selectedCandidate);
    syncPanels();
    return selectedCandidate;
  }

  function setFragmentDecision(fragmentId, decision) {
    const candidate = findCandidate(fragmentId);
    if (!candidate || candidate.reviewed) return null;
    candidate.pendingDecision = decision === 'reject' ? 'reject' : 'approve';
    mount.dataset.fragmentStatus = candidateStateLabel(candidate);
    syncPanels();
    return candidate;
  }

  function submitBatchReview() {
    const selected = viewState.fragments.filter(candidate => candidate.selected && !candidate.reviewed);
    if (!selected.length) {
      mount.dataset.fragmentStatus = 'sin selección';
      syncPanels();
      return null;
    }

    const payload = {
      items: selected.map(candidate => ({
        fragmentId: candidate.fragmentId,
        decision: candidate.pendingDecision === 'reject' ? 'reject' : 'approve',
      })),
    };
    mount.dataset.fragmentStatus = `enviando lote (${payload.items.length})`;
    syncPanels();
    client?.socket?.emit?.('captain:review_batch', payload);
    return payload;
  }

  function reviewSelectedFragment(decision) {
    const firstSelected = viewState.fragments.find(candidate => candidate.selected && !candidate.reviewed) ?? null;
    if (!firstSelected) {
      mount.dataset.fragmentStatus = 'sin selección';
      syncPanels();
      return null;
    }
    setFragmentDecision(firstSelected.fragmentId, decision);
    return submitBatchReview();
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
      const toggleButton = event.target.closest('[data-toggle-fragment]');
      if (!toggleButton) return;
      selectFragment(toggleButton.dataset.fragmentId);
    });
    panels.feed.addEventListener('change', event => {
      const select = event.target.closest('[data-decision-fragment]');
      if (!select) return;
      setFragmentDecision(select.dataset.fragmentId, select.value);
    });
  }

  const sendBatchButton = mount.querySelector('[data-send-batch]');
  sendBatchButton?.addEventListener?.('click', () => {
    submitBatchReview();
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
      viewState.fragments = [normalizeCandidate(candidate), ...viewState.fragments];
      mount.dataset.fragmentStatus = 'nuevo envío';
      syncPanels();
    });

    client.socket.on('fragment:reviewed', payload => {
      const candidate = findCandidate(payload?.fragmentId);
      if (!candidate) return;
      candidate.reviewed = true;
      candidate.selected = false;
      candidate.decision = payload?.decision;
      candidate.correct = payload?.correct;
      mount.dataset.fragmentStatus = candidateStateLabel(candidate);
      syncPanels();
    });

    client.socket.on('captain:review_batch_result', payload => {
      const results = Array.isArray(payload?.results) ? payload.results : [];
      if (!results.length) return;

      for (const result of results) {
        const candidate = findCandidate(result?.fragmentId);
        if (result?.accepted === true && candidate) {
          candidate.reviewed = true;
          candidate.selected = false;
          candidate.decision = result?.decision;
          candidate.correct = result?.correct;
        }
      }

      mount.dataset.fragmentStatus = results.at(-1)?.message ?? 'lote procesado';
      syncPanels();
    });

    client.socket.on('captain:review_result', payload => {
      const candidate = findCandidate(payload?.fragmentId);
      if (payload?.accepted === true && candidate) {
        candidate.reviewed = true;
        candidate.selected = false;
        candidate.decision = payload?.decision;
        candidate.correct = payload?.correct;
      }
      mount.dataset.fragmentStatus = payload?.message ?? 'revisión procesada';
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

      if (endResetTimer) {
        clearTimeout(endResetTimer);
      }
      endResetTimer = setTimeout(() => {
        setStoredToken(null);
        viewState.fragments = [];
        redirectTo('/');
      }, 6000);
    });

    client.socket.on('game:reset', () => {
      if (endResetTimer) {
        clearTimeout(endResetTimer);
        endResetTimer = null;
      }
      viewState.fragments = [];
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
    setFragmentDecision,
    submitBatchReview,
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
