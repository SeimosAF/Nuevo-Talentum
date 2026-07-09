# Atbash Mirrored-Alphabet Interaction Design

Date: 2026-07-09  
Scope: Field Agent Atbash cipher UI (`public/js/components/atbash-grid.js`) and frontend tests.

## Goal

Replace the current Atbash "find matching letters in the ciphertext" interaction with a mirrored-alphabet input flow:

- the top alphabet row is the only pressable row,
- each press appends the mirrored letter to the answer,
- the mirrored letter is highlighted in the bottom row,
- the answer is built letter by letter until it matches the ciphertext's alphabetic length.

This removes the big ciphertext-letter hint while keeping the puzzle tactile and easy to understand on mobile.

## Confirmed behavior

1. When an Atbash packet is revealed, the panel shows two alphabet rows:
   - top row: `A` to `Z`, pressable
   - bottom row: `Z` to `A`, static labels that mirror the top row
2. Pressing a top-row letter:
   - appends the mirrored letter to the answer (`A -> Z`, `B -> Y`, etc.)
   - highlights the pressed top letter and its mirrored bottom counterpart
   - updates the shared answer through `onAnswerChange`
3. The answer is built in order, one letter per press.
4. Input stops when the answer length reaches the ciphertext's alphabetic length.
   - If a packet ever includes non-letters, they pass through unchanged and do not require a press.
5. A clear action resets the answer and highlight state.
6. Non-Atbash behavior stays unchanged:
   - spectrum lock still gates interaction
   - the user still submits manually
   - no backend/game-event changes are required

## UX details

- The Atbash panel should explain the flow briefly:
  - press top letters,
  - watch the mirrored row light up,
  - build the plaintext letter by letter.
- The bottom row should be visually distinct but not clickable.
- The current answer should be shown as a plain text string, not a masked selection.
- Feedback should stay concise and preserve the existing waiting/locked states.

## Technical design

### Component boundaries

- `createAtbashGrid(container, { onAnswerChange })` remains the integration point.
- Internal state in `atbash-grid.js` should track:
  - `packet`
  - `revealed`
  - `feedback`
  - `answer`
  - `lastPressed`

### Public methods compatibility

Keep the current external surface used by `field-agent.js`:

- `setPacket(packet, { revealed })`
- `setAnswer(answer)`
- `getAnswer()`
- `setFeedback(feedback)`
- `setSelection()` (no-op for compatibility)
- `setRevealed(revealed)`

### Interaction methods

- `pressTopLetter(letter)` appends the mirrored character to the answer if interaction is allowed and the answer is not full.
- `clearAnswer()` resets the answer and the current highlight.
- `mirrorLetter(letter)` maps `A-Z` to the opposite letter in the alphabet.

## Data flow

1. Packet assigned -> `setPacket(...)` stores the ciphertext target and clears local interaction state.
2. User presses a top-row alphabet button -> component appends the mirrored letter to `answer`.
3. Component calls `onAnswerChange(answer)` so the shared `[data-cipher-answer]` input stays in sync.
4. The bottom row highlights the mirrored letter for the last press.
5. When the answer length reaches the ciphertext's alphabetic length, the top row disables.
6. User presses `Enviar respuesta` -> existing submit flow emits `packet:submit`.

## Error handling and state safety

- Ignore presses when packet is absent or spectrum is not locked.
- Ignore presses once the answer is complete.
- Ignore non-alphabet input.
- Keep a text-only fallback render path for test containers or environments without a real DOM.

## Testing strategy

- Update `tests/frontend/atbash-grid.test.js` to validate:
  - top-row presses append mirrored letters in order,
  - the mirrored bottom row reflects the last pressed letter,
  - the answer stops at alphabetic ciphertext length,
  - clear resets answer and highlight state,
  - `onAnswerChange` receives the built plaintext.
- Keep `tests/frontend/field-agent-controller.test.js` passing without controller changes.

## Out of scope

- Backend protocol changes.
- Changes to Caesar or Vigenère gameplay.
- Auto-submit on completion.
