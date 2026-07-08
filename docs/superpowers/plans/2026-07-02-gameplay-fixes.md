# Gameplay Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the full loop playable with captain-reviewed submissions, improved cipher UX, Spanish localization, bigger Spanish word pool, and correct game ending.

**Architecture:** Keep server validation as source of truth, but move progression trigger to captain approval. Frontend controllers remain per-role modules; cipher helpers render into dedicated containers. End-state routing remains event-driven from `game:ended`.

**Tech Stack:** Node.js, Socket.IO, vanilla ESM frontend modules, node:test

---

### Task 1: Captain review event pipeline

**Files:**
- Modify: `game/events.js`
- Test: `tests/integration/gameplay-loop.test.js`

- [ ] **Step 1: Write failing integration assertions for review flow**

```js
assert.equal(captainEvents.some(e => e.event === 'fragment:candidate'), true);
assert.equal(progressBeforeApprove, progressAfterSubmit);
```

- [ ] **Step 2: Run targeted test to verify failure**

Run: `node --test tests/integration/gameplay-loop.test.js`  
Expected: FAIL because `fragment:candidate` is not emitted and progress changes before captain approval.

- [ ] **Step 3: Implement candidate + decision events**

```js
io.to(captainRoom(packet.team)).emit('fragment:candidate', candidate);
socket.on('captain:review_fragment', payload => { /* approve/reject */ });
```

- [ ] **Step 4: Ensure only approved candidates call `applyFragment`**

```js
if (decision === 'approve') {
  const { levelUp, ended } = applyFragment(state, player.team);
}
```

- [ ] **Step 5: Re-run targeted integration test**

Run: `node --test tests/integration/gameplay-loop.test.js`  
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add game/events.js tests/integration/gameplay-loop.test.js
git commit -m "feat: add captain review pipeline for submissions"
```

### Task 2: Field-agent one-try lifecycle and packet visibility gate

**Files:**
- Modify: `game/events.js`, `public/js/field-agent.js`, `public/js/components/packet-display.js`
- Test: `tests/frontend/field-agent-controller.test.js`, `tests/integration/gameplay-loop.test.js`

- [ ] **Step 1: Write failing tests for one-try behavior**

```js
assert.equal(controller.state.currentPacket, null);
assert.match(packetPanel.textContent, /LOCK REQUIRED/i);
```

- [ ] **Step 2: Run targeted tests**

Run: `node --test tests/frontend/field-agent-controller.test.js tests/integration/gameplay-loop.test.js`  
Expected: FAIL on packet clearing and lock-gate expectations.

- [ ] **Step 3: Clear active packet immediately on submit**

```js
state.currentPacket = null;
syncAll();
```

- [ ] **Step 4: Keep packet payload hidden until spectrum lock**

```js
const payload = revealed ? packet.ciphertext : 'BLOQUEADO HASTA SINTONÍA';
```

- [ ] **Step 5: Re-run targeted tests**

Run: `node --test tests/frontend/field-agent-controller.test.js tests/integration/gameplay-loop.test.js`  
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add game/events.js public/js/field-agent.js public/js/components/packet-display.js tests/frontend/field-agent-controller.test.js tests/integration/gameplay-loop.test.js
git commit -m "fix: enforce one-try field-agent packet lifecycle"
```

### Task 3: Caesar UX redesign (hidden shift + live preview + varied shifts)

**Files:**
- Modify: `game/packets.js`, `public/field-agent.html`, `public/js/field-agent.js`, `public/js/components/caesar-wheel.js`
- Test: `tests/game/packets.test.js`, `tests/frontend/field-agent-controller.test.js`

- [ ] **Step 1: Write failing tests for variable shift and preview**

```js
assert.notEqual(packetA.cipher_key, packetB.cipher_key);
assert.match(cipherPanel.textContent, /Vista previa/i);
```

- [ ] **Step 2: Run targeted tests**

Run: `node --test tests/game/packets.test.js tests/frontend/field-agent-controller.test.js`  
Expected: FAIL.

- [ ] **Step 3: Generate Caesar shifts per packet**

```js
const shift = 1 + (seed % 25);
cipher_key: String(shift)
```

- [ ] **Step 4: Add dial + live preview UI**

```js
<input type="range" min="0" max="25" data-caesar-shift-dial>
```

- [ ] **Step 5: Re-run targeted tests**

Run: `node --test tests/game/packets.test.js tests/frontend/field-agent-controller.test.js`  
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add game/packets.js public/field-agent.html public/js/field-agent.js public/js/components/caesar-wheel.js tests/game/packets.test.js tests/frontend/field-agent-controller.test.js
git commit -m "feat: add interactive caesar dial with live preview"
```

### Task 4: Spectrum waveform visual aid

**Files:**
- Modify: `public/js/components/spectrum-analyzer.js`, `public/field-agent.html`
- Test: `tests/frontend/field-agent-controller.test.js`

- [ ] **Step 1: Write failing UI-state assertion**

```js
assert.match(missionPanel.textContent, /onda/i);
```

- [ ] **Step 2: Run targeted test**

Run: `node --test tests/frontend/field-agent-controller.test.js`  
Expected: FAIL.

- [ ] **Step 3: Render fake waveform string tied to value/lock**

```js
`Onda: ${waveformFor(state.value, state.locked)}`
```

- [ ] **Step 4: Re-run test**

Run: `node --test tests/frontend/field-agent-controller.test.js`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add public/js/components/spectrum-analyzer.js public/field-agent.html tests/frontend/field-agent-controller.test.js
git commit -m "feat: add spectrum fake waveform visual aid"
```

