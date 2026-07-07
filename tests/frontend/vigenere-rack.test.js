import assert from 'node:assert/strict';
import test from 'node:test';

import { createVigenereRack } from '../../public/js/components/vigenere-rack.js';

function createInteractiveContainer() {
  const listeners = new Map();
  return {
    dataset: {},
    innerHTML: '',
    textContent: '',
    addEventListener(event, handler) {
      listeners.set(event, handler);
    },
    trigger(selector, dataset = {}) {
      const click = listeners.get('click');
      if (!click) return;
      click({
        target: {
          closest(s) {
            if (s !== selector) return null;
            return { dataset };
          },
        },
      });
    },
  };
}

test('period scan returns candidate lengths and choosing one sets slot mode', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket({ id: 'p1', ciphertext: 'VTPB', cipher_key: 'SOLS' }, { revealed: true });

  container.trigger('[data-vigenere-scan]');
  assert.match(container.innerHTML, /data-vigenere-length="2"/i);
  assert.match(container.innerHTML, /data-vigenere-length="3"/i);
  assert.match(container.innerHTML, /data-vigenere-length="4"/i);
  container.trigger('[data-vigenere-length]', { vigenereLength: '4' });

  assert.match(container.textContent, /Slot 1/i);
  assert.match(container.textContent, /Longitud activa: 4/i);
});

test('correct slot guess reveals multiple positions and updates answer callback', () => {
  const container = createInteractiveContainer();
  let answer = '';
  const rack = createVigenereRack(container, {
    onAnswerChange(nextAnswer) {
      answer = nextAnswer;
    },
  });

  rack.setPacket({ id: 'p2', ciphertext: 'VTPB', cipher_key: 'SOLS' }, { revealed: true });
  container.trigger('[data-vigenere-scan]');
  container.trigger('[data-vigenere-length]', { vigenereLength: '2' });
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
  container.trigger('[data-vigenere-guess]', { vigenereGuess: 'S' });

  assert.equal(answer.length, 4);
  assert.match(answer, /^[A-Z.]{4}$/);
  assert.notEqual(answer[0], '.');
  assert.notEqual(answer[2], '.');
  assert.equal(answer[1], '.');
  assert.equal(answer[3], '.');
});

test('wrong slot guess does not wipe solved progress', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket({ id: 'p3', ciphertext: 'VTPB', cipher_key: 'SOLS' }, { revealed: true });

  container.trigger('[data-vigenere-scan]');
  container.trigger('[data-vigenere-length]', { vigenereLength: '4' });
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
  container.trigger('[data-vigenere-guess]', { vigenereGuess: 'S' });
  const afterCorrect = rack.getAnswer();
  assert.notEqual(afterCorrect, '');

  container.trigger('[data-vigenere-slot]', { vigenereSlot: '1' });
  container.trigger('[data-vigenere-guess]', { vigenereGuess: 'X' });
  assert.equal(rack.getAnswer(), afterCorrect);
});
