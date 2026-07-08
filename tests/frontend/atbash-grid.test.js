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
    triggerAlpha(letter) {
      const click = listeners.get('click');
      if (!click) return;
      click({
        target: {
          closest(selector) {
            if (selector !== '[data-atbash-alpha]') return null;
            return { dataset: { atbashAlpha: String(letter) } };
          },
        },
      });
    },
    triggerFlip() {
      const click = listeners.get('click');
      if (!click) return;
      click({
        target: {
          closest(selector) {
            if (selector === '[data-atbash-flip]') return { dataset: { atbashFlip: '1' } };
            return null;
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

test('atbash grid accepts any order selection and flips to decoded plaintext', () => {
  const container = createInteractiveContainer();
  const updates = [];
  const grid = createAtbashGrid(container, {
    onAnswerChange(answer) {
      updates.push(answer);
    },
  });

  grid.setPacket({
    id: 'packet-1',
    ciphertext: 'GIVM',
  }, { revealed: true });

  container.triggerAlpha('V');
  container.triggerAlpha('G');
  container.triggerAlpha('I');
  container.triggerAlpha('M');
  container.triggerFlip();

  assert.equal(grid.getAnswer(), 'TREN');
  assert.equal(updates.at(-1), 'TREN');
});

test('atbash grid ignores wrong letters and only flips when target is complete', () => {
  const container = createInteractiveContainer();
  const grid = createAtbashGrid(container);

  grid.setPacket({
    id: 'packet-2',
    ciphertext: 'AB',
  }, { revealed: true });

  container.triggerAlpha('Q'); // wrong, ignored
  container.triggerFlip();
  assert.equal(grid.getAnswer(), '');

  container.triggerAlpha('A');
  container.triggerFlip();
  assert.equal(grid.getAnswer(), '');

  container.triggerAlpha('B');
  container.triggerFlip();
  assert.equal(grid.getAnswer(), 'ZY');
});

test('atbash grid clear resets current decoded answer', () => {
  const container = createInteractiveContainer();
  const grid = createAtbashGrid(container);

  grid.setPacket({
    id: 'packet-3',
    ciphertext: 'AB',
  }, { revealed: true });

  container.triggerAlpha('A');
  container.triggerAlpha('B');
  container.triggerFlip();
  assert.equal(grid.getAnswer(), 'ZY');

  container.triggerClear();
  assert.equal(grid.getAnswer(), '');
});
