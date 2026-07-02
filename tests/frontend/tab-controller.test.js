import assert from 'node:assert/strict';
import test from 'node:test';

import { bootCaptainController, nextTabState } from '../../public/js/captain.js';

function createMemoryStorage(initial = {}) {
  const entries = new Map(Object.entries(initial));

  return {
    getItem(key) {
      return entries.has(key) ? entries.get(key) : null;
    },
    setItem(key, value) {
      entries.set(key, String(value));
    },
    removeItem(key) {
      entries.delete(key);
    },
  };
}

function createFakeSocket() {
  const listeners = new Map();

  function getListeners(event) {
    if (!listeners.has(event)) {
      listeners.set(event, new Set());
    }

    return listeners.get(event);
  }

  const socket = {
    connected: false,
    emitted: [],
    on(event, handler) {
      getListeners(event).add(handler);
      return socket;
    },
    once(event, handler) {
      const wrapped = payload => {
        socket.off(event, wrapped);
        handler(payload);
      };

      return socket.on(event, wrapped);
    },
    off(event, handler) {
      getListeners(event).delete(handler);
      return socket;
    },
    emit(event, payload) {
      socket.emitted.push({ event, payload });
      for (const handler of [...getListeners(event)]) {
        handler(payload);
      }
      return socket;
    },
    connect() {
      socket.connected = true;
      socket.emit('connect');
      return socket;
    },
    disconnect() {
      if (!socket.connected) {
        return socket;
      }

      socket.connected = false;
      socket.emit('disconnect', 'io client disconnect');
      return socket;
    },
  };

  return socket;
}

test('nextTabState switches between captain tabs and falls back safely', () => {
  assert.deepEqual(nextTabState('feed', 'attack'), {
    feed: false,
    attack: true,
    status: false,
  });

  assert.deepEqual(nextTabState('attack', 'status'), {
    feed: false,
    attack: false,
    status: true,
  });

  assert.deepEqual(nextTabState('status', 'unknown'), {
    feed: false,
    attack: false,
    status: true,
  });

  assert.deepEqual(nextTabState('unknown', undefined), {
    feed: true,
    attack: false,
    status: false,
  });
});

