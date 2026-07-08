# Atbash Flip-Alphabet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the current Atbash click-on-ciphertext helper with a full-alphabet input puzzle where players build an encrypted sequence, flip it to decode, and then submit manually.

**Architecture:** Keep the existing field-agent controller and socket flow unchanged. Implement all new behavior inside `public/js/components/atbash-grid.js`, preserving its public API (`setPacket`, `setAnswer`, `getAnswer`, `setFeedback`, `setSelection`, `setRevealed`) so integration remains stable. Drive the change with frontend unit tests first, then implement the minimum rendering and interaction logic to satisfy the new behavior.

**Tech Stack:** Node.js built-in test runner (`node --test`), vanilla ES modules, HTML-string rendering in component tests.

---

## File structure and responsibilities

- `tests/frontend/atbash-grid.test.js`  
  Source-of-truth behavior tests for Atbash UI interactions (alphabet clicks, flip decode, clear/reset).
- `public/js/components/atbash-grid.js`  
  Atbash component state + rendering + interaction handlers, and callback into field-agent answer input via `onAnswerChange`.
- `tests/frontend/field-agent-controller.test.js`  
  Regression check to ensure controller contract still works after component behavior change.

### Task 1: Lock new Atbash behavior with failing tests

**Files:**
- Modify: `tests/frontend/atbash-grid.test.js`
- Test: `tests/frontend/atbash-grid.test.js`

- [ ] **Step 1: Replace old click-to-autowrite test with free-entry + flip behavior tests**

```js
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
            if (selector === '[data-atbash-alpha]') return { dataset: { atbashAlpha: letter } };
            return null;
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

test('atbash grid builds encrypted selection and flips to decoded plaintext', () => {
  const container = createInteractiveContainer();
  const updates = [];
  const grid = createAtbashGrid(container, {
    onAnswerChange(answer) {
      updates.push(answer);
    },
  });

  grid.setPacket({ id: 'packet-1', ciphertext: 'GIVM' }, { revealed: true });

  container.triggerAlpha('G');
  container.triggerAlpha('I');
  container.triggerAlpha('V');
  container.triggerAlpha('M');
  container.triggerFlip();

  assert.equal(grid.getAnswer(), 'TREN');
  assert.equal(updates.at(-1), 'TREN');
});

test('atbash grid ignores flip until selection length matches ciphertext length', () => {
  const container = createInteractiveContainer();
  const grid = createAtbashGrid(container);

  grid.setPacket({ id: 'packet-2', ciphertext: 'SLOZ' }, { revealed: true });

  container.triggerAlpha('S');
  container.triggerAlpha('L');
  container.triggerFlip();

  assert.equal(grid.getAnswer(), '');
});

test('atbash grid clear action resets in-progress selection and answer', () => {
  const container = createInteractiveContainer();
  const grid = createAtbashGrid(container);

  grid.setPacket({ id: 'packet-3', ciphertext: 'AB' }, { revealed: true });
  container.triggerAlpha('A');
  container.triggerAlpha('B');
  container.triggerFlip();
  assert.equal(grid.getAnswer(), 'ZY');

  container.triggerClear();
  assert.equal(grid.getAnswer(), '');
});
```

- [ ] **Step 2: Run the targeted test file and confirm failure against current implementation**

Run: `node --test tests/frontend/atbash-grid.test.js`  
Expected: FAIL due to missing `[data-atbash-alpha]`, `[data-atbash-flip]`, and new flip/clear logic.

- [ ] **Step 3: Commit failing tests**

```bash
git add tests/frontend/atbash-grid.test.js
git commit -m "test: define Atbash flip-alphabet interaction behavior"
```

### Task 2: Implement Atbash full-alphabet input, flip decode, and clear

**Files:**
- Modify: `public/js/components/atbash-grid.js`
- Test: `tests/frontend/atbash-grid.test.js`

- [ ] **Step 1: Add state and helpers for encrypted selection and target length**

