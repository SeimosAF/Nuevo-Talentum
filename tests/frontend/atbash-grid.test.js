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
    triggerClick(index) {
      const click = listeners.get('click');
      if (!click) return;
      click({
        target: {
          closest(selector) {
            if (selector !== '[data-atbash-char-index]') return null;
            return { dataset: { atbashCharIndex: String(index) } };
          },
        },
      });
    },
  };
}

test('atbash grid click auto-writes mapped letters', () => {
  const container = createInteractiveContainer();
  const updates = [];
  const grid = createAtbashGrid(container, {
    onAnswerChange(answer) {
      updates.push(answer);
    },
  });

  grid.setPacket({
    id: 'packet-1',
    ciphertext: 'AB',
  }, { revealed: true });

  container.triggerClick(0);
  assert.equal(grid.getAnswer(), 'Z');

  container.triggerClick(1);
  assert.equal(grid.getAnswer(), 'ZY');
  assert.equal(updates.at(-1), 'ZY');
});
