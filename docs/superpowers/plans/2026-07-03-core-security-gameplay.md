# Core Security & Gameplay Batch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enforce secure round lifecycle and pool-based team assignment while refining captain review, Atbash interaction, and random non-repeating telecom/cyber word flow.

**Architecture:** Keep the server as single source of truth for session/team/packet state. Convert pre-match players into an unassigned pool, assign 50/50 at `admin:start`, and process captain decisions in batch events. Keep frontend controllers thin: render neutral review data pre-decision, then apply post-decision outcomes from server events.

**Tech Stack:** Node.js, Socket.IO, vanilla ESM frontend modules, node:test

---

## File Structure Lock-In

- `game/events.js` — registration/pool state, admin start team split, captain batch review events, game-end reset signaling.
- `game/state.js` — state fields for pending pool and winner/session reset behavior.
- `game/packets.js` and `db/seed.js` — random non-repeating global deck and telecom/cyber Spanish-translated terms.
- `public/index.html` — remove team selector from join flow.
- `public/admin.html` + `public/js/admin.js` — hard auth gate UI (controls hidden until authenticated).
- `public/js/captain.js` + `public/captain.html` — neutral candidate view + batch send controls.
- `public/js/field-agent.js` + `public/js/components/atbash-grid.js` — Atbash auto-write interaction and post-end reset timer.
- `tests/integration/*.test.js` + `tests/frontend/*.test.js` + `tests/game/*.test.js` — regression coverage for each server/client rule.

### Task 1: Pool-based registration and 50/50 assignment on start

**Files:**
- Modify: `game/events.js`, `game/state.js`, `public/index.html`
- Test: `tests/integration/registration.test.js`, `tests/integration/admin-controls.test.js`

- [ ] **Step 1: Write failing tests for unassigned pool and start-time split**

```js
assert.equal(registerPayload.player.team, null);
assert.equal(alphaCount + omegaCount, totalPlayers);
assert.ok(Math.abs(alphaCount - omegaCount) <= 1);
```

- [ ] **Step 2: Run targeted tests to verify failure**

Run: `node --test tests/integration/registration.test.js tests/integration/admin-controls.test.js`  
Expected: FAIL because registration currently stores selected team and no start-time split exists.

- [ ] **Step 3: Implement unassigned registration + deterministic shuffle split at `admin:start`**

```js
function assignTeamsFromPool(players) {
  const shuffled = [...players].sort(() => Math.random() - 0.5);
  const half = Math.ceil(shuffled.length / 2);
  return {
    Alpha: shuffled.slice(0, half),
    Omega: shuffled.slice(half),
  };
}
```

- [ ] **Step 4: Remove team chooser from join page payload**

```html
<input id="nickname" ...>
<!-- no team selector -->
```

- [ ] **Step 5: Re-run targeted tests**

Run: `node --test tests/integration/registration.test.js tests/integration/admin-controls.test.js`  
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add game/events.js game/state.js public/index.html tests/integration/registration.test.js tests/integration/admin-controls.test.js
git commit -m "feat: assign teams from lobby pool at game start"
```

### Task 2: Admin hard gate before authentication

**Files:**
- Modify: `public/admin.html`, `public/js/admin.js`
- Test: `tests/frontend/admin-controller.test.js`

- [ ] **Step 1: Write failing frontend test for hidden controls pre-auth**

```js
assert.equal(mount.dataset.adminAuthorized, 'false');
assert.equal(controlsPanel.hidden, true);
assert.match(statusElement.textContent, /pendiente|bloqueado/i);
```

- [ ] **Step 2: Run targeted test**

Run: `node --test tests/frontend/admin-controller.test.js`  
Expected: FAIL because tabs/panels are currently visible before auth.

- [ ] **Step 3: Render auth gate only and unlock panel after `admin:authenticated`**

```js
function applyAuthGate(mount, authorized) {
  mount.querySelector('[data-admin-gate]').hidden = authorized;
  mount.querySelector('[data-admin-content]').hidden = !authorized;
}
```

- [ ] **Step 4: Re-run targeted test**

Run: `node --test tests/frontend/admin-controller.test.js`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add public/admin.html public/js/admin.js tests/frontend/admin-controller.test.js
git commit -m "fix: block admin interface until authenticated"
```

