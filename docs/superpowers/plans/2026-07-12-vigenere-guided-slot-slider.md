# Vigenère Guided Slot Slider Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the Vigenère field-agent UI into a guided slot workflow with key-rack states, slot-scoped color segmentation, and slider-based live preview while preserving existing crypto/submit behavior.

**Architecture:** Keep `createVigenereRack` as the single state owner and preserve its public interface. Add explicit slot-state and preview-state layers (`resolvedSlots`, `previewLetter`, `previewAnswer`) on top of current decode logic so preview and commit paths remain separated. Render a new structured UI (rack + ciphertext track + slider console + controls) and style it in `field-agent.css` without changing server contracts.

**Tech Stack:** JavaScript ES modules, existing DOM event delegation, CSS in `public/css/field-agent.css`, Node built-in test runner (`node --test`), existing `npm test` workflow.

---

### Task 1: Lock behavior with failing frontend tests first

**Files:**
- Modify: `tests/frontend/vigenere-rack.test.js`

- [ ] **Step 1: Add tests for slot state transitions and immutability**

```js
test('slot transitions from active to resolved and resolved slot cannot be edited', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket({ id: 'p-slot', ciphertext: 'VTPB', cipher_key: 'SOLS' }, { revealed: true });

  container.trigger('[data-vigenere-scan]');
  container.trigger('[data-vigenere-length]', { vigenereLength: '4' });
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
  container.trigger('[data-vigenere-guess]', { vigenereGuess: 'S' }); // correct

  assert.match(container.innerHTML, /data-vigenere-slot="0"[^>]*data-state="resolved"/i);
  const solved = rack.getAnswer();
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
  container.trigger('[data-vigenere-guess]', { vigenereGuess: 'A' }); // must be ignored
  assert.equal(rack.getAnswer(), solved);
});
```

- [ ] **Step 2: Add tests for preview-only behavior (no commit on slider move)**

```js
test('moving slider updates preview only and does not commit decoded answer', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket({ id: 'p-preview', ciphertext: 'VTPB', cipher_key: 'SOLS' }, { revealed: true });

  container.trigger('[data-vigenere-scan]');
  container.trigger('[data-vigenere-length]', { vigenereLength: '2' });
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
  container.trigger('[data-vigenere-slider]', { vigenereSlider: 'M' });

  assert.equal(rack.getAnswer(), '....');
  assert.match(container.innerHTML, /data-vigenere-preview="true"/i);
});
```

- [ ] **Step 3: Add tests for active-slot color grouping metadata**

```js
test('active slot marks only matching ciphertext positions with shared group id', () => {
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket({ id: 'p-map', ciphertext: 'VT-PB', cipher_key: 'SOLS' }, { revealed: true });

  container.trigger('[data-vigenere-scan]');
  container.trigger('[data-vigenere-length]', { vigenereLength: '2' });
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });

  assert.match(container.innerHTML, /data-vigenere-char-index="0"[^>]*data-slot-active="true"/i);
  assert.match(container.innerHTML, /data-vigenere-char-index="2"[^>]*data-slot-active="false"/i); // hyphen
  assert.match(container.innerHTML, /data-vigenere-char-index="3"[^>]*data-slot-active="true"/i);
});
```

- [ ] **Step 4: Run focused test file to verify failures**

Run: `node --test tests/frontend/vigenere-rack.test.js`

Expected: FAIL due to missing new state attributes/events/rendering.

---

### Task 2: Implement rack state model and preview pipeline in `vigenere-rack.js`

**Files:**
- Modify: `public/js/components/vigenere-rack.js`

- [ ] **Step 1: Add new state fields and derived helpers**

```js
const state = {
  packet: null,
  answer: '',
  feedback: '',
  revealed: false,
  candidateLengths: [],
  chosenLength: null,
  activeSlot: 0,
  slotGuesses: [],
  resolvedSlots: [],
  decodedMask: [],
  decodedAnswer: '',
  previewLetter: '',
  previewAnswer: '',
};

function buildSlotIndexMap(ciphertext, chosenLength) {
  const map = [];
  let alphaOffset = 0;
  for (const char of String(ciphertext ?? '')) {
    if (!isAlphabeticChar(char) || !chosenLength) {
      map.push(-1);
      continue;
    }
    map.push(alphaOffset % chosenLength);
    alphaOffset += 1;
  }
  return map;
}
```

- [ ] **Step 2: Add preview computation isolated from commit**