```js
const state = {
  packet: null,
  answer: '',
  feedback: '',
  revealed: false,
  encryptedSelection: '',
};

function targetLength() {
  return String(state.packet?.ciphertext ?? '').length;
}

function canAppend() {
  return state.revealed && Boolean(state.packet) && state.encryptedSelection.length < targetLength();
}

function canFlip() {
  return state.revealed && targetLength() > 0 && state.encryptedSelection.length === targetLength();
}
```

- [ ] **Step 2: Add interaction handlers for alphabet, flip, and clear**

```js
function appendEncryptedLetter(letter) {
  const normalized = String(letter ?? '').toUpperCase();
  if (!canAppend() || TOP_ROW.indexOf(normalized) === -1) return;
  state.encryptedSelection += normalized;
  render();
}

function clearSelection() {
  state.encryptedSelection = '';
  state.answer = '';
  notifyAnswerChange();
  render();
}

function flipToDecode() {
  if (!canFlip()) return;
  state.answer = [...state.encryptedSelection]
    .map(ch => mirrorLetter(ch) ?? ch)
    .join('');
  notifyAnswerChange();
  render();
}
```

- [ ] **Step 3: Replace click delegation logic to match new controls**

```js
container.addEventListener('click', event => {
  const alphaBtn = event.target.closest('[data-atbash-alpha]');
  if (alphaBtn) {
    appendEncryptedLetter(alphaBtn.dataset.atbashAlpha);
    return;
  }

  if (event.target.closest('[data-atbash-flip]')) {
    flipToDecode();
    return;
  }

  if (event.target.closest('[data-atbash-clear]')) {
    clearSelection();
  }
});
```

- [ ] **Step 4: Update render output to show full alphabet, progress, flip and clear controls**

```js
const alphabetButtons = [...TOP_ROW].map(letter => (
  `<button type="button" data-atbash-alpha="${letter}" ${!canAppend() ? 'disabled' : ''}>${letter}</button>`
)).join('');

container.innerHTML = `
  <p><strong>Atbash por inversión</strong></p>
  <p>Construye la palabra cifrada con el alfabeto y pulsa "Voltear alfabeto" para descifrarla.</p>
  <p>Texto cifrado objetivo: ${ciphertext}</p>
  <div data-atbash-alphabet>${alphabetButtons}</div>
  <p>Selección cifrada: ${state.encryptedSelection || '...'}</p>
  <p>Progreso: ${state.encryptedSelection.length}/${targetLength()}</p>
  <button type="button" data-atbash-flip ${!canFlip() ? 'disabled' : ''}>Voltear alfabeto</button>
  <button type="button" data-atbash-clear>Limpiar</button>
  <p>Plaintext: ${state.answer || '...'}</p>
  <p>${state.feedback ? `Estado: ${state.feedback}` : 'Estado: esperando envío'}</p>
`;
```

- [ ] **Step 5: Ensure packet changes and reveal toggles reset/guard state correctly**

```js
setPacket(packet, { revealed = false } = {}) {
  const previousPacketId = state.packet?.id ?? null;
  const nextPacketId = packet?.id ?? null;
  const changedPacket = previousPacketId !== nextPacketId;

  state.packet = packet;
  state.revealed = Boolean(revealed);
  if (changedPacket) {
    state.encryptedSelection = '';
    state.answer = '';
    state.feedback = '';
    notifyAnswerChange();
  }
  render();
},
setRevealed(revealed) {
  state.revealed = Boolean(revealed);
  render();
},
```

- [ ] **Step 6: Run targeted tests**

Run: `node --test tests/frontend/atbash-grid.test.js tests/frontend/field-agent-controller.test.js`  
Expected: PASS for both files.

- [ ] **Step 7: Commit implementation**

```bash
git add public/js/components/atbash-grid.js tests/frontend/atbash-grid.test.js
git commit -m "feat: add Atbash alphabet flip interaction"
```

### Task 3: Validate full suite compatibility

**Files:**
- Test only: existing suite

- [ ] **Step 1: Run full tests**

Run: `npm test`  
Expected: PASS for repository test suite.

- [ ] **Step 2: Commit any final fixes if needed**

```bash
git add -A
git commit -m "test: keep Atbash interaction change suite-green"
```

