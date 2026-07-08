# Vigenère Slot-Decode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the current Vigenère rack with a slot-based chunk decode flow where players discover key length, solve key slots, and reveal plaintext in grouped bursts.

**Architecture:** Keep the existing field-agent submit flow and packet contract unchanged. Rebuild `public/js/components/vigenere-rack.js` around slot-state mechanics (`candidateLengths`, `chosenLength`, `slotGuesses`, decoded mask) and expose decoded plaintext through an optional `onAnswerChange` callback so the shared answer input stays in sync. Validate with targeted frontend unit tests first, then run full regression.

**Tech Stack:** Node.js built-in test runner (`node --test`), vanilla ESM components, existing field-agent controller wiring.

---

## File structure and responsibilities

- `public/js/components/vigenere-rack.js`
  - Owns the Vigenère slot-decode state machine and rendering.
- `public/js/field-agent.js`
  - Passes `onAnswerChange` callback to Vigenère component, matching Atbash behavior.
- `tests/frontend/vigenere-rack.test.js` (new)
  - Unit tests for slot-based Vigenère interactions.
- `tests/frontend/field-agent-controller.test.js`
  - Regression test for controller + answer synchronization.

### Task 1: Lock Vigenère slot-decode behavior with failing tests

**Files:**
- Create: `tests/frontend/vigenere-rack.test.js`
- Modify: `tests/frontend/field-agent-controller.test.js`
- Test: `tests/frontend/vigenere-rack.test.js`, `tests/frontend/field-agent-controller.test.js`

- [ ] **Step 1: Create failing Vigenère rack tests**

```js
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
  container.trigger('[data-vigenere-length]', { vigenereLength: '4' });

  assert.match(container.innerHTML, /Slot 1/i);
  assert.match(container.innerHTML, /Longitud activa: 4/i);
});

test('correct slot guess reveals multiple positions and updates answer callback', () => {
  const container = createInteractiveContainer();
  let answer = '';
  const rack = createVigenereRack(container, { onAnswerChange(next) { answer = next; } });

  rack.setPacket({ id: 'p2', ciphertext: 'VTPB', cipher_key: 'SOLS' }, { revealed: true });
  container.trigger('[data-vigenere-scan]');
  container.trigger('[data-vigenere-length]', { vigenereLength: '4' });
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
  container.trigger('[data-vigenere-guess]', { vigenereGuess: 'S' });

  assert.notEqual(answer, '');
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

  container.trigger('[data-vigenere-slot]', { vigenereSlot: '1' });
  container.trigger('[data-vigenere-guess]', { vigenereGuess: 'X' });
  assert.equal(rack.getAnswer(), afterCorrect);
});
```

- [ ] **Step 2: Add controller regression test for Vigenère answer sync**

```js
test('field agent syncs vigenere decoded answer into shared answer state', () => {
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
});
```

- [ ] **Step 3: Run targeted tests to confirm RED**

Run: `node --test tests/frontend/vigenere-rack.test.js tests/frontend/field-agent-controller.test.js`  
Expected: FAIL because current rack has no period scan, slot controls, or onAnswerChange wiring.

- [ ] **Step 4: Commit failing tests**

```bash
git add tests/frontend/vigenere-rack.test.js tests/frontend/field-agent-controller.test.js
git commit -m "test: define Vigenere slot-decode interaction"
```

### Task 2: Implement slot-based Vigenère rack and controller callback wiring

**Files:**
- Modify: `public/js/components/vigenere-rack.js`
- Modify: `public/js/field-agent.js`
- Test: `tests/frontend/vigenere-rack.test.js`, `tests/frontend/field-agent-controller.test.js`

- [ ] **Step 1: Extend rack constructor to accept callback**

```js
export function createVigenereRack(container, { onAnswerChange } = {}) {
  function notifyAnswerChange() {
    if (typeof onAnswerChange === 'function') {
      onAnswerChange(state.answer);
    }
  }
  // ...
}
```

- [ ] **Step 2: Add slot-decode state and helpers**

