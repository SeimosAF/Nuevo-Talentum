import assert from 'node:assert/strict';
import test from 'node:test';

import { bootFieldAgentController } from '../../public/js/field-agent.js';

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

function createPanel() {
  return {
    dataset: {},
    textContent: '',
    innerHTML: '',
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };
}

test('field agent controller keeps packet when submit is rejected and only clears after accepted result', () => {
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;
  const originalPlayer = globalThis.__NUEVO_TALENTUM_PLAYER__;
  const fakeSocket = createFakeSocket();

  const missionPanel = createPanel();
  const packetPanel = createPanel();
  const cipherPanel = createPanel();
  const mount = {
    dataset: {},
    querySelectorAll(selector) {
      if (selector === 'section' || selector === '.panel' || selector === '.card.panel') {
        return [missionPanel, packetPanel, cipherPanel];
      }

      return [];
    },
    querySelector() {
      return null;
    },
  };
  const document = {
    querySelector(selector) {
      return selector === '[data-field-agent-app]' ? mount : null;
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
        replace() {},
      },
    };
    globalThis.__NUEVO_TALENTUM_PLAYER__ = null;

    const result = bootFieldAgentController(document);
    assert.ok(result);
    assert.equal(mount.dataset.controllerReady, 'true');

    fakeSocket.emit('game:state_sync', {
      state: {
        status: 'active',
        teams: {
          Alpha: { level: 1, brute_force_progress: 0, solves: 0 },
          Omega: { level: 1, brute_force_progress: 0, solves: 0 },
        },
      },
      player: {
        id: 'agent-1',
        role: 'field_agent',
        team: 'Alpha',
        token: 'fresh-token',
      },
    });

    fakeSocket.emit('packet:assigned', {
      id: 'packet-1',
      team: 'Alpha',
      playerId: 'agent-1',
      cipher_type: 'caesar',
      cipher_key: '12',
      ciphertext: 'WJXY',
      plaintext: 'root',
    });

    assert.equal(mount.dataset.currentCipher, 'caesar');
    assert.match(missionPanel.textContent, /onda simulada/i);
    assert.match(packetPanel.textContent, /BLOQUEADA HASTA SINTONÍA/i);
    assert.match(cipherPanel.textContent, /Vista previa bloqueada/i);

    result.setCaesarShift(7);
    assert.match(cipherPanel.textContent, /Dial de desplazamiento: \+7/i);

    result.tuneSpectrum(result.components.spectrum.getState().target);
    assert.match(packetPanel.textContent, /WJXY/);
    assert.match(cipherPanel.textContent, /Vista previa descifrada/i);

    result.setAnswer('root');
    result.submitAnswer();

    assert.deepEqual(fakeSocket.emitted.at(-1), {
      event: 'packet:submit',
      payload: {
        packetId: 'packet-1',
        answer: 'root',
      },
    });
    assert.equal(result.state.currentPacket?.id, 'packet-1');
    assert.equal(mount.dataset.currentPacketId, 'packet-1');

    fakeSocket.emit('packet:result', {
      accepted: false,
      correct: false,
      packetId: 'packet-1',
      message: 'La partida no está activa.',
    });
    assert.equal(result.state.currentPacket?.id, 'packet-1');
    assert.equal(mount.dataset.currentPacketId, 'packet-1');

    fakeSocket.emit('packet:result', {
      accepted: true,
      correct: false,
      packetId: 'packet-1',
      message: 'Envío recibido. El capitán lo revisará.',
    });
    assert.match(cipherPanel.textContent, /capitán/i);
    assert.equal(result.state.currentPacket, null);
    assert.equal(mount.dataset.currentPacketId, '');
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
    globalThis.__NUEVO_TALENTUM_PLAYER__ = originalPlayer;
  }
});

test('field agent controller shows winner/loser ending result', () => {
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;
  const originalPlayer = globalThis.__NUEVO_TALENTUM_PLAYER__;
  const fakeSocket = createFakeSocket();

  const missionPanel = createPanel();
  const packetPanel = createPanel();
  const cipherPanel = createPanel();
  const endingPanel = {
    dataset: {},
    textContent: '',
    hidden: true,
  };
  const mount = {
    dataset: {},
    querySelectorAll(selector) {
      if (selector === 'section' || selector === '.panel' || selector === '.card.panel') {
        return [missionPanel, packetPanel, cipherPanel];
      }
      return [];
    },
    querySelector(selector) {
      if (selector === '[data-ending-screen]') {
        return endingPanel;
      }
      return null;
    },
  };
  const document = {
    querySelector(selector) {
      return selector === '[data-field-agent-app]' ? mount : null;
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
        replace() {},
      },
    };
    globalThis.__NUEVO_TALENTUM_PLAYER__ = null;

    bootFieldAgentController(document);

    fakeSocket.emit('game:state_sync', {
      state: {
        status: 'active',
        teams: {
          Alpha: { level: 3, brute_force_progress: 100, solves: 3 },
          Omega: { level: 2, brute_force_progress: 50, solves: 2 },
        },
      },
      player: {
        id: 'agent-1',
        role: 'field_agent',
        team: 'Alpha',
        token: 'fresh-token',
      },
    });

    fakeSocket.emit('game:ended', { winnerTeam: 'Alpha' });
    assert.equal(endingPanel.hidden, false);
    assert.equal(endingPanel.dataset.result, 'win');
    assert.match(endingPanel.textContent, /Victoria/i);
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
    globalThis.__NUEVO_TALENTUM_PLAYER__ = originalPlayer;
  }
});