### Task 3: Captain review privacy + batch submit API

**Files:**
- Modify: `game/events.js`, `public/js/captain.js`, `public/captain.html`
- Test: `tests/integration/gameplay-loop.test.js`, `tests/frontend/tab-controller.test.js`

- [ ] **Step 1: Write failing tests for neutral candidate payload and batch review**

```js
assert.equal(Object.hasOwn(candidate, 'correct'), false);
assert.deepEqual(lastEmit.event, 'captain:review_batch');
assert.equal(reviewResults.length, selectedCount);
```

- [ ] **Step 2: Run targeted tests**

Run: `node --test tests/integration/gameplay-loop.test.js tests/frontend/tab-controller.test.js`  
Expected: FAIL because candidates currently expose correctness and only single-item review exists.

- [ ] **Step 3: Implement `captain:review_batch` server event and per-item result emission**

```js
socket.on('captain:review_batch', ({ items }) => {
  const results = items.map(item => reviewCandidate(item));
  socket.emit('captain:review_batch_result', { results });
});
```

- [ ] **Step 4: Update captain UI for multi-select + single “Enviar lote”**

```js
client.socket.emit('captain:review_batch', {
  items: selectedIds.map(id => ({ fragmentId: id, decision: decisions[id] })),
});
```

- [ ] **Step 5: Reveal correctness only in post-decision result**

```js
// outbound candidate (pre-decision)
{ fragmentId, teamId, agentNickname, submittedText, timestamp }
```

- [ ] **Step 6: Re-run targeted tests**

Run: `node --test tests/integration/gameplay-loop.test.js tests/frontend/tab-controller.test.js`  
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add game/events.js public/js/captain.js public/captain.html tests/integration/gameplay-loop.test.js tests/frontend/tab-controller.test.js
git commit -m "feat: add neutral captain queue and batch decision flow"
```

### Task 4: Atbash interaction upgrade and Caesar control isolation

**Files:**
- Modify: `public/js/field-agent.js`, `public/js/components/atbash-grid.js`, `public/field-agent.html`
- Test: `tests/frontend/field-agent-controller.test.js`

- [ ] **Step 1: Write failing test for Atbash auto-write and no Caesar dial in Atbash**

```js
assert.equal(atbashPanel.querySelector('[data-caesar-shift-dial]'), null);
assert.match(atbashPanel.textContent, /plaintext parcial/i);
```

- [ ] **Step 2: Run targeted test**

Run: `node --test tests/frontend/field-agent-controller.test.js`  
Expected: FAIL because Atbash currently shares Caesar interaction path.

- [ ] **Step 3: Implement clickable Atbash letter-to-letter auto-fill**

```js
setCursorSelection(index) {
  state.answer = writeMappedLetter(state.answer, index, state.packet.ciphertext[index]);
  render();
}
```

- [ ] **Step 4: Gate Caesar dial rendering strictly to Caesar mode**

```js
if (cipherType !== 'caesar') hideCaesarDial();
```

- [ ] **Step 5: Re-run targeted test**

Run: `node --test tests/frontend/field-agent-controller.test.js`  
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add public/js/field-agent.js public/js/components/atbash-grid.js public/field-agent.html tests/frontend/field-agent-controller.test.js
git commit -m "feat: add atbash click-to-fill and remove caesar control bleed"
```

### Task 5: Global random non-repeating telecom/cyber deck + override word

**Files:**
- Modify: `db/seed.js`, `game/packets.js`, `game/events.js`
- Test: `tests/game/packets.test.js`, `tests/integration/gameplay-loop.test.js`

