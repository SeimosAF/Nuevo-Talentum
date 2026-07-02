# Nuevo Talentum — Gameplay Fixes Design (2026-07-02)

## 1. Context and Goal

The current build starts matches, but core interaction quality is below playable workshop expectations. This design defines a single-pass upgrade focused on:

- Reliable agent/captain gameplay loop
- Better deciphering usability (Caesar/Atbash/Vigenère)
- Spanish (Spain) localization on frontend text
- Reduced repetition in codewords
- Correct end-of-game behavior and team-specific endings

## 2. Chosen Approach

### Recommended: Hybrid authority

Server remains source of truth for correctness; captain remains source of truth for accepting/rejecting submitted attempts.

Why:
- Preserves deterministic validation and anti-cheat behavior
- Adds captain agency and decision-making
- Matches requested “captain checks correct/incorrect” gameplay feel

## 3. Functional Requirements

### FR-1: One-try field-agent submissions

1. Field agents can submit any answer (correct or incorrect) once per assigned packet.
2. On submit, that packet immediately disappears from the field-agent active decode state.
3. Field agent waits for next assignment.
4. Server validates submitted answer in background and emits result to captain-facing flow.

### FR-2: Captain review flow

1. Captain feed receives each field-agent attempt as a reviewable item.
2. Review item includes: agent nickname, team, submitted text, and correctness flag (for captain decision support).
3. Captain can approve/reject each item.
4. Only approved items advance team brute-force progress.

### FR-3: Spectrum gate behavior

1. Cipher payload must not appear in decode helper before spectrum lock.
2. Spectrum panel includes a fake waveform visual aid that changes with slider position/lock.

### FR-4: Caesar interaction redesign

1. Do not reveal true shift value in UI.
2. Add interactive shift dial/slider.
3. Show live plaintext preview based on user-selected shift.
4. Server packet generation varies Caesar shifts across packets.

### FR-5: Atbash interaction redesign

1. Add clickable mirror-grid helper to make Atbash less static.
2. Interaction must help mapping letters bidirectionally while solving.

### FR-6: Vigenère helper upgrade

1. Add a visible Vigenère table in the field-agent view.
2. Keep existing answer input/submission flow.

### FR-7: Spanish dictionary expansion

1. Expand word pool to at least 100 non-repeating-feeling codewords.
2. Words must be Spanish-oriented (Spain localization context).

### FR-8: Frontend localization

1. Convert visible frontend text to Spanish (Spain) across:
   - Join page
   - Admin page
   - Field-agent page
   - Captain page
   - Status and interaction labels/messages

### FR-9: Correct game finish at level 3 completion

1. If a team reaches end condition at level 3 full progress, game status must become ended (no level restart loop).
2. Winner team sees celebratory ending screen.
3. Losing team sees defeat screen.
4. Admin sees ended status with winner summary.

## 4. Architecture and Data Flow Changes

### 4.1 Event model additions/adjustments

- Add/adjust captain review events:
  - `fragment:candidate` (server -> captain)
  - `captain:review_fragment` with `{ fragmentId, decision: "approve" | "reject" }` (captain -> server)
  - `captain:review_result` (server -> captain)

- Update field-agent result lifecycle:
  - On `packet:submit`, clear current packet assignment for that agent immediately
  - Send next packet later through normal assignment flow

### 4.2 State handling

- Track fragment candidates separately from approved fragments.
- Keep current progress update path, but trigger progress only after captain approval.
- Ensure level progression checks terminate game at level 3 completion.

### 4.3 UI container isolation

Component render targets must remain isolated to dedicated child nodes (not whole section containers) so controls are never removed by `textContent` re-renders.

## 5. Error Handling

- Invalid captain review decisions return explicit admin/captain error events.
- Late review on already decided candidate returns explicit “already resolved” error.
- Field-agent submission without active packet returns explicit submission error.

No silent drops.

## 6. Testing Strategy

1. **Integration gameplay loop**
   - Wrong and correct field-agent submissions both reach captain review.
   - Captain reject does not increase progress.
   - Captain approve increases progress.
2. **Frontend controller tests**
   - Field-agent packet clears after submission.
   - Caesar preview changes with dial.
   - Vigenère table renders.
3. **End-state tests**
   - Level 3 completion emits ended state and winner.
4. **Localization smoke checks**
   - Core pages include Spanish labels/messages.

## 7. Out of Scope (this pass)

- Heavy animation/VFX polish
- QR image generation redesign
- Net-new game modes