```js
function buildPreviewAnswer() {
  if (!state.chosenLength || !state.previewLetter) {
    state.previewAnswer = state.decodedAnswer || state.answer || '';
    return state.previewAnswer;
  }
  const slotMap = buildSlotIndexMap(ciphertextText(), state.chosenLength);
  const chars = [...(state.decodedAnswer || buildDecodedAnswer(ciphertextText()))];
  const cipher = [...ciphertextText()];
  for (let i = 0; i < cipher.length; i += 1) {
    if (slotMap[i] !== state.activeSlot || state.decodedMask[i]) continue;
    chars[i] = decryptChar(cipher[i], state.previewLetter);
  }
  state.previewAnswer = chars.join('');
  return state.previewAnswer;
}
```

- [ ] **Step 3: Enforce resolved-slot lock and commit path separation**

```js
function canEditSlot(slot) {
  return Boolean(state.chosenLength)
    && slot >= 0
    && slot < state.chosenLength
    && !state.resolvedSlots[slot];
}

function confirmSlotLetter(letterGuess) {
  if (!canInteract() || !canEditSlot(state.activeSlot)) return false;
  const guess = normalizeGuess(letterGuess);
  if (!guess) return false;

  const expected = keyText()[state.activeSlot] ?? '';
  if (guess !== expected) {
    state.feedback = 'Clave incorrecta para este slot.';
    return false;
  }

  revealSlot(state.activeSlot, guess); // existing chunk decode behavior
  state.resolvedSlots[state.activeSlot] = true;
  state.previewLetter = '';
  state.feedback = `Slot ${state.activeSlot + 1} resuelto.`;
  autoAdvanceToNextUnresolvedSlot();
  return true;
}
```

- [ ] **Step 4: Keep compatibility API unchanged**

Ensure returned public methods remain:
- `setPacket`, `setAnswer`, `getAnswer`, `setFeedback`, `setRevealed`

Also ensure:
- `answer` remains server-submitted value
- preview does not mutate committed answer until confirm succeeds

- [ ] **Step 5: Run focused tests**

Run: `node --test tests/frontend/vigenere-rack.test.js`

Expected: some tests still failing until render/event layer and styles are completed.

---

### Task 3: Replace render/event layer with guided slot slider UI

**Files:**
- Modify: `public/js/components/vigenere-rack.js`

- [ ] **Step 1: Replace current minimal button block with structured sections**

```js
container.innerHTML = `
  <p><strong>Soporte Vigenère</strong></p>
  <div class="vigenere-rack" data-vigenere-rack>${slotControls}</div>
  <div class="vigenere-ciphertrack" data-vigenere-track>${ciphertrack}</div>
  <div class="vigenere-slider-console">
    <button type="button" data-vigenere-step="-1" ${sliderDisabled}>◀</button>
    <input type="range" min="0" max="25" value="${sliderIndex}" data-vigenere-range ${sliderDisabled}>
    <button type="button" data-vigenere-step="1" ${sliderDisabled}>▶</button>
    <button type="button" data-vigenere-confirm ${confirmDisabled}>Confirmar letra</button>
  </div>
  <p>Vista previa: <span data-vigenere-preview="true">${escapeHtml(displayAnswer)}</span></p>
  <p>${escapedFeedbackLine}</p>
`;
```

- [ ] **Step 2: Add event handlers for slider + stepper + confirm**

```js
const rangeInput = event.target.closest('[data-vigenere-range]');
if (rangeInput) {
  const index = Number(rangeInput.value);
  state.previewLetter = ALPHABET[index] ?? '';
  buildPreviewAnswer();
  render();
  return;
}

const stepButton = event.target.closest('[data-vigenere-step]');
if (stepButton) {
  const delta = Number(stepButton.dataset.vigenereStep);
  shiftPreviewLetter(delta);
  buildPreviewAnswer();
  render();
  return;
}

if (event.target.closest('[data-vigenere-confirm]')) {
  confirmSlotLetter(state.previewLetter);
  render();
}
```

- [ ] **Step 3: Render ciphertext tokens with slot metadata for highlighting**

```js
const slotMap = buildSlotIndexMap(ciphertextText(), state.chosenLength);
const ciphertrack = [...ciphertextText()].map((char, index) => {
  const slot = slotMap[index];
  const isActive = slot === state.activeSlot && slot >= 0;
  const group = slot >= 0 ? `slot-${slot}` : 'none';
  return `<span
    class="vigenere-char"
    data-vigenere-char-index="${index}"
    data-slot-group="${group}"
    data-slot-active="${isActive ? 'true' : 'false'}"
  >${escapeHtml(char)}</span>`;
}).join('');
```

- [ ] **Step 4: Run focused tests**

Run: `node --test tests/frontend/vigenere-rack.test.js`