```js
const state = {
  packet: null,
  answer: '',
  feedback: '',
  revealed: false,
  candidateLengths: [],
  chosenLength: null,
  activeSlotIndex: 0,
  slotGuesses: [],
  decodedMask: [],
};

function resetSolveState() {
  const len = String(state.packet?.ciphertext ?? '').length;
  state.candidateLengths = [];
  state.chosenLength = null;
  state.activeSlotIndex = 0;
  state.slotGuesses = [];
  state.decodedMask = [...Array(len)].map(() => '.');
  state.answer = '';
  notifyAnswerChange();
}
```

- [ ] **Step 3: Implement period scan + length selection**

```js
function scanPeriod() {
  const textLen = String(state.packet?.ciphertext ?? '').length;
  const max = Math.min(6, Math.max(2, textLen));
  state.candidateLengths = [2, 3, 4, 5, 6].filter(n => n <= max);
}

function chooseLength(length) {
  const parsed = Number(length);
  if (!Number.isInteger(parsed) || parsed < 2) return;
  state.chosenLength = parsed;
  state.activeSlotIndex = 0;
  state.slotGuesses = [...Array(parsed)].map(() => '');
}
```

- [ ] **Step 4: Implement slot guessing and chunk reveal**

```js
function applySlotGuess(letter) {
  if (!state.chosenLength || !state.packet) return;
  const slot = state.activeSlotIndex;
  const normalized = String(letter ?? '').toUpperCase();
  const key = String(state.packet.cipher_key ?? '').toUpperCase();
  const correct = key[slot] === normalized;

  if (!correct) {
    state.feedback = `Slot ${slot + 1}: letra incorrecta`;
    return;
  }

  state.slotGuesses[slot] = normalized;
  const ciphertext = String(state.packet.ciphertext ?? '').toUpperCase();
  const A = 'A'.charCodeAt(0);
  const keyShift = normalized.charCodeAt(0) - A;
  const chars = [...state.decodedMask];
  for (let i = slot; i < ciphertext.length; i += state.chosenLength) {
    const code = ciphertext.charCodeAt(i);
    if (code >= A && code < A + 26) {
      const decodedCode = A + ((code - A - keyShift + 26) % 26);
      chars[i] = String.fromCharCode(decodedCode);
    }
  }
  state.decodedMask = chars;
  state.answer = chars.join('');
  notifyAnswerChange();
}
```

- [ ] **Step 5: Render new controls and wire click delegation**

```js
container.addEventListener('click', (event) => {
  const scanBtn = event.target.closest('[data-vigenere-scan]');
  if (scanBtn) { scanPeriod(); render(); return; }

  const lenBtn = event.target.closest('[data-vigenere-length]');
  if (lenBtn) { chooseLength(lenBtn.dataset.vigenereLength); render(); return; }

  const slotBtn = event.target.closest('[data-vigenere-slot]');
  if (slotBtn) { state.activeSlotIndex = Number(slotBtn.dataset.vigenereSlot); render(); return; }

  const guessBtn = event.target.closest('[data-vigenere-guess]');
  if (guessBtn) { applySlotGuess(guessBtn.dataset.vigenereGuess); render(); }
});
```

- [ ] **Step 6: Wire callback in field-agent controller**

```js
vigenere: createVigenereRack(cipherContainer, {
  onAnswerChange(nextAnswer) {
    state.answer = nextAnswer;
    if (answerInputRef) {
      answerInputRef.value = nextAnswer;
    }
  },
}),
```

- [ ] **Step 7: Run targeted tests to confirm GREEN**

Run: `node --test tests/frontend/vigenere-rack.test.js tests/frontend/field-agent-controller.test.js`  
Expected: PASS.

- [ ] **Step 8: Commit implementation**

```bash
git add public/js/components/vigenere-rack.js public/js/field-agent.js tests/frontend/vigenere-rack.test.js tests/frontend/field-agent-controller.test.js
git commit -m "feat: add slot-based Vigenere decode interaction"
```

### Task 3: Full regression

**Files:**
- Test only: existing suite

- [ ] **Step 1: Run full repository tests**

Run: `npm test`  
Expected: PASS for full suite.

- [ ] **Step 2: Commit any final regression fixes (if needed)**

```bash
git add -A
git commit -m "test: keep Vigenere slot-decode change suite-green"
```
