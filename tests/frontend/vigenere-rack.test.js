import assert from 'node:assert/strict';
import test from 'node:test';

import { createVigenereRack } from '../../public/js/components/vigenere-rack.js';

function createInteractiveContainer() {
  const listeners = new Map();
  function dispatch(eventName, selector, dataset = {}, extraTarget = {}) {
    const handler = listeners.get(eventName);
    if (!handler) return;
    handler({
      target: {
        value: extraTarget.value,
        dataset,
        ...extraTarget,
        closest(s) {
          if (s !== selector) return null;
          return { dataset, value: extraTarget.value };
        },
      },
    });
  }
  return {
    dataset: {},
    innerHTML: '',
    textContent: '',
    addEventListener(event, handler) {
      listeners.set(event, handler);
    },
    trigger(selector, dataset = {}) {
      dispatch('click', selector, dataset);
    },
    triggerInput(selector, value, dataset = {}) {
      dispatch('input', selector, dataset, { value: String(value) });
    },
  };
}

function createFakeAudioContextRecorder() {
  const cues = [];

  class FakeGainNode {
    constructor() {
      this.gain = {
        value: 0,
        setValueAtTime() {},
        exponentialRampToValueAtTime() {},
      };
    }

    connect() {}

    disconnect() {}
  }

  class FakeOscillator {
    constructor() {
      this.frequency = { value: 0 };
      this.type = 'sine';
    }

    connect() {}

    start() {
      cues.push({ frequency: this.frequency.value, type: this.type });
    }

    stop() {}

    disconnect() {}
  }

  class FakeAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 0;
      this.destination = {};
    }

    createOscillator() {
      return new FakeOscillator();
    }

    createGain() {
      return new FakeGainNode();
    }

    resume() {
      return Promise.resolve();
    }
  }

  return { cues, FakeAudioContext };
}

test('period scan returns candidate lengths and choosing one sets slot mode', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket({ id: 'p1', ciphertext: 'VTPB', cipher_key: 'SOLS' }, { revealed: true });

  container.trigger('[data-vigenere-scan]');
  const candidateLengths = [...container.innerHTML.matchAll(/data-vigenere-length="(\d+)"/gi)]
    .map(([, value]) => Number(value))
    .sort((a, b) => a - b);
  assert.deepEqual(candidateLengths, [2, 3, 4]);
  container.trigger('[data-vigenere-length]', { vigenereLength: '4' });

  assert.match(container.textContent, /Slot 1/i);
  assert.match(container.textContent, /Longitud activa: 4/i);
});

test('period scan keeps likely range between 2 and 6', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket({ id: 'p-cap', ciphertext: 'ABCDEFGHIJKL', cipher_key: 'SOLS' }, { revealed: true });

  container.trigger('[data-vigenere-scan]');
  const candidateLengths = [...container.innerHTML.matchAll(/data-vigenere-length="(\d+)"/gi)]
    .map(([, value]) => Number(value))
    .sort((a, b) => a - b);
  assert.deepEqual(candidateLengths, [2, 3, 4, 5, 6]);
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

  assert.equal(answer, 'D.X.');
  assert.deepEqual(
    [...answer].map((letter, index) => ({ index, letter })),
    [
      { index: 0, letter: 'D' },
      { index: 1, letter: '.' },
      { index: 2, letter: 'X' },
      { index: 3, letter: '.' },
    ],
  );
});

test('slot mapping counts only alphabetic ciphertext chars', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket({ id: 'p-alpha-only', ciphertext: 'VT-PB', cipher_key: 'SOLS' }, { revealed: true });

  container.trigger('[data-vigenere-scan]');
  container.trigger('[data-vigenere-length]', { vigenereLength: '2' });
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
  container.trigger('[data-vigenere-guess]', { vigenereGuess: 'S' });

  assert.equal(rack.getAnswer(), 'D.-X.');
});

test('slot transitions from active to resolved and resolved slot cannot be edited', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket({ id: 'p-slot', ciphertext: 'VTPB', cipher_key: 'SOLS' }, { revealed: true });

  container.trigger('[data-vigenere-scan]');
  container.trigger('[data-vigenere-length]', { vigenereLength: '4' });
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
  container.trigger('[data-vigenere-guess]', { vigenereGuess: 'S' });

  assert.match(container.innerHTML, /data-vigenere-slot="0"[^>]*data-state="resolved"/i);
  const solved = rack.getAnswer();
  assert.equal(solved, 'D...');
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
  container.trigger('[data-vigenere-guess]', { vigenereGuess: 'A' });
  assert.equal(rack.getAnswer(), solved);
});

