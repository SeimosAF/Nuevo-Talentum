import assert from 'node:assert/strict';
import test from 'node:test';

import { createAtbashGrid } from '../../public/js/components/atbash-grid.js';

function createInteractiveContainer() {
  const listeners = new Map();

  return {
    dataset: {},
    innerHTML: '',
    textContent: '',
    addEventListener(event, handler) {
      listeners.set(event, handler);
    },
    triggerTop(letter) {
      const click = listeners.get('click');
      if (!click) return;
      click({
        target: {
          closest(selector) {
            if (selector !== '[data-atbash-top]') return null;
            return { dataset: { atbashTop: String(letter) } };
          },
        },
      });
    },
    triggerClear() {
      const click = listeners.get('click');
      if (!click) return;
      click({
        target: {
          closest(selector) {
            if (selector === '[data-atbash-clear]') return { dataset: { atbashClear: '1' } };
            return null;
          },
        },
      });
    },
  };
}

function createTextOnlyContainer() {
  return {
    dataset: {},
    textContent: '',
  };
}

test('atbash grid appends mirrored letters from top-row presses and updates the shared answer', () => {
  const container = createInteractiveContainer();
  const updates = [];
  const grid = createAtbashGrid(container, {
    onAnswerChange(answer) {
      updates.push(answer);
    },
  });

  grid.setPacket({ id: 'packet-1', ciphertext: 'ABCD' }, { revealed: true });

  container.triggerTop('A');
  container.triggerTop('B');

  assert.equal(grid.getAnswer(), 'ZY');
  assert.deepEqual(updates.slice(-2), ['Z', 'ZY']);
  assert.match(container.innerHTML, /data-atbash-bottom="Z"[^>]*data-active="false"/i);
  assert.match(container.innerHTML, /data-atbash-bottom="Y"[^>]*data-active="true"/i);
});

test('atbash grid disables presses once the ciphertext alphabetic length is complete', () => {
  const container = createInteractiveContainer();
  const grid = createAtbashGrid(container);

  grid.setPacket({ id: 'packet-2', ciphertext: 'WJXY' }, { revealed: true });

  container.triggerTop('A');
  container.triggerTop('B');
  container.triggerTop('C');
  container.triggerTop('D');
  container.triggerTop('E');

  assert.equal(grid.getAnswer(), 'ZYXW');
  assert.match(container.innerHTML, /data-atbash-top="E"[^>]*disabled/i);
});

test('atbash grid preserves non-letters in the answer template', () => {
  const container = createInteractiveContainer();
  const grid = createAtbashGrid(container);

  grid.setPacket({ id: 'packet-2b', ciphertext: 'A-B' }, { revealed: true });
  container.triggerTop('A');

  assert.equal(grid.getAnswer(), 'Z');
  assert.match(container.innerHTML, /Respuesta:\s+Z-_/i);
});

test('atbash grid rebuilds the rendered template when answer is synced externally', () => {
  const container = createInteractiveContainer();
  const grid = createAtbashGrid(container);

  grid.setPacket({ id: 'packet-2bb', ciphertext: 'A-B' }, { revealed: true });
  grid.setAnswer('Z');

  assert.equal(grid.getAnswer(), 'Z');
  assert.match(container.innerHTML, /Respuesta:\s+Z-_/i);
});

test('atbash grid disables the alphabet when the packet has no letters', () => {
  const container = createInteractiveContainer();
  const grid = createAtbashGrid(container);

  grid.setPacket({ id: 'packet-2c', ciphertext: '---' }, { revealed: true });

  assert.match(container.innerHTML, /data-atbash-top="A"[^>]*disabled/i);
  container.triggerTop('A');
  assert.equal(grid.getAnswer(), '');
});

test('atbash grid clear resets the answer, highlight state, and pressability', () => {
  const container = createInteractiveContainer();
  const grid = createAtbashGrid(container);

  grid.setPacket({ id: 'packet-3', ciphertext: 'ABCD' }, { revealed: true });

  container.triggerTop('A');
  container.triggerClear();

  assert.equal(grid.getAnswer(), '');
  assert.match(container.innerHTML, /data-atbash-bottom="Z"[^>]*data-active="false"/i);

  container.triggerTop('A');
  assert.equal(grid.getAnswer(), 'Z');
});

test('atbash grid keeps a text-only fallback render path', () => {
  const container = createTextOnlyContainer();
  const grid = createAtbashGrid(container);

  grid.setPacket({ id: 'packet-4', ciphertext: 'AB' }, { revealed: true });
  grid.setAnswer('ZY');

  assert.equal(grid.getAnswer(), 'ZY');
  assert.match(container.textContent, /Atbash/i);
  assert.match(container.textContent, /Respuesta:\s+ZY/i);
});

test('atbash grid text-only fallback also uses the rendered answer template', () => {
  const container = createTextOnlyContainer();
  const grid = createAtbashGrid(container);

  grid.setPacket({ id: 'packet-4b', ciphertext: 'A-B' }, { revealed: true });
  grid.setAnswer('Z');

  assert.match(container.textContent, /Respuesta:\s+Z-_/i);
});