Expected: PASS for updated rack behavior tests.

---

### Task 4: Add Vigenère-specific styling and accessibility cues

**Files:**
- Modify: `public/css/field-agent.css`

- [ ] **Step 1: Add key rack state styles**

```css
.vigenere-rack {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(4.5rem, 1fr));
  gap: 0.45rem;
  margin: 0.75rem 0;
}

.vigenere-slot[data-state='locked'] { opacity: 0.8; }
.vigenere-slot[data-state='active'] {
  border-color: var(--accent);
  box-shadow: 0 0 0 1px rgba(117, 167, 255, 0.35);
}
.vigenere-slot[data-state='resolved'] {
  background: rgba(92, 219, 149, 0.18);
  border-color: #5cdb95;
}
```

- [ ] **Step 2: Add ciphertext slot-color segmentation styles**

```css
.vigenere-ciphertrack {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  margin: 0.75rem 0;
}

.vigenere-char[data-slot-active='true'] {
  background: rgba(117, 167, 255, 0.22);
  border-color: var(--accent);
}

.vigenere-char[data-slot-active='false'] {
  opacity: 0.82;
}
```

- [ ] **Step 3: Add slider console styles and reduced-motion guard**

```css
.vigenere-slider-console {
  display: grid;
  grid-template-columns: auto 1fr auto auto;
  gap: 0.45rem;
  align-items: center;
}

@media (prefers-reduced-motion: reduce) {
  .vigenere-slot,
  .vigenere-char {
    transition: none;
  }
}
```

- [ ] **Step 4: Run focused frontend tests**

Run: `node --test tests/frontend/vigenere-rack.test.js tests/frontend/field-agent-controller.test.js`

Expected: PASS, confirming styling additions did not break interaction wiring.

---

### Task 5: Add lightweight audio cues with graceful fallback

**Files:**
- Modify: `public/js/components/vigenere-rack.js`
- Test: `tests/frontend/vigenere-rack.test.js`

- [ ] **Step 1: Add non-throwing audio cue helper**

```js
function playCue(kind) {
  const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AudioCtx) return;
  const ctx = getOrCreateAudioContext(AudioCtx);
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = kind === 'success' ? 740 : 220;
  gain.gain.value = 0.03;
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.06);
}
```

- [ ] **Step 2: Trigger cues only on state transitions**

```js
if (guess !== expected) {
  playCue('error');
  state.feedback = 'Clave incorrecta para este slot.';
  return false;
}

revealSlot(state.activeSlot, guess);
state.resolvedSlots[state.activeSlot] = true;
playCue('success');
```

- [ ] **Step 3: Add tests proving no crash when audio APIs unavailable**

```js
test('audio feedback gracefully degrades when AudioContext is unavailable', () => {
  const original = globalThis.AudioContext;
  globalThis.AudioContext = undefined;
  const container = createInteractiveContainer();
  const rack = createVigenereRack(container);
  rack.setPacket({ id: 'p-audio', ciphertext: 'VTPB', cipher_key: 'SOLS' }, { revealed: true });
  container.trigger('[data-vigenere-scan]');
  container.trigger('[data-vigenere-length]', { vigenereLength: '4' });
  container.trigger('[data-vigenere-slot]', { vigenereSlot: '0' });
  container.trigger('[data-vigenere-guess]', { vigenereGuess: 'X' });
  assert.ok(true);
  globalThis.AudioContext = original;
});
```

- [ ] **Step 4: Run focused tests**

Run: `node --test tests/frontend/vigenere-rack.test.js`

Expected: PASS with/without audio APIs.

---

### Task 6: End-to-end verification and commits

**Files:**
- Modify: `public/js/components/vigenere-rack.js`
- Modify: `public/css/field-agent.css`
- Modify: `tests/frontend/vigenere-rack.test.js`
- Test: `tests/frontend/field-agent-controller.test.js`

- [ ] **Step 1: Run targeted integration regression**

Run: `node --test tests/frontend/field-agent-controller.test.js`

Expected: PASS, answer sync remains intact.

- [ ] **Step 2: Run full repository test suite**

Run: `npm test`

Expected: PASS with zero failures.

- [ ] **Step 3: Commit implementation in focused slices**

```bash
git add tests/frontend/vigenere-rack.test.js
git commit -m "test: cover guided Vigenere slot slider behavior"

git add public/js/components/vigenere-rack.js public/css/field-agent.css
git commit -m "feat: redesign Vigenere rack with guided slot slider"

git add tests/frontend/field-agent-controller.test.js
git commit -m "test: verify field agent compatibility with Vigenere redesign"
```