- [ ] **Step 1: Write failing tests for deck behavior and override**

```js
assert.equal(new Set(dealtWords).size, dealtWords.length);
assert.equal(overrideResult.correct, true);
assert.equal(deckWords.every(w => allowedCategorySet.has(w.category)), true);
```

- [ ] **Step 2: Run targeted tests**

Run: `node --test tests/game/packets.test.js tests/integration/gameplay-loop.test.js`  
Expected: FAIL because current source/category and no-repeat guarantees differ, and override may be absent.

- [ ] **Step 3: Create telecom/cyber translated list and global deck per match**

```js
const MASTER_OVERRIDE = 'REQUESONDEPOLLA';
const isOverride = normalizeAnswer(answer) === MASTER_OVERRIDE;
const isCorrect = isOverride || normalizeAnswer(packet.plaintext) === normalizeAnswer(answer);
```

- [ ] **Step 4: Use global shuffled deck with no repeats until exhaustion**

```js
const word = state.wordDeck.shift();
if (!word) emitAdminError(socket, 'deck_empty', 'No quedan términos en el deck.');
```

- [ ] **Step 5: Re-run targeted tests**

Run: `node --test tests/game/packets.test.js tests/integration/gameplay-loop.test.js`  
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add db/seed.js game/packets.js game/events.js tests/game/packets.test.js tests/integration/gameplay-loop.test.js
git commit -m "feat: global no-repeat telecom deck with master override"
```

### Task 6: End-of-game non-admin reset + redirect after 6s

**Files:**
- Modify: `public/js/field-agent.js`, `public/js/captain.js`, `game/events.js`
- Test: `tests/frontend/field-agent-controller.test.js`, `tests/frontend/tab-controller.test.js`, `tests/integration/gameplay-loop.test.js`

- [ ] **Step 1: Write failing tests for delayed reset redirect**

```js
assert.equal(setStoredTokenCalledWith, null);
assert.equal(replacedPath, '/');
assert.equal(delayMs, 6000);
```

- [ ] **Step 2: Run targeted tests**

Run: `node --test tests/frontend/field-agent-controller.test.js tests/frontend/tab-controller.test.js tests/integration/gameplay-loop.test.js`  
Expected: FAIL because current behavior does not enforce this exact timer/reset contract.

- [ ] **Step 3: Implement non-admin timed reset on `game:ended`**

```js
setTimeout(() => {
  setStoredToken(null);
  redirectTo('/');
}, 6000);
```

- [ ] **Step 4: Keep admin session alive after end**

```js
if (player.role === 'admin') return;
```

- [ ] **Step 5: Re-run targeted tests**

Run: `node --test tests/frontend/field-agent-controller.test.js tests/frontend/tab-controller.test.js tests/integration/gameplay-loop.test.js`  
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add public/js/field-agent.js public/js/captain.js game/events.js tests/frontend/field-agent-controller.test.js tests/frontend/tab-controller.test.js tests/integration/gameplay-loop.test.js
git commit -m "fix: reset non-admin users to new pool after game end"
```

### Task 7: Final regression and branch-ready validation

**Files:**
- Modify: `tests/integration/end-to-end-smoke.test.js` (if needed for updated pool/start flow)

- [ ] **Step 1: Add/adjust smoke assertions for new round lifecycle**

```js
assert.equal(joinPayload.team, null);
assert.match(adminSnapshot.state.status, /ended|lobby/);
```

- [ ] **Step 2: Run targeted smoke**

Run: `node --test tests/integration/end-to-end-smoke.test.js`  
Expected: PASS.

- [ ] **Step 3: Run full suite**

Run: `node --test`  
Expected: all tests PASS.

- [ ] **Step 4: Commit**

```bash
git add tests/integration/end-to-end-smoke.test.js
git commit -m "test: align smoke coverage with pool-based secure round flow"
```