test('moving slider updates preview only and does not commit decoded answer', () => {
  const container = createInteractiveContainer();
  const onAnswerCalls = [];
  const rack = createVigenereRack(container, {
    onAnswerChange(nextAnswer) {
      onAnswerCalls.push(nextAnswer);
    },
  });
  rack.setPacket({ id: 'p-preview', ciphertext: 'VTPB', cipher_key: 'SOLS' }, { revealed: true });

  container.trigger('[data-vigenere-scan]');
  container.trigger('[data-vigenere-length]', { vigenereLength: '2' });
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
  assert.match(container.innerHTML, /data-vigenere-preview="false"/i);
  const baselineAnswer = rack.getAnswer();
  const baselineCalls = [...onAnswerCalls];
  container.trigger('[data-vigenere-slider]', { vigenereSlider: 'M' });

  assert.equal(rack.getAnswer(), baselineAnswer);
  assert.deepEqual(onAnswerCalls, baselineCalls);
  assert.match(container.innerHTML, /data-vigenere-preview="true"/i);
});

test('active slot marks only matching ciphertext positions with shared group id', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket({ id: 'p-map', ciphertext: 'VT-PB', cipher_key: 'SOLS' }, { revealed: true });

  container.trigger('[data-vigenere-scan]');
  container.trigger('[data-vigenere-length]', { vigenereLength: '2' });
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });

  assert.match(
    container.innerHTML,
    /data-vigenere-char-index="0"[^>]*data-slot-group="slot-0"[^>]*data-slot-active="true"/i,
  );
  assert.match(
    container.innerHTML,
    /data-vigenere-char-index="3"[^>]*data-slot-group="slot-0"[^>]*data-slot-active="true"/i,
  );
  assert.match(container.innerHTML, /data-vigenere-char-index="2"[^>]*data-slot-active="false"/i);
  assert.ok(!/data-vigenere-char-index="2"[^>]*data-slot-group="slot-0"/i.test(container.innerHTML));
});

test('render escapes dynamic packet and feedback text in innerHTML', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket(
    { id: 'p-xss', ciphertext: '<img src=x onerror=alert(1)>', cipher_key: 'AB' },
    { revealed: true },
  );
  rack.setFeedback('<script>alert("x")</script>');

  assert.ok(container.innerHTML.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(container.innerHTML.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'));
  assert.ok(!container.innerHTML.includes('<img src=x onerror=alert(1)>'));
  assert.ok(!container.innerHTML.includes('<script>alert("x")</script>'));
});

test('wrong slot guess does not wipe solved progress', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket({ id: 'p3', ciphertext: 'VTPB', cipher_key: 'SOLS' }, { revealed: true });

  container.trigger('[data-vigenere-scan]');
  container.trigger('[data-vigenere-length]', { vigenereLength: '4' });
  const beforeCorrect = rack.getAnswer();
  const beforeRevealed = [...beforeCorrect].filter(char => char !== '.').length;
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
  container.trigger('[data-vigenere-guess]', { vigenereGuess: 'S' });
  const afterCorrect = rack.getAnswer();
  const revealedAfterCorrect = [...afterCorrect].filter(char => char !== '.').length;
  assert.ok(revealedAfterCorrect > beforeRevealed);

  container.trigger('[data-vigenere-slot]', { vigenereSlot: '1' });
  container.trigger('[data-vigenere-guess]', { vigenereGuess: 'X' });
  assert.equal(rack.getAnswer(), afterCorrect);
  assert.equal([...rack.getAnswer()].filter(char => char !== '.').length, revealedAfterCorrect);
});

test('unrevealed mode masks ciphertext track and does not leak raw ciphertext', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket({ id: 'p-hidden', ciphertext: 'TOPSECRET', cipher_key: 'SOLS' }, { revealed: false });

  assert.match(container.textContent, /Texto cifrado: BLOQUEADO HASTA SINTONIZAR/i);
  assert.ok(!container.innerHTML.includes('TOPSECRET'));
  const spanChars = [...container.innerHTML.matchAll(/data-vigenere-char-index="\d+"[^>]*>(.*?)<\/span>/gi)]
    .map(([, char]) => char);
  assert.equal(spanChars.length, 9);
  assert.ok(spanChars.every(char => char === '•'));
});

test('relocking after progress clears solved state and hidden metadata', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  const packet = { id: 'p-relock', ciphertext: 'VTPB', cipher_key: 'SOLS' };

  rack.setPacket(packet, { revealed: true });
  container.trigger('[data-vigenere-scan]');
  container.trigger('[data-vigenere-length]', { vigenereLength: '4' });
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
  container.trigger('[data-vigenere-guess]', { vigenereGuess: 'S' });

  assert.notEqual(rack.getAnswer(), '');
  rack.setPacket(packet, { revealed: false });

  assert.equal(rack.getAnswer(), '');
  assert.match(container.textContent, /Longitud activa: -/i);
  assert.match(container.textContent, /Respuesta: \.\.\./i);
  assert.match(container.textContent, /Previsualización: \.\.\./i);
  assert.ok(!container.innerHTML.includes('data-state="resolved"'));
  assert.ok(!container.innerHTML.includes('data-vigenere-slot='));
  assert.ok(!container.innerHTML.includes('VTPB'));
});

