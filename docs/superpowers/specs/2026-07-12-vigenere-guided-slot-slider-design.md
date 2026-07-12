# Vigenère Guided Slot Slider Redesign

Date: 2026-07-12  
Status: Approved for implementation planning

## Objective

Replace the current unstyled Vigenère button array and ASCII table with a custom interactive interface that improves clarity and speed of reasoning while preserving the existing cryptographic behavior and progression rules.

The redesign must:
- keep existing scan/length/slot/chunk-decode logic intact
- keep answer submission flow intact
- reduce mental bookkeeping by adding live slot-scoped preview
- keep puzzle difficulty in deduction, not in manual table reading

## Scope

In scope:
- `public/js/components/vigenere-rack.js` UI/render and interaction redesign
- `public/css/field-agent.css` styles for new Vigenère interface
- `tests/frontend/vigenere-rack.test.js` updates/additions for new stateful UX behavior

Out of scope:
- Server game rules
- Packet assignment lifecycle
- Spectrum lock mechanics
- Cipher math changes

## Current Baseline (to preserve logically)

Current flow:
1. Scan candidate key lengths (2..6 bounded by alpha length)
2. Choose length
3. Choose active slot
4. Guess slot key letter
5. Correct guess triggers chunk decode for positions in that slot
6. Repeat until decoded, then submit

All above logic remains authoritative.

## Target UX

## 1) Guided Slot Flow (selected approach)

Primary interaction architecture is a guided step flow:
1. Scan periods
2. Choose length
3. Select active slot
4. Move A–Z slider for live preview on active slot positions
5. Confirm letter
6. Auto-advance to next unresolved slot

This is preferred over denser analyst layouts because it keeps cognitive load focused on one decision at a time.

## 2) Key Rack with explicit slot states

The key rack is rendered as slot chips with immutable state transitions:
- `locked`: unsolved slot
- `active`: currently selected slot
- `resolved`: correct letter confirmed and slot frozen

Behavior rule approved by user: once resolved, a slot is permanently locked and cannot be edited before final submit.

## 3) Ciphertext segmentation with slot-aware highlighting

Ciphertext is rendered as per-character tokens.
- Each alphabetic character has a computed slot index (modulo chosen key length, counting alpha only).
- Active slot positions receive a shared highlight color and emphasis.
- Non-active positions remain visible but subdued.
- Non-alphabetic characters are pass-through tokens and excluded from slot modulo counting.

Highlighting is informative only; no automatic reveal from highlighting itself.

## 4) Slider console replacing ASCII table usage

The static displayed table is removed from primary interaction and replaced by:
- horizontal A–Z slider (drag and/or pointer)
- previous/next letter stepper controls
- current candidate letter label

Moving the slider computes a **live preview** for the active slot only. This preview does not commit solved state.

## 5) Confirm action and chunk decode commit

Confirming the candidate letter for active slot:
- Wrong letter: keep progress, show negative feedback, no reset
- Correct letter: run existing chunk decode for slot positions, persist decoded letters, mark slot `resolved`
- After correct commit, auto-focus the next unresolved slot if present

This keeps current “chunk decode on correct slot letter” mechanic unchanged.

## Component/Data Model

`createVigenereRack` remains the single state owner. Existing public API remains:
- `setPacket(packet, { revealed })`
- `setAnswer(answer)`
- `getAnswer()`
- `setFeedback(feedback)`
- `setRevealed(revealed)`

State extends to include:
- `resolvedSlots: boolean[]`
- `previewLetter: string`
- `previewAnswer: string`
- `slotIndexByCipherPos: number[]` (or equivalent derived mapping)

Derived data contracts:
- `decodedAnswer` remains committed truth for solved output
- `answer` remains what gets submitted
- `previewAnswer` is transient display layer only

## Accessibility and feedback

- Color is not sole signal: slot states also have textual/ARIA state markers.
- Audio cues are included via lightweight Web Audio for key transitions:
  - slot resolved
  - invalid/wrong confirmation
- If audio playback is blocked or unavailable, UI continues with visual-only feedback (graceful fallback, no errors surfaced to gameplay flow).

## Error handling and guards

- Ignore interaction when packet is hidden/unrevealed.
- Guard against invalid length/slot/letter values.
- Block confirm when no active length/slot context exists.
- Prevent mutation of resolved slots.
- Preserve non-alphabetic characters through all decode/preview paths.

No broad catch-all suppression patterns are introduced.

## Testing strategy

Update/add targeted frontend tests to cover:
1. Slot state transitions (`locked -> active -> resolved`)
2. Preview-only behavior (slider movement does not commit answer)
3. Correct confirm commits chunk decode and resolves slot
4. Wrong confirm preserves solved progress
5. Active slot highlighting mapping uses alphabetic-only offsets
6. Resolved slots remain immutable
7. Non-alphabetic characters pass through unchanged
8. Fallback rendering still exposes readable state in text-only test containers

Existing decode correctness tests remain and should continue passing unchanged in meaning.

## Acceptance criteria

1. Vigenère UI no longer relies on unstyled button dump or plain ASCII table for interaction.
2. Guided slot flow is clear, with visible rack state and active-slot-to-ciphertext mapping.
3. Slider provides real-time slot-scoped preview before commit.
4. Confirming correct letter triggers immediate chunk decode and rack update.
5. Core crypto logic and server-facing answer semantics remain unchanged.
6. Accessibility fallback works when audio is unavailable.

## Risks and mitigations

- **Risk:** UI complexity regresses maintainability.  
  **Mitigation:** keep state transitions explicit and preserve existing API boundaries.

- **Risk:** Preview and commit paths diverge.  
  **Mitigation:** isolate preview computation and keep commit path using existing reveal logic.

- **Risk:** Slot mapping bugs with punctuation.  
  **Mitigation:** retain alpha-only modulo logic and assert with punctuation test fixtures.

