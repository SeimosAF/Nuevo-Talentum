import { createSocketClient, getStoredToken } from './socket-client.js';

const TAB_NAMES = ['players', 'controls', 'log'];
const STATUS_LABELS = {
  pending: 'pendiente',
  authenticated: 'autenticado',
  unauthorized: 'no autorizado',
};
const GAME_STATUS_LABELS = {
  pending: 'pendiente',
  lobby: 'sala de espera',
  active: 'activa',
  paused: 'pausada',
  ended: 'finalizada',
};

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

function applyAuthGate(root, authorized) {
  const gate = root?.querySelector?.('[data-admin-gate]');
  const content = root?.querySelector?.('[data-admin-content]');

  if (gate) {
    gate.hidden = Boolean(authorized);
  }
  if (content) {
    content.hidden = !authorized;
  }
}

function applyAdminStatus(root, status) {
  const statusText = typeof status === 'string' && status.trim() ? status.trim() : 'pending';
  const statusElement = root?.querySelector?.('[data-admin-status]');
  const display = STATUS_LABELS[statusText] ?? statusText;

  root.dataset.adminStatus = statusText;

  if (statusElement) {
    statusElement.textContent = display;
  }
}

function formatTeamLabel(team) {
  return team && String(team).trim() ? String(team) : 'Pendiente';
}

function redirectTo(path) {
  const location = globalThis.window?.location ?? globalThis.location ?? null;
  if (typeof location?.replace === 'function') {
    location.replace(path);
    return true;
  }

  return false;
}