test('field agent hides caesar controls for atbash packets', () => {
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;
  const originalPlayer = globalThis.__NUEVO_TALENTUM_PLAYER__;
  const fakeSocket = createFakeSocket();

  const missionPanel = createPanel();
  const packetPanel = createPanel();
  const cipherPanel = createPanel();
  const caesarControls = { hidden: false };
  const mount = {
    dataset: {},
    querySelectorAll(selector) {
      if (selector === 'section' || selector === '.panel' || selector === '.card.panel') {
        return [missionPanel, packetPanel, cipherPanel];
      }
      return [];
    },
    querySelector(selector) {
      if (selector === '[data-caesar-controls]') {
        return caesarControls;
      }
      return null;
    },
  };
  const document = {
    querySelector(selector) {
      return selector === '[data-field-agent-app]' ? mount : null;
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
        replace() {},
      },
    };
    globalThis.__NUEVO_TALENTUM_PLAYER__ = null;

    bootFieldAgentController(document);
    fakeSocket.emit('game:state_sync', {
      state: { status: 'active' },
      player: {
        id: 'agent-1',
        role: 'field_agent',
        team: 'Alpha',
        token: 'fresh-token',
      },
    });

    fakeSocket.emit('packet:assigned', {
      id: 'packet-c',
      team: 'Alpha',
      playerId: 'agent-1',
      cipher_type: 'caesar',
      cipher_key: '2',
      ciphertext: 'JQNC',
      plaintext: 'hola',
    });
    assert.equal(caesarControls.hidden, false);

    fakeSocket.emit('packet:assigned', {
      id: 'packet-a',
      team: 'Alpha',
      playerId: 'agent-1',
      cipher_type: 'atbash',
      cipher_key: null,
      ciphertext: 'SLOZ',
      plaintext: 'hola',
    });
    assert.equal(caesarControls.hidden, true);
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
    globalThis.__NUEVO_TALENTUM_PLAYER__ = originalPlayer;
  }
});

test('field agent syncs vigenere decoded answer into shared answer state', () => {
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;
  const originalPlayer = globalThis.__NUEVO_TALENTUM_PLAYER__;
  const fakeSocket = createFakeSocket();

  const missionPanel = createPanel();
  const packetPanel = createPanel();
  const cipherPanel = createPanel();
  const mount = {
    dataset: {},
    querySelectorAll(selector) {
      if (selector === 'section' || selector === '.panel' || selector === '.card.panel') {
        return [missionPanel, packetPanel, cipherPanel];
      }
      return [];
    },
    querySelector() {
      return null;
    },
  };
  const document = {
    querySelector(selector) {
      return selector === '[data-field-agent-app]' ? mount : null;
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
        replace() {},
      },
    };
    globalThis.__NUEVO_TALENTUM_PLAYER__ = null;

    const result = bootFieldAgentController(document);
    fakeSocket.emit('game:state_sync', {
      state: { status: 'active' },
      player: { id: 'agent-1', role: 'field_agent', team: 'Alpha', token: 'fresh-token' },
    });
    fakeSocket.emit('packet:assigned', {
      id: 'packet-v',
      team: 'Alpha',
      playerId: 'agent-1',
      cipher_type: 'vigenere',
      cipher_key: 'SOLS',
      ciphertext: 'VTPB',
      plaintext: 'CASA',
    });

    result.tuneSpectrum(result.components.spectrum.getState().target);
    result.components.vigenere.setAnswer('CASA');

    assert.equal(result.state.answer, 'CASA');
    assert.equal(result.mount.dataset.currentCipher, 'vigenere');
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
    globalThis.__NUEVO_TALENTUM_PLAYER__ = originalPlayer;
  }
});

test('field agent clears token and redirects 6s after game end', () => {
  const originalWindow = globalThis.window;
  const originalStorage = globalThis.localStorage;
  const originalPlayer = globalThis.__NUEVO_TALENTUM_PLAYER__;
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const fakeSocket = createFakeSocket();
  let redirectedTo = null;
  let timeoutDelay = null;
  let timeoutHandler = null;

  const missionPanel = createPanel();
  const packetPanel = createPanel();
  const cipherPanel = createPanel();
  const endingPanel = { dataset: {}, textContent: '', hidden: true };
  const mount = {
    dataset: {},
    querySelectorAll(selector) {
      if (selector === 'section' || selector === '.panel' || selector === '.card.panel') {
        return [missionPanel, packetPanel, cipherPanel];
      }
      return [];
    },
    querySelector(selector) {
      if (selector === '[data-ending-screen]') return endingPanel;
      return null;
    },
  };
  const document = {
    querySelector(selector) {
      return selector === '[data-field-agent-app]' ? mount : null;
    },
  };

  try {
    globalThis.localStorage = createMemoryStorage({
      'nuevo-talentum:socket-token': 'stored-token',
    });
    globalThis.setTimeout = (handler, delay) => {
      timeoutHandler = handler;
      timeoutDelay = delay;
      return 1;
    };
    globalThis.clearTimeout = () => {};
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

    bootFieldAgentController(document);
    fakeSocket.emit('game:state_sync', {
      state: { status: 'active' },
      player: {
        id: 'agent-1',
        role: 'field_agent',
        team: 'Alpha',
        token: 'fresh-token',
      },
    });

    fakeSocket.emit('game:ended', { winnerTeam: 'Omega' });
    assert.equal(timeoutDelay, 6000);
    assert.equal(typeof timeoutHandler, 'function');
    assert.equal(endingPanel.hidden, false);
    assert.equal(mount.dataset.endResult, 'lose');

    timeoutHandler();
    assert.equal(globalThis.localStorage.getItem('nuevo-talentum:socket-token'), null);
    assert.equal(redirectedTo, '/');
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
    globalThis.__NUEVO_TALENTUM_PLAYER__ = originalPlayer;
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
});
