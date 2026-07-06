import assert from 'node:assert/strict';
import test from 'node:test';

import { bootAdminController } from '../../public/js/admin.js';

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

function createDomNode(tagName = 'div') {
  const queries = new Map();

  return {
    tagName: String(tagName).toUpperCase(),
    dataset: {},
    textContent: '',
    hidden: false,
    children: [],
    attributes: {},
    value: '',
    setQuery(selector, value) {
      queries.set(selector, value);
    },
    querySelector(selector) {
      return queries.get(selector) ?? null;
    },
    querySelectorAll() {
      return [];
    },
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
    addEventListener(event, handler) {
      this[`on${event}`] = handler;
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    replaceChildren(...children) {
      this.children = [...children];
      this.textContent = '';
    },
  };
}

test('bootAdminController authenticates with a key and updates the status hook', () => {
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;
  const originalPlayer = globalThis.__NUEVO_TALENTUM_PLAYER__;
  const fakeSocket = createFakeSocket();
  let redirectedTo = null;

  const statusElement = { textContent: '' };
  const mount = {
    dataset: { activeTab: 'players' },
    querySelectorAll(selector) {
      if (selector === '[data-tab]') {
        return [];
      }

      if (selector === '[data-tab-panel]') {
        return [];
      }

      return [];
    },
    querySelector(selector) {
      return selector === '[data-admin-status]' ? statusElement : null;
    },
  };

  const document = {
    querySelector(selector) {
      return selector === '[data-admin-app]' ? mount : null;
    },
  };

  try {
    globalThis.localStorage = createMemoryStorage({
      'nuevo-talentum:admin-key': 'admin-key',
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

    const result = bootAdminController(document);

    assert.ok(result);
    assert.equal(mount.dataset.controllerReady, 'true');
    assert.equal(mount.dataset.adminAuthorized, 'false');
    assert.equal(mount.dataset.adminStatus, 'pending');
    assert.equal(statusElement.textContent, 'pendiente');

    assert.deepEqual(
      fakeSocket.emitted.find(entry => entry.event === 'admin:authenticate'),
      {
        event: 'admin:authenticate',
        payload: { key: 'admin-key' },
      },
    );

    fakeSocket.emit('admin:authenticated', { authorized: true });
    assert.equal(mount.dataset.adminAuthorized, 'true');
    assert.equal(statusElement.textContent, 'autenticado');

    fakeSocket.emit('game:state_sync', {
      state: { status: 'active' },
      player: { token: 'admin-key' },
    });

    // Auth status in header should NOT be overwritten by game state
    assert.equal(statusElement.textContent, 'autenticado');
    assert.equal(mount.dataset.adminStatus, 'authenticated');
    assert.equal(redirectedTo, null);
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
    globalThis.__NUEVO_TALENTUM_PLAYER__ = originalPlayer;
  }
});

test('admin players rendering avoids innerHTML for untrusted player content', () => {
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;
  const fakeSocket = createFakeSocket();
  let innerHtmlWrites = 0;

  const statusElement = { textContent: '' };
  const playersList = createDomNode('div');
  Object.defineProperty(playersList, 'innerHTML', {
    get() {
      return '';
    },
    set() {
      innerHtmlWrites += 1;
    },
  });
  const playersPanel = createDomNode('section');
  const controlsPanel = createDomNode('section');
  const logPanel = createDomNode('section');
  playersPanel.setQuery('[data-players-list]', playersList);

  const mount = {
    dataset: { activeTab: 'players' },
    querySelectorAll(selector) {
      if (selector === '[data-tab-panel]') {
        return [playersPanel, controlsPanel, logPanel];
      }
      return [];
    },
    querySelector(selector) {
      if (selector === '[data-admin-status]') return statusElement;
      if (selector === '#admin-players') return playersPanel;
      if (selector === '#admin-controls') return controlsPanel;
      if (selector === '#admin-log') return logPanel;
      return null;
    },
  };

  const document = {
    createElement(tagName) {
      return createDomNode(tagName);
    },
    querySelector(selector) {
      return selector === '[data-admin-app]' ? mount : null;
    },
  };
  playersPanel.ownerDocument = document;

  try {
    globalThis.localStorage = createMemoryStorage({
      'nuevo-talentum:admin-key': 'stored-admin',
    });
    globalThis.window = {
      io: () => fakeSocket,
      location: { origin: 'http://127.0.0.1:3000' },
    };

    bootAdminController(document);
    fakeSocket.emit('admin:state_update', {
      runtime: null,
      players: [
        {
          id: 'player-1',
          nickname: '<img src=x onerror=alert(1)>',
          team: 'Alpha',
          role: 'field_agent',
          connected: true,
        },
      ],
      state: {
        status: 'lobby',
        thresholds: { 1: 1, 2: 2, 3: 3 },
        teams: {},
      },
      log: [],
    });

    assert.equal(innerHtmlWrites, 0);
    assert.equal(playersList.children.length, 1);
    assert.match(playersList.children[0].textContent, /<img src=x onerror=alert\(1\)>/i);
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
  }
});

// New tests for submit-path behavior

test('clicking submit emits admin:authenticate with trimmed key and stores it', () => {
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;

  const fakeSocket = createFakeSocket();
  const statusElement = { textContent: '' };

  const adminKeyInput = {
    value: '  my-secret-key  ',
    addEventListener(event, handler) {
      this[`on${event}`] = handler;
    },
  };

  const adminSubmit = {
    addEventListener(event, handler) {
      this[`on${event}`] = handler;
    },
  };

  const mount = {
    dataset: { activeTab: 'players' },
    querySelectorAll() { return []; },
    querySelector(selector) {
      if (selector === '[data-admin-key-input]') return adminKeyInput;
      if (selector === '[data-admin-key-submit]') return adminSubmit;
      if (selector === '[data-admin-status]') return statusElement;
      return null;
    },
  };

  const document = { querySelector(selector) { return selector === '[data-admin-app]' ? mount : null; } };

  try {
    globalThis.localStorage = createMemoryStorage({ 'nuevo-talentum:socket-token': 'player-token' });
    globalThis.window = { io: () => fakeSocket, location: { origin: 'http://127.0.0.1:3000' } };

    bootAdminController(document);

    // simulate click
    if (typeof adminSubmit.onclick === 'function') adminSubmit.onclick();

    const authEvent = fakeSocket.emitted.find(e => e.event === 'admin:authenticate');
    assert.ok(authEvent, 'expected admin:authenticate to be emitted');
    assert.equal(authEvent.payload.key, 'my-secret-key');

    // stored in admin-key storage
    assert.equal(globalThis.localStorage.getItem('nuevo-talentum:admin-key'), 'my-secret-key');
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
  }
});

test('clicking submit with empty/whitespace clears the admin-key storage', () => {
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;

  const fakeSocket = createFakeSocket();
  const adminKeyInput = { value: '   ', addEventListener() {} };
  const adminSubmit = { addEventListener(event, handler) { this[`on${event}`] = handler; } };

  const mount = {
    dataset: { activeTab: 'players' },
    querySelectorAll() { return []; },
    querySelector(selector) {
      if (selector === '[data-admin-key-input]') return adminKeyInput;
      if (selector === '[data-admin-key-submit]') return adminSubmit;
      return null;
    },
  };

  const document = { querySelector(selector) { return selector === '[data-admin-app]' ? mount : null; } };

  try {
    globalThis.localStorage = createMemoryStorage({ 'nuevo-talentum:socket-token': 'player-token', 'nuevo-talentum:admin-key': 'keep-me' });
    globalThis.window = { io: () => fakeSocket, location: { origin: 'http://127.0.0.1:3000' } };

    bootAdminController(document);

    // simulate click to trigger storage removal
    if (typeof adminSubmit.onclick === 'function') adminSubmit.onclick();

    assert.equal(globalThis.localStorage.getItem('nuevo-talentum:admin-key'), null);
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
  }
});

test('connect-time auth prefers trimmed input over stored admin key and player token', () => {
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;

  const fakeSocket = createFakeSocket();
  const adminKeyInput = { value: '  connect-key  ', addEventListener() {} };

  const mount = {
    dataset: { activeTab: 'players' },
    querySelectorAll() { return []; },
    querySelector(selector) {
      if (selector === '[data-admin-key-input]') return adminKeyInput;
      return null;
    },
  };

  const document = { querySelector(selector) { return selector === '[data-admin-app]' ? mount : null; } };

  try {
    globalThis.localStorage = createMemoryStorage({ 'nuevo-talentum:socket-token': 'player-token', 'nuevo-talentum:admin-key': 'stored-admin' });
    globalThis.window = { io: () => fakeSocket, location: { origin: 'http://127.0.0.1:3000' } };

    bootAdminController(document);

    const authEvent = fakeSocket.emitted.find(e => e.event === 'admin:authenticate');
    assert.ok(authEvent, 'expected admin:authenticate on connect');
    assert.equal(authEvent.payload.key, 'connect-key');
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
  }
});

test('admin state updates render players, controls, and log summaries', () => {
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;

  const fakeSocket = createFakeSocket();
  const statusElement = { textContent: '' };
  const playersPanel = { dataset: { tab: 'players' }, hidden: false, textContent: '', innerHTML: '' };
  const controlsPanel = { dataset: { tab: 'controls' }, hidden: true, textContent: '', innerHTML: '' };
  const logPanel = { dataset: { tab: 'log' }, hidden: true, textContent: '', innerHTML: '' };
  const mount = {
    dataset: { activeTab: 'players' },
    querySelectorAll(selector) {
      if (selector === '[data-tab]') {
        return [];
      }

      if (selector === '[data-tab-panel]') {
        return [playersPanel, controlsPanel, logPanel];
      }

      return [];
    },
    querySelector(selector) {
      if (selector === '[data-admin-status]') return statusElement;
      if (selector === '#admin-players') return playersPanel;
      if (selector === '#admin-controls') return controlsPanel;
      if (selector === '#admin-log') return logPanel;
      return null;
    },
  };
  const document = {
    querySelector(selector) {
      return selector === '[data-admin-app]' ? mount : null;
    },
  };

  try {
    globalThis.localStorage = createMemoryStorage({
      'nuevo-talentum:socket-token': 'player-token',
      'nuevo-talentum:admin-key': 'stored-admin',
    });
    globalThis.window = {
      io: () => fakeSocket,
      location: { origin: 'http://127.0.0.1:3000' },
    };

    bootAdminController(document);
    fakeSocket.emit('admin:authenticated', { authorized: true });
    fakeSocket.emit('admin:state_update', {
      runtime: {
        lanIp: '192.168.0.12',
        joinUrl: 'http://192.168.0.12:3000',
      },
      players: [
        { id: 'player-1', nickname: 'Alpha One', team: 'Alpha', role: 'captain', connected: true },
        { id: 'player-2', nickname: 'Omega Two', team: 'Omega', role: 'field_agent', connected: false },
      ],
      state: {
        status: 'lobby',
        thresholds: { 1: 1, 2: 2, 3: 3 },
        teams: {
          Alpha: { level: 1, brute_force_progress: 10, solves: 1 },
          Omega: { level: 2, brute_force_progress: 75, solves: 4 },
        },
      },
      log: [
        {
          timestamp: '2026-07-01T13:00:00.000Z',
          level: 'info',
          event: 'player.registered',
          data: { nickname: 'Alpha One' },
        },
      ],
    });

    assert.match(playersPanel.textContent, /Alpha One/);
    assert.match(playersPanel.textContent, /captain/i);
    assert.match(controlsPanel.textContent, /Nivel 1: 1/);
    assert.match(controlsPanel.textContent, /Estado: sala de espera/i);
    assert.doesNotMatch(controlsPanel.textContent, /\b(lobby|active|paused|ended)\b/i);
    assert.match(logPanel.textContent, /http:\/\/192\.168\.0\.12:3000/);
    assert.match(logPanel.textContent, /player\.registered/);
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
  }
});

test('admin state updates render winner summary when game is ended', () => {
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;

  const fakeSocket = createFakeSocket();
  const controlsPanel = { dataset: { tab: 'controls' }, hidden: false, textContent: '', innerHTML: '' };
  const mount = {
    dataset: { activeTab: 'controls' },
    querySelectorAll(selector) {
      if (selector === '[data-tab]') return [];
      if (selector === '[data-tab-panel]') return [controlsPanel];
      return [];
    },
    querySelector(selector) {
      if (selector === '#admin-controls') return controlsPanel;
      return null;
    },
  };
  const document = {
    querySelector(selector) {
      return selector === '[data-admin-app]' ? mount : null;
    },
  };

  try {
    globalThis.localStorage = createMemoryStorage({
      'nuevo-talentum:admin-key': 'stored-admin',
    });
    globalThis.window = {
      io: () => fakeSocket,
      location: { origin: 'http://127.0.0.1:3000' },
    };

    bootAdminController(document);
    fakeSocket.emit('admin:authenticated', { authorized: true });
    fakeSocket.emit('admin:state_update', {
      runtime: null,
      players: [],
      state: {
        status: 'ended',
        winnerTeam: 'Omega',
        thresholds: { 1: 1, 2: 2, 3: 3 },
        teams: {},
      },
      log: [],
    });

    assert.match(controlsPanel.textContent, /Estado: finalizada/i);
    assert.doesNotMatch(controlsPanel.textContent, /\bended\b/i);
    assert.match(controlsPanel.textContent, /Ganador: Omega/);
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
  }
});

test('admin gate keeps controls hidden and inert until authentication', () => {
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;

  const fakeSocket = createFakeSocket();
  const statusElement = { textContent: '' };
  const gate = { hidden: false };
  const content = { hidden: false };
  const startButton = {
    dataset: { adminAction: 'start' },
    addEventListener(event, handler) {
      this[`on${event}`] = handler;
    },
  };

  const mount = {
    dataset: { activeTab: 'players' },
    querySelectorAll(selector) {
      if (selector === '[data-tab]' || selector === '[data-tab-panel]' || selector === '[data-threshold-level]') {
        return [];
      }
      if (selector === '[data-admin-action]') {
        return [startButton];
      }
      return [];
    },
    querySelector(selector) {
      if (selector === '[data-admin-status]') return statusElement;
      if (selector === '[data-admin-gate]') return gate;
      if (selector === '[data-admin-content]') return content;
      return null;
    },
  };
  const document = {
    querySelector(selector) {
      return selector === '[data-admin-app]' ? mount : null;
    },
  };

  try {
    globalThis.localStorage = createMemoryStorage({});
    globalThis.window = {
      io: () => fakeSocket,
      location: { origin: 'http://127.0.0.1:3000' },
    };

    bootAdminController(document);
    assert.equal(gate.hidden, false);
    assert.equal(content.hidden, true);

    if (typeof startButton.onclick === 'function') startButton.onclick();
    assert.equal(fakeSocket.emitted.some(entry => entry.event === 'admin:start'), false);
    assert.equal(statusElement.textContent, 'no autorizado');

    fakeSocket.emit('admin:authenticated', { authorized: true });
    assert.equal(gate.hidden, true);
    assert.equal(content.hidden, false);

    if (typeof startButton.onclick === 'function') startButton.onclick();
    assert.equal(fakeSocket.emitted.some(entry => entry.event === 'admin:start'), true);
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
  }
});
