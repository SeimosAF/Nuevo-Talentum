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
      'nuevo-talentum:socket-token': 'admin-key',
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
    assert.equal(statusElement.textContent, 'pending');

    assert.deepEqual(
      fakeSocket.emitted.find(entry => entry.event === 'admin:authenticate'),
      {
        event: 'admin:authenticate',
        payload: { key: 'admin-key' },
      },
    );

    fakeSocket.emit('admin:authenticated', { authorized: true });
    assert.equal(mount.dataset.adminAuthorized, 'true');
    assert.equal(statusElement.textContent, 'authenticated');

    fakeSocket.emit('game:state_sync', {
      state: { status: 'active' },
      player: { token: 'admin-key' },
    });

    assert.equal(statusElement.textContent, 'active');
    assert.equal(mount.dataset.adminStatus, 'active');
    assert.equal(redirectedTo, null);
  } finally {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalStorage;
    globalThis.__NUEVO_TALENTUM_PLAYER__ = originalPlayer;
  }
});
