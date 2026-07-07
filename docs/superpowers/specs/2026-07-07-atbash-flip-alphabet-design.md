# Atbash Flip-Alphabet Interaction Design

Date: 2026-07-07  
Scope: Field Agent Atbash cipher UI (`public/js/components/atbash-grid.js`) and related frontend tests.

## Goal

Make Atbash less trivial and more interactive by requiring the player to build the encrypted word manually from a full alphabet keypad, then decode it by flipping the alphabet.

## Confirmed behavior

1. Player receives an Atbash packet and sees its ciphertext after spectrum lock.
2. The Atbash panel shows:
   - Full alphabet buttons (`A` to `Z`) as pressable controls.
   - Current encrypted selection the player is building.
   - A flip action button.
3. Player presses alphabet letters to build an encrypted guess:
   - Free entry matcher mode: any letter can be pressed at any time.
   - Wrong letters are ignored; selection is not reset.
   - Repeated letters are allowed.
4. Flip remains disabled until selection length equals ciphertext length.
5. On flip:
   - Mirror mapping is applied to each selected encrypted letter (`A<->Z`, `B<->Y`, ...).
   - Decoded plaintext is generated and pushed through `onAnswerChange`.
   - Existing answer input auto-fills with decoded plaintext.
6. Submission behavior remains unchanged:
   - Player still submits manually with `Enviar respuesta`.
   - No socket protocol or backend validation changes.

## UX details

- Header copy explains the mini-game sequence: build encrypted word first, then flip to decode.
- Keep feedback text concise:
  - Waiting/locked states.
  - Build progress (`n/target`).
  - Decoded result preview after flip.
- Provide a clear action to reset current selection.

## Technical design

### Component boundaries

- `createAtbashGrid(container, { onAnswerChange })` remains the integration point.
- Internal state in `atbash-grid.js`:
  - `packet`
  - `revealed`
  - `feedback`
  - `encryptedSelection`
  - `decodedAnswer`

### Public methods compatibility

Keep existing external surface used by `field-agent.js`:

- `setPacket(packet, { revealed })`
- `setAnswer(answer)`
- `getAnswer()`
- `setFeedback(feedback)`
- `setSelection()` (remains no-op for interface compatibility)
- `setRevealed(revealed)`

### Interaction methods (internal)

- `appendEncryptedLetter(letter)` adds one selected letter (if revealed and below target length).
- `clearSelection()` resets `encryptedSelection` and `decodedAnswer`.
- `flipToDecode()` maps `encryptedSelection` through Atbash mirror and updates answer.

## Data flow

1. Packet assigned -> `setPacket(...)` updates ciphertext target and clears local selection.
2. User presses alphabet buttons -> component updates `encryptedSelection` only.
3. User presses flip -> component computes decoded plaintext and calls `onAnswerChange(decoded)`.
4. Field agent controller receives callback and mirrors decoded value to `[data-cipher-answer]`.
5. User presses `Enviar respuesta` -> existing submit flow emits `packet:submit`.

## Error handling and state safety

- Ignore clicks when packet is absent or cipher is not revealed.
- Ignore alphabet clicks when target length is already reached.
- Ignore flip action until selection length matches ciphertext length.
- Preserve component rendering in text-only fallback mode for non-DOM-like test containers.

## Testing strategy

- Update `tests/frontend/atbash-grid.test.js` to validate:
  - Alphabet clicks build encrypted selection.
  - Length gate for flip button behavior.
  - Flip converts encrypted selection into decoded plaintext.
  - `onAnswerChange` receives decoded output.
  - Clear action resets selection and answer.
- Keep `tests/frontend/field-agent-controller.test.js` passing without contract changes.

## Out of scope

- Backend/game-event protocol changes.
- Changes to Caesar/Vigenere gameplay.
- Auto-submit on flip.