test('setAnswer syncs decoded preview state for later preview and confirm actions', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket({ id: 'p-sync', ciphertext: 'VTPB', cipher_key: 'SOLS' }, { revealed: true });

  container.trigger('[data-vigenere-scan]');
  container.trigger('[data-vigenere-length]', { vigenereLength: '2' });
  rack.setAnswer('.B.D');

  container.trigger('[data-vigenere-slider]', { vigenereSlider: 'M' });
  assert.match(container.textContent, /Previsualización: JBDD/i);

  container.trigger('[data-vigenere-guess]', { vigenereGuess: 'S' });
  assert.equal(rack.getAnswer(), 'DBXD');
});

test('range/step/confirm flow previews and commits selected letter', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket({ id: 'p-range', ciphertext: 'VTPB', cipher_key: 'SOLS' }, { revealed: true });

  container.trigger('[data-vigenere-scan]');
  container.trigger('[data-vigenere-length]', { vigenereLength: '2' });
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
  container.triggerInput('[data-vigenere-range]', 18); // S
  assert.match(container.textContent, /Previsualización: D.X./i);

  container.trigger('[data-vigenere-step]', { vigenereStep: '-1' }); // R
  assert.match(container.textContent, /Previsualización: E.Y./i);

  container.trigger('[data-vigenere-step]', { vigenereStep: '1' }); // S
  container.trigger('[data-vigenere-confirm]');
  assert.equal(rack.getAnswer(), 'D.X.');
});

test('wrong confirm keeps solved progress and shows guided feedback', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket({ id: 'p-range-wrong', ciphertext: 'VTPB', cipher_key: 'SOLS' }, { revealed: true });

  container.trigger('[data-vigenere-scan]');
  container.trigger('[data-vigenere-length]', { vigenereLength: '2' });
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
  container.triggerInput('[data-vigenere-range]', 18); // S
  container.trigger('[data-vigenere-confirm]');
  const solvedProgress = rack.getAnswer();
  assert.equal(solvedProgress, 'D.X.');

  container.trigger('[data-vigenere-slot]', { vigenereSlot: '1' });
  container.triggerInput('[data-vigenere-range]', 23); // X (incorrect, expected O)
  container.trigger('[data-vigenere-confirm]');

  assert.equal(rack.getAnswer(), solvedProgress);
  assert.match(container.textContent, /Estado: Esa letra no encaja en este slot\. Prueba otra\./i);
  assert.match(
    container.innerHTML,
    /data-vigenere-slot="1"[^>]*data-state="active"[^>]*aria-current="true"/i,
  );
});

test('audio cues are inert without AudioContext and do not break confirm flow', () => {
  const originalAudioContext = globalThis.AudioContext;
  const originalWebkitAudioContext = globalThis.webkitAudioContext;

  try {
    globalThis.AudioContext = undefined;
    globalThis.webkitAudioContext = undefined;

    const container = createInteractiveContainer();
    const rack = createVigenereRack(container);
    rack.setPacket({ id: 'p-audio-fallback', ciphertext: 'VTPB', cipher_key: 'SOLS' }, { revealed: true });

    container.trigger('[data-vigenere-scan]');
    container.trigger('[data-vigenere-length]', { vigenereLength: '2' });
    container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
    container.triggerInput('[data-vigenere-range]', 18);
    container.trigger('[data-vigenere-confirm]');

    container.trigger('[data-vigenere-slot]', { vigenereSlot: '1' });
    container.triggerInput('[data-vigenere-range]', 23);
    assert.doesNotThrow(() => {
      container.trigger('[data-vigenere-confirm]');
    });

    assert.equal(rack.getAnswer(), 'D.X.');
    assert.match(container.textContent, /Estado: Esa letra no encaja en este slot\. Prueba otra\./i);
  } finally {
    globalThis.AudioContext = originalAudioContext;
    globalThis.webkitAudioContext = originalWebkitAudioContext;
  }
});

test('audio cues play on correct and wrong confirm transitions', () => {
  const originalAudioContext = globalThis.AudioContext;
  const originalWebkitAudioContext = globalThis.webkitAudioContext;
  const { cues, FakeAudioContext } = createFakeAudioContextRecorder();

  try {
    globalThis.AudioContext = FakeAudioContext;
    globalThis.webkitAudioContext = undefined;

    const container = createInteractiveContainer();
    const rack = createVigenereRack(container);
    rack.setPacket({ id: 'p-audio-cues', ciphertext: 'VTPB', cipher_key: 'SOLS' }, { revealed: true });

    container.trigger('[data-vigenere-scan]');
    container.trigger('[data-vigenere-length]', { vigenereLength: '2' });
    container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
    container.triggerInput('[data-vigenere-range]', 18);
    container.trigger('[data-vigenere-confirm]');

    container.trigger('[data-vigenere-slot]', { vigenereSlot: '1' });
    container.triggerInput('[data-vigenere-range]', 23);
    container.trigger('[data-vigenere-confirm]');

    assert.deepEqual(cues, [
      { frequency: 659.25, type: 'sine' },
      { frequency: 196, type: 'triangle' },
    ]);
  } finally {
    globalThis.AudioContext = originalAudioContext;
    globalThis.webkitAudioContext = originalWebkitAudioContext;
  }
});
