# Atbash Mirrored-Alphabet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Atbash "match ciphertext letters" flow with a mirrored-alphabet input flow where top-row presses append mirrored letters into the answer and light up the mirrored row.

**Architecture:** Keep the existing field-agent controller and answer-sync contract. Rebuild `atbash-grid.js` so it manages its own answer string, mirrored highlight state, and completion gate, then surface a simple two-row alphabet UI through the same `setPacket`/`setAnswer`/`setFeedback` interface. Add a small Atbash-specific style layer in the field-agent stylesheet so the mirrored row can visibly light up without changing backend behavior.

**Tech Stack:** JavaScript ES modules, Node test runner (`node --test`), existing browser DOM rendering, existing field-agent CSS.

---

### Task 1: Write failing mirrored-alphabet tests

**Files:**
- Modify: `tests/frontend/atbash-grid.test.js`

- [ ] **Step 1: Replace the old selection-mask tests with mirrored-alphabet tests**

```js
test('top-row presses append mirrored letters and update the shared answer', () => {
  const container = createInteractiveContainer();
  let sharedAnswer = '';
  const grid = createAtbashGrid(container, {
    onAnswerChange(nextAnswer) {
      sharedAnswer = nextAnswer;
    },
  });

  grid.setPacket({ id: 'p1', ciphertext: 'WJXY' }, { revealed: true });
  container.trigger('[data-atbash-top]', { atbashTop: 'A' });
  assert.equal(sharedAnswer, 'Z');
  container.trigger('[data-atbash-top]', { atbashTop: 'B' });
  assert.equal(sharedAnswer, 'ZY');
});

test('the mirrored row highlights the last pressed pair and the answer stops at target length', () => {
  const container = createInteractiveContainer();
  const grid = createAtbashGrid(container);

  grid.setPacket({ id: 'p2', ciphertext: 'SLOZ' }, { revealed: true });
  container.trigger('[data-atbash-top]', { atbashTop: 'A' });

  assert.match(container.innerHTML, /data-atbash-bottom="Z"[^>]*data-active="true"/i);
  container.trigger('[data-atbash-top]', { atbashTop: 'B' });
  container.trigger('[data-atbash-top]', { atbashTop: 'C' });
  container.trigger('[data-atbash-top]', { atbashTop: 'D' });
  assert.equal(grid.getAnswer(), 'ZYXW');
});

test('clear resets the answer and highlight state', () => {
  const container = createInteractiveContainer();
  const grid = createAtbashGrid(container);

  grid.setPacket({ id: 'p3', ciphertext: 'ABCD' }, { revealed: true });
  container.trigger('[data-atbash-top]', { atbashTop: 'A' });
  container.trigger('[data-atbash-clear]');

  assert.equal(grid.getAnswer(), '');
  assert.match(container.innerHTML, /data-atbash-bottom="Z"[^>]*data-active="false"/i);
});
```

- [ ] **Step 2: Run the frontend test file and verify it fails against the current selection-mask implementation**

Run: `node --test tests/frontend/atbash-grid.test.js`

Expected: failures that show the component still expects ciphertext matching/selection-mask behavior.

---

### Task 2: Implement the mirrored top-row / bottom-row Atbash UI

**Files:**
- Modify: `public/js/components/atbash-grid.js`
- Modify: `public/css/field-agent.css`

- [ ] **Step 1: Rewrite the component state to use answer + lastPressed**

```js
const TOP_ROW = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const BOTTOM_ROW = 'ZYXWVUTSRQPONMLKJIHGFEDCBA';

function mirrorLetter(letter) {
  const index = TOP_ROW.indexOf(String(letter ?? '').toUpperCase());
  return index === -1 ? null : BOTTOM_ROW[index];
}

function appendMirroredLetter(answer, letter) {
  const mirrored = mirrorLetter(letter);
  return mirrored ? `${answer}${mirrored}` : answer;
}
```

```js
function pressTopLetter(letter) {
  if (!canInteract() || state.answer.length >= targetLength()) {
    return false;
  }

  const mirrored = mirrorLetter(letter);
  if (!mirrored) {
    return false;
  }

  state.answer = `${state.answer}${mirrored}`;
  state.lastPressed = { top: String(letter).toUpperCase(), bottom: mirrored };
  notifyAnswerChange();
  render();
  return true;
}
```

- [ ] **Step 2: Render two alphabet rows**

```js
container.innerHTML = `
  <p><strong>Atbash por inversión</strong></p>
  <p>Pulsa la fila superior; la fila inferior se ilumina con el reflejo y la respuesta se escribe letra por letra.</p>
  <p>Objetivo cifrado: ${escapedCiphertext}</p>
  <div class="atbash-alphabet atbash-alphabet--top">
    ${topRowButtons}
  </div>
  <div class="atbash-alphabet atbash-alphabet--bottom">
    ${bottomRowLetters}
  </div>
  <p>Respuesta: ${escapedAnswer}</p>
  <button type="button" data-atbash-clear ${!canInteract() ? 'disabled' : ''}>Limpiar</button>
  <p>${escapedFeedbackLine}</p>
`;
```

- [ ] **Step 3: Add the mirrored highlight styles**

```css
.atbash-alphabet {
  display: grid;
  grid-template-columns: repeat(13, minmax(0, 1fr));
  gap: 0.35rem;
  margin: 0.75rem 0;
}

.atbash-key {
  border: 1px solid var(--border);
  border-radius: 0.55rem;
  padding: 0.45rem 0;
  text-align: center;
  background: var(--panel-soft);
  color: var(--text);
}

.atbash-key[data-active='true'] {
  background: var(--accent);
  color: #081023;
}

.atbash-key[disabled] {
  opacity: 0.45;
}
```

- [ ] **Step 4: Keep the compatibility methods intact**

Keep the existing public surface exactly as-is in the returned object:

- `setPacket(packet, { revealed = false } = {})`
- `setAnswer(answer)`
- `getAnswer()`
- `setFeedback(feedback)`
- `setSelection()`
- `setRevealed(revealed)`

Notes:
- `setSelection()` remains a no-op so `field-agent.js` does not need to change.
- The answer should stop at the ciphertext's alphabetic length; if a packet ever contains non-letters, they pass through unchanged.

---

### Task 3: Verify the controller still syncs answers and run the full suite

**Files:**
- Test: `tests/frontend/field-agent-controller.test.js`
- Test: `tests/frontend/atbash-grid.test.js`
- Test: `npm test`

- [ ] **Step 1: Run the focused Atbash test file**

Run: `node --test tests/frontend/atbash-grid.test.js`

Expected: PASS after the component rewrite.

- [ ] **Step 2: Run the controller regression test**

Run: `node --test tests/frontend/field-agent-controller.test.js`

Expected: PASS, confirming the existing `onAnswerChange` wiring still syncs the shared answer input.

- [ ] **Step 3: Run the full repository test suite**

Run: `npm test`

Expected: PASS with zero failures.

- [ ] **Step 4: Commit the implementation**

```bash
git add public/js/components/atbash-grid.js public/css/field-agent.css tests/frontend/atbash-grid.test.js
git commit -m "feat: switch Atbash to mirrored alphabet input"
```