function resolvePanels(mount) {
  const panels = mount?.querySelectorAll?.('[data-tab-panel]') ?? [];
  return {
    players: panels[0] ?? mount.querySelector?.('#admin-players') ?? mount,
    controls: panels[1] ?? mount.querySelector?.('#admin-controls') ?? mount,
    log: panels[2] ?? mount.querySelector?.('#admin-log') ?? mount,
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

function renderPlayersPanel(panel, snapshot) {
  if (!panel) return;

  const playersList = panel.querySelector?.('[data-players-list]');
  const doc = panel.ownerDocument ?? globalThis.document ?? null;
  if (!playersList) {
    // Fallback for tests - use textContent rendering
    const players = snapshot.players?.length
      ? snapshot.players.map(player => (
        `${formatTeamLabel(player.team)} | ${player.nickname} | ${player.role} | ${player.connected ? 'en línea' : 'desconectado'}`
      ))
      : ['No hay jugadores conectados.'];

    panel.textContent = [
      'Jugadores',
      ...players,
    ].join('\n');
    return;
  }

  if (!snapshot.players?.length) {
    if (doc?.createElement && typeof playersList.appendChild === 'function') {
      clearNodeContent(playersList);
      const emptyState = doc.createElement('p');
      emptyState.textContent = 'No hay jugadores conectados.';
      playersList.appendChild(emptyState);
    } else {
      playersList.textContent = 'No hay jugadores conectados.';
    }
    return;
  }

  if (doc?.createElement && typeof playersList.appendChild === 'function') {
    clearNodeContent(playersList);
    snapshot.players.forEach(player => {
      const row = doc.createElement('div');
      const status = `${formatTeamLabel(player.team)} | ${player.nickname} | ${player.role} | ${player.connected ? 'en línea' : 'desconectado'}`;
      row.textContent = status;
      if (player.role !== 'captain' && player.team) {
        const assignButton = doc.createElement('button');
        assignButton.type = 'button';
        assignButton.dataset.assignCaptain = '';
        assignButton.dataset.playerId = player.id;
        assignButton.dataset.teamId = player.team;
        assignButton.textContent = 'Nombrar capitán';
        row.appendChild(assignButton);
      }
      playersList.appendChild(row);
    });
    return;
  }

  playersList.textContent = snapshot.players.map(player => (
    `${formatTeamLabel(player.team)} | ${player.nickname} | ${player.role} | ${player.connected ? 'en línea' : 'desconectado'}`
  )).join('\n');
}

function renderControlsPanel(panel, snapshot) {
  if (!panel) return;

  const thresholds = snapshot.state?.thresholds ?? {};
  const rawStatus = snapshot.state?.status ?? 'pending';
  const gameStatus = GAME_STATUS_LABELS[rawStatus] ?? rawStatus;
  const winnerTeam = snapshot.state?.winnerTeam ?? null;
  const winnerSummary = rawStatus === 'ended'
    ? `Ganador: ${winnerTeam ?? 'pendiente'}`
    : null;

  if (typeof panel.querySelector !== 'function') {
    const lines = [
      'Controles',
      `Estado: ${gameStatus}`,
    ];
    if (winnerSummary) {
      lines.push(winnerSummary);
    }
    lines.push(
      `Nivel 1: ${thresholds[1] ?? '-'}`,
      `Nivel 2: ${thresholds[2] ?? '-'}`,
      `Nivel 3: ${thresholds[3] ?? '-'}`,
    );

    panel.textContent = lines.join('\n');
    return;
  }

  const statusEl = panel.querySelector('[data-admin-game-status]');
  if (statusEl) {
    statusEl.textContent = `Estado: ${gameStatus}`;
  }

  const winnerEl = panel.querySelector('[data-admin-winner-summary]');
  if (winnerEl) {
    winnerEl.hidden = !winnerSummary;
    winnerEl.textContent = winnerSummary ?? 'Ganador: pendiente';
  }

  [1, 2, 3].forEach(level => {
    const input = panel.querySelector(`[data-threshold-level="${level}"]`);
    if (input && thresholds[level] != null) {
      input.value = thresholds[level];
    }
  });
}

function renderLogPanel(panel, snapshot) {
  if (!panel) return;

  const logLines = snapshot.log?.length
    ? snapshot.log.map(entry => `${entry.timestamp} ${entry.level} ${entry.event}`)
    : ['Aún no hay eventos registrados.'];

  if (typeof panel.querySelector !== 'function') {
    panel.textContent = [
      'Registro',
      `URL de acceso: ${snapshot.runtime?.joinUrl ?? 'pendiente'}`,
      ...logLines,
    ].join('\n');
    return;
  }

  const joinUrlEl = panel.querySelector('[data-join-url]');
  if (joinUrlEl) {
    joinUrlEl.textContent = `URL de acceso: ${snapshot.runtime?.joinUrl ?? 'pendiente'}`;
  }

  const logList = panel.querySelector('[data-log-list]');
  if (logList) {
    logList.textContent = logLines.join('\n');
  }
}

export function bootAdminController(root = globalThis.document) {
  if (!root?.querySelector) return null;

  const mount = root.querySelector('[data-admin-app]');
  if (!mount) return null;

  const playerToken = getStoredToken();

  mount.dataset.controllerReady = 'true';
  mount.dataset.adminAuthorized = 'false';
  applyAdminStatus(mount, 'pending');
  applyAuthGate(mount, false);

  const player = globalThis.__NUEVO_TALENTUM_PLAYER__ ?? null;
  if (player) {
    mount.dataset.playerRole = player.role ?? '';
  } else {
    mount.dataset.playerRole = '';
  }

  const state = nextTabState('players', mount.dataset?.activeTab);
  const panels = resolvePanels(mount);
  const snapshot = {
    players: [],
    log: [],
    runtime: null,
    state: {
      status: 'pending',
      thresholds: {},
    },
  };

  function syncPanels() {
    renderPlayersPanel(panels.players, snapshot);
    renderControlsPanel(panels.controls, snapshot);
    renderLogPanel(panels.log, snapshot);
  }

  applyAdminTabState(mount, state);
  syncPanels();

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
      const key = storage?.getItem(ADMIN_KEY_STORAGE);
      return key && key.trim() ? key : null;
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
        if (client?.socket?.emit) {
          client.socket.emit('admin:authenticate', { key: normalized });
        }
      } catch {}
    });

    const adminSubmit = mount.querySelector?.('[data-admin-key-submit]');
    if (adminSubmit) {
      adminSubmit.addEventListener?.('click', () => {
        try {
          const normalized = (adminKeyInput?.value || '').trim();
          if (client?.socket?.emit) {
            client.socket.emit('admin:authenticate', { key: normalized });
          }
          const storage = globalThis.localStorage ?? null;
          if (storage) {
            if (normalized) storage.setItem(ADMIN_KEY_STORAGE, normalized);
            else storage.removeItem(ADMIN_KEY_STORAGE);
          }
        } catch {}
      });
    }
  }

  const client = createSocketClient({
    role: 'admin',
    onConnect: api => {
      // Only auto-auth with a real admin key — never fall back to player token
      const attemptKey = (adminKeyInput?.value || '').trim() || getAdminKey();
      if (attemptKey && api?.socket?.emit) {
        api.socket.emit('admin:authenticate', { key: attemptKey });
      }
    },
    onDisconnect: () => {
      mount.dataset.adminAuthorized = 'false';
      applyAdminStatus(mount, 'pending');
      applyAuthGate(mount, false);
    },
    onConnectError: () => {
      mount.dataset.adminAuthorized = 'false';
      applyAdminStatus(mount, 'pending');
      applyAuthGate(mount, false);
    },
    onStateSync: payload => {
      const gameStatus = payload?.state?.status;
      if (typeof gameStatus === 'string' && gameStatus.trim()) {
        snapshot.state = {
          ...snapshot.state,
          status: gameStatus,
        };
        syncPanels();
      }
    },
  });

  if (client?.socket) {
    client.socket.on('admin:authenticated', payload => {
      mount.dataset.adminAuthorized = 'true';
      applyAdminStatus(mount, 'authenticated');
      applyAuthGate(mount, true);
      const admin = payload?.admin ?? null;
      if (admin) {
        globalThis.__NUEVO_TALENTUM_PLAYER__ = admin;
        mount.dataset.playerRole = admin.role ?? '';
      }
    });

    client.socket.on('admin:error', payload => {
      // Don't clear auth status if already authenticated (e.g. an action failed)
      if (mount.dataset.adminAuthorized !== 'true') {
        applyAdminStatus(mount, 'unauthorized');
        applyAuthGate(mount, false);
      }
      mount.dataset.adminLastError = payload?.message ?? 'error';
    });

    client.socket.on('admin:state_update', payload => {
      snapshot.players = payload?.players ?? [];
      snapshot.log = payload?.log ?? [];
      snapshot.runtime = payload?.runtime ?? snapshot.runtime;
      snapshot.state = payload?.state ?? snapshot.state;
      // Game status goes into the controls panel — don't overwrite the auth status in the header
      syncPanels();
    });
  }

  // Wire game control buttons
  mount.querySelectorAll('[data-admin-action]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (mount.dataset.adminAuthorized !== 'true') {
        applyAdminStatus(mount, 'unauthorized');
        applyAuthGate(mount, false);
        return;
      }
      const action = btn.dataset.adminAction;
      if (!client?.socket?.emit) return;
      if (action === 'start') client.socket.emit('admin:start', {});
      else if (action === 'pause') client.socket.emit('admin:pause', {});
      else if (action === 'resume') client.socket.emit('admin:resume', {});
      else if (action === 'reset') client.socket.emit('admin:reset', {});
      else if (action === 'random_captain') {
        const teamId = btn.dataset.team;
        client.socket.emit('admin:random_captain', { teamId });
      }
    });
  });

  // Wire threshold inputs
  mount.querySelectorAll('[data-threshold-level]').forEach(input => {
    input.addEventListener('change', () => {
      if (mount.dataset.adminAuthorized !== 'true') {
        applyAdminStatus(mount, 'unauthorized');
        applyAuthGate(mount, false);
        return;
      }
      const level = Number(input.dataset.thresholdLevel);
      const value = Number(input.value);
      if (value > 0 && client?.socket?.emit) {
        client.socket.emit('admin:set_solve_threshold', { level, value });
      }
    });
  });

  // Wire assign-captain button clicks via event delegation
  const playersList = mount.querySelector('[data-players-list]');
  playersList?.addEventListener('click', e => {
    if (mount.dataset.adminAuthorized !== 'true') {
      applyAdminStatus(mount, 'unauthorized');
      applyAuthGate(mount, false);
      return;
    }
    const btn = e.target.closest('[data-assign-captain]');
    if (!btn || !client?.socket?.emit) return;
    client.socket.emit('admin:assign_captain', {
      playerId: btn.dataset.playerId,
      teamId: btn.dataset.teamId,
    });
  });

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