test('captain controller receives review candidates and emits approve/reject decisions', () => {
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;
  const originalPlayer = globalThis.__NUEVO_TALENTUM_PLAYER__;
  const fakeSocket = createFakeSocket();
  let redirectedTo = null;

  const feedButton = {
    dataset: { tab: 'feed' },
    setAttribute(name, value) {
      this[name] = value;
    },
    addEventListener(event, handler) {
      this[`on${event}`] = handler;
    },
  };
  const attackButton = {
    dataset: { tab: 'attack' },
    setAttribute(name, value) {
      this[name] = value;
    },
    addEventListener(event, handler) {
      this[`on${event}`] = handler;
    },
  };
  const statusButton = {
    dataset: { tab: 'status' },
    setAttribute(name, value) {
      this[name] = value;
    },
    addEventListener(event, handler) {
      this[`on${event}`] = handler;
    },
  };
  const feedPanel = { dataset: { tab: 'feed' }, hidden: false };
  const attackPanel = { dataset: { tab: 'attack' }, hidden: false };
  const statusPanel = { dataset: { tab: 'status' }, hidden: false };
  const mount = {
    dataset: { activeTab: 'attack' },
    querySelectorAll(selector) {
      if (selector === '[data-tab]') {
        return [feedButton, attackButton, statusButton];
      }

      if (selector === '[data-tab-panel]') {
        return [feedPanel, attackPanel, statusPanel];
      }

      return [];
    },
    querySelector() {
      return null;
    },
  };
  const document = {
    querySelector(selector) {
      return selector === '[data-captain-app]' ? mount : null;
    },
  };

  try {
    globalThis.localStorage = createMemoryStorage({
      'nuevo-talentum:socket-token': 'stored-token',
    });
    globalThis.window = {
      io: () => fakeSocket,
      location: {
        origin: 'http://127.0.0.1:3000',
        replace(path) {
          redirectedTo = path;
        },
      },
    };
    globalThis.__NUEVO_TALENTUM_PLAYER__ = null;

    const result = bootCaptainController(document);

    assert.ok(result);
    assert.equal(mount.dataset.controllerReady, 'true');
    assert.equal(feedButton['aria-pressed'], 'false');
    assert.equal(attackButton['aria-pressed'], 'true');
    assert.equal(statusButton['aria-pressed'], 'false');
    assert.equal(feedPanel.hidden, true);
    assert.equal(attackPanel.hidden, false);
    assert.equal(statusPanel.hidden, true);

    assert.deepEqual(
      fakeSocket.emitted.find(entry => entry.event === 'player:reconnect'),
      {
        event: 'player:reconnect',
        payload: { token: 'stored-token' },
      },
    );

    fakeSocket.emit('game:state_sync', {
      state: {
        status: 'active',
        teams: {
          Alpha: { level: 1, brute_force_progress: 0, solves: 0 },
          Omega: { level: 1, brute_force_progress: 0, solves: 0 },
        },
      },
      player: {
        id: 'player-1',
        role: 'captain',
        token: 'fresh-token',
        team: 'Alpha',
      },
    });

    assert.equal(redirectedTo, null);
    assert.equal(globalThis.__NUEVO_TALENTUM_PLAYER__.role, 'captain');
    assert.equal(globalThis.localStorage.getItem('nuevo-talentum:socket-token'), 'fresh-token');
    assert.equal(mount.dataset.playerRole, 'captain');

    fakeSocket.emit('fragment:candidate', {
      fragmentId: 'fragment-1',
      submittedText: 'clave',
      teamId: 'Alpha',
      agentNickname: 'Nova',
      correct: false,
      timestamp: Date.now(),
    });
    assert.match(feedPanel.textContent, /clave/i);
    assert.match(feedPanel.textContent, /Alpha/i);
    assert.match(feedPanel.textContent, /incorrecto/i);

    fakeSocket.emit('team:progress_update', {
      teamId: 'Alpha',
      progress: 50,
      level: 1,
    });
    assert.match(attackPanel.textContent, /50%/);
    assert.match(statusPanel.textContent, /nivel/i);

    result.selectFragment('fragment-1');
    result.reviewSelectedFragment('reject');
    assert.deepEqual(fakeSocket.emitted.at(-1), {
      event: 'captain:review_fragment',
      payload: { fragmentId: 'fragment-1', decision: 'reject' },
    });

    fakeSocket.emit('captain:review_result', {
      accepted: true,
      fragmentId: 'fragment-1',
      decision: 'reject',
      message: 'Revisión rechazada.',
    });
    assert.match(mount.dataset.fragmentStatus, /rechazada|review/i);

    fakeSocket.emit('fragment:candidate', {
      fragmentId: 'fragment-2',
      submittedText: 'llave',
      agentNickname: 'Luna',
      correct: true,
      timestamp: Date.now(),
    });
    result.selectFragment('fragment-2');
    result.submitSelectedFragment();
    assert.deepEqual(fakeSocket.emitted.at(-1), {
      event: 'captain:review_fragment',
      payload: { fragmentId: 'fragment-2', decision: 'approve' },
    });

    feedButton.onclick();
    assert.equal(feedButton['aria-pressed'], 'true');
    assert.equal(attackPanel.hidden, true);
    assert.equal(feedPanel.hidden, false);

    fakeSocket.emit('game:ended', { winnerTeam: 'Omega' });
    assert.equal(mount.dataset.endResult, 'lose');

    fakeSocket.disconnect();
    fakeSocket.connect();

    const reconnectEvents = fakeSocket.emitted.filter(entry => entry.event === 'player:reconnect');
    assert.equal(reconnectEvents.length >= 2, true);
    assert.deepEqual(reconnectEvents.at(-1), {
      event: 'player:reconnect',
      payload: { token: 'fresh-token' },
    });
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
    globalThis.__NUEVO_TALENTUM_PLAYER__ = originalPlayer;
  }
});
