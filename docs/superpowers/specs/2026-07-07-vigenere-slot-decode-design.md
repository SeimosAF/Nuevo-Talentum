# Vigenère Slot-Decode Interaction Design

Date: 2026-07-07  
Scope: Field Agent Vigenère cipher UI (`public/js/components/vigenere-rack.js`) and related frontend tests.

## Goal

Make Vigenère interactive without making it tedious by hiding the key length, letting the player discover it quickly, and decoding the word in slot-sized chunks instead of letter-by-letter.

## Confirmed behavior

1. The player receives a Vigenère packet and sees the ciphertext after spectrum lock.
2. The component does **not** ask the player to read a full tabula recta or decode every character manually.
3. The player performs a quick **period scan** to narrow the hidden keyword length to a few candidates.
4. The player chooses one candidate length and the UI splits the ciphertext into repeating key slots.
5. The player selects a slot and enters one key-letter guess for that slot.
6. A correct slot guess instantly decodes **every ciphertext character** that maps to that slot.
7. Solved slots stay locked; the player can move to the next slot without redoing solved work.
8. Wrong slot guesses do not wipe other progress.
9. When all slots are solved, the answer field contains the full plaintext and the player submits manually.

## UX / interaction model

The puzzle has three stages:

### 1. Discover period

- Show a compact period scan control.
- Return a short list of likely key lengths instead of a raw frequency-analysis wall.
- The player picks one length to continue.

### 2. Solve slots

- Show one editor per key slot.
- Only one slot is active at a time.
- Entering a correct key letter for that slot reveals all matching ciphertext positions at once.
- The plaintext preview updates immediately after each successful slot solve.

### 3. Finish

- Once all slots are solved, the full plaintext is filled into the shared answer field.
- Submission remains manual through the existing field-agent form.

## Technical design

### Component boundary

`createVigenereRack(container)` remains the only Vigenère UI component.

### Internal state

The component tracks:

- `packet`
- `revealed`
- `feedback`
- `candidateLengths`
- `chosenLength`
- `activeSlotIndex`
- `slotGuesses`
- `decodedMask`
- `decodedAnswer`

### Internal actions

- `scanPeriod()` computes the short candidate-length list.
- `chooseLength(length)` locks the current period and rebuilds slot state.
- `selectSlot(index)` switches the active slot.
- `setSlotGuess(letter)` applies a guess for the active slot.
- `clearSlot(index)` removes one slot guess without clearing others.

### Data flow

1. Packet arrives -> component stores ciphertext and resets slot state.
2. Player scans period -> component exposes a short candidate list.
3. Player chooses length -> component builds slot editors.
4. Player fills a slot -> component decodes all matching ciphertext positions.
5. Field-agent controller receives the decoded plaintext through the existing answer-binding path.
6. Player repeats until all slots are solved, then submits manually.

## Error handling and state safety

- If the player changes the chosen length, clear only the Vigenère working state for that packet and rebuild the slot grid.
- If a slot guess is wrong, keep the slot unsolved and let the player retry immediately.
- Solved slots remain locked.
- Selecting a different slot must not clear already solved slots or the decoded preview.
- On a new packet, clear the current candidate lengths, chosen length, slot guesses, and decoded state.

## Testing strategy

- Update or add frontend tests to cover:
  - candidate length discovery
  - choosing a period
  - one correct slot revealing multiple plaintext positions
  - wrong slot guesses not wiping progress
  - reset when a new packet arrives
- Keep the field-agent controller contract unchanged so existing packet submission behavior still works.

## Out of scope

- Auto-submit on solve.
- A full tabula recta lookup workflow.
- Visual polish that does not change the puzzle mechanics.