### Task 5: Atbash interactive mirror-grid + Vigenère table

**Files:**
- Modify: `public/js/components/atbash-grid.js`, `public/js/components/vigenere-rack.js`, `public/field-agent.html`
- Test: `tests/frontend/field-agent-controller.test.js`

- [ ] **Step 1: Add failing assertions for interactive helpers**

```js
assert.match(cipherPanel.textContent, /tabla de vigenère/i);
assert.match(cipherPanel.textContent, /rejilla espejo/i);
```

- [ ] **Step 2: Run targeted test**

Run: `node --test tests/frontend/field-agent-controller.test.js`  
Expected: FAIL.

- [ ] **Step 3: Implement helper render + interaction hooks**

```js
setSelection(letter) { state.selectedLetter = letter; render(); }
```

- [ ] **Step 4: Re-run targeted test**

Run: `node --test tests/frontend/field-agent-controller.test.js`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add public/js/components/atbash-grid.js public/js/components/vigenere-rack.js public/field-agent.html tests/frontend/field-agent-controller.test.js
git commit -m "feat: improve atbash and vigenere decipher helpers"
```

### Task 6: Spanish codeword expansion (100+)

**Files:**
- Modify: `game/events.js` (word list source if inline), or existing word source module if present
- Test: `tests/game/packets.test.js`

- [ ] **Step 1: Write failing dictionary-size assertion**

```js
assert.ok(WORD_DICTIONARY_WORDS.length >= 100);
```

- [ ] **Step 2: Run targeted test**

Run: `node --test tests/game/packets.test.js`  
Expected: FAIL if <100.

- [ ] **Step 3: Add 100+ Spanish codewords**

```js
const WORD_DICTIONARY_WORDS = ['fuego', 'tormenta', 'sombra', ...];
```

- [ ] **Step 4: Re-run targeted test**

Run: `node --test tests/game/packets.test.js`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add game/events.js tests/game/packets.test.js
git commit -m "feat: expand spanish codeword dictionary"
```

### Task 7: Spanish (Spain) frontend localization

**Files:**
- Modify: `public/index.html`, `public/admin.html`, `public/field-agent.html`, `public/captain.html`, `public/js/admin.js`, `public/js/field-agent.js`, `public/js/captain.js`, `public/js/components/*.js`
- Test: `tests/smoke/routes.test.js`, `tests/frontend/*.test.js`

- [ ] **Step 1: Add/adjust failing text assertions**

```js
assert.match(html, /Panel de operaciones/i);
```

- [ ] **Step 2: Run targeted tests**

Run: `node --test tests/smoke/routes.test.js tests/frontend/admin-controller.test.js tests/frontend/field-agent-controller.test.js tests/frontend/tab-controller.test.js`  
Expected: FAIL on old English labels.

- [ ] **Step 3: Translate visible UI text and runtime messages**

```js
feedbackEl.textContent = 'Respuesta enviada.';
```

- [ ] **Step 4: Re-run targeted tests**

Run: same command as Step 2  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add public/index.html public/admin.html public/field-agent.html public/captain.html public/js/admin.js public/js/field-agent.js public/js/captain.js public/js/components/*.js tests/smoke/routes.test.js tests/frontend/*.test.js
git commit -m "feat: localize frontend text to es-ES"
```

### Task 8: End-game correction and ending screens

**Files:**
- Modify: `game/events.js`, `public/js/field-agent.js`, `public/js/captain.js`, `public/field-agent.html`, `public/captain.html`
- Test: `tests/game/state.test.js`, `tests/integration/gameplay-loop.test.js`, `tests/frontend/field-agent-controller.test.js`, `tests/frontend/tab-controller.test.js`

- [ ] **Step 1: Add failing tests for level-3 completion end-state**

```js
assert.equal(state.status, 'ended');
assert.match(captainScreen.textContent, /derrota|victoria/i);
```

- [ ] **Step 2: Run targeted tests**

Run: `node --test tests/game/state.test.js tests/integration/gameplay-loop.test.js tests/frontend/field-agent-controller.test.js tests/frontend/tab-controller.test.js`  
Expected: FAIL if loop still restarts or no ending UI.

- [ ] **Step 3: Ensure ended state emits team-specific ending view**

```js
mount.dataset.endResult = payload.winnerTeam === player.team ? 'win' : 'lose';
```

- [ ] **Step 4: Re-run targeted tests**

Run: same command as Step 2  
Expected: PASS.

- [ ] **Step 5: Run full regression**

Run: `node --test`  
Expected: all tests PASS.

- [ ] **Step 6: Commit**

```bash
git add game/events.js public/js/field-agent.js public/js/captain.js public/field-agent.html public/captain.html tests/game/state.test.js tests/integration/gameplay-loop.test.js tests/frontend/field-agent-controller.test.js tests/frontend/tab-controller.test.js
git commit -m "fix: end game correctly at level 3 and show team endings"
```
