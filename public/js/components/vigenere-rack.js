function normalizeAnswer(answer) {
  return typeof answer === 'string' ? answer.trim() : '';
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const MAX_LIKELY_KEY_LENGTH = 6;
const LAST_ALPHABET_INDEX = ALPHABET.length - 1;

function buildVigenereTable() {
  return [...ALPHABET].map((rowLetter, rowIndex) => (
    `${rowLetter} | ${ALPHABET.slice(rowIndex)}${ALPHABET.slice(0, rowIndex)}`
  )).join('\n');
}

const VIGENERE_TABLE = buildVigenereTable();

function repeatKeyword(keyword, length) {
  if (!keyword) {
    return ''.padEnd(length, '.');
  }

  let repeated = '';
  while (repeated.length < length) {
    repeated += keyword;
  }
  return repeated.slice(0, length).toUpperCase();
}

function normalizeGuess(guess) {
  const letter = String(guess ?? '').trim().toUpperCase().slice(0, 1);
  return ALPHABET.includes(letter) ? letter : '';
}

function isAlphabeticChar(value) {
  return ALPHABET.includes(String(value ?? '').toUpperCase());
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function decryptChar(cipherChar, keyChar) {
  const cipherIndex = ALPHABET.indexOf(String(cipherChar ?? '').toUpperCase());
  const keyIndex = ALPHABET.indexOf(String(keyChar ?? '').toUpperCase());
  if (cipherIndex === -1 || keyIndex === -1) {
    return String(cipherChar ?? '');
  }

  return ALPHABET[(cipherIndex - keyIndex + ALPHABET.length) % ALPHABET.length];
}

function letterToAlphabetIndex(letter) {
  return ALPHABET.indexOf(normalizeGuess(letter));
}

function alphabetIndexToLetter(index) {
  const numeric = Number(index);
  if (!Number.isInteger(numeric)) {
    return '';
  }
  const wrapped = ((numeric % ALPHABET.length) + ALPHABET.length) % ALPHABET.length;
  return ALPHABET[wrapped];
}

function buildDecodedMask(ciphertext) {
  return [...String(ciphertext ?? '')].map(char => (isAlphabeticChar(char) ? false : true));
}

function buildDecodedAnswer(ciphertext) {
  return [...String(ciphertext ?? '')].map(char => (isAlphabeticChar(char) ? '.' : char)).join('');
}

function buildMaskedCiphertext(ciphertext) {
  return [...String(ciphertext ?? '')].map(() => '•').join('');
}

function candidateLengthsFor(ciphertext) {
  const length = [...String(ciphertext ?? '')].filter(char => isAlphabeticChar(char)).length;
  if (length < 2) {
    return [];
  }

  const max = Math.min(length, MAX_LIKELY_KEY_LENGTH);
  const candidates = [];
  for (let size = 2; size <= max; size += 1) {
    candidates.push(size);
  }
  return candidates;
}

function createAudioCuePlayer() {
  const AudioContextCtor = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  let disabled = false;
  let context = null;

  function getContext() {
    if (disabled) {
      return null;
    }

    if (context) {
      return context;
    }

    if (typeof AudioContextCtor !== 'function') {
      disabled = true;
      return null;
    }

    try {
      context = new AudioContextCtor();
      return context;
    } catch {
      disabled = true;
      return null;
    }
  }

  function playTone({ frequency, duration, type, gain }) {
    const audioContext = getContext();
    if (!audioContext) {
      return;
    }

    try {
      if (audioContext.state === 'suspended' && typeof audioContext.resume === 'function') {
        const resumeResult = audioContext.resume();
        if (resumeResult && typeof resumeResult.catch === 'function') {
          resumeResult.catch(() => {
            disabled = true;
          });
        }
      }

      if (typeof audioContext.createOscillator !== 'function' || typeof audioContext.createGain !== 'function') {
        disabled = true;
        return;
      }

      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();
      const startTime = audioContext.currentTime ?? 0;
      const endTime = startTime + duration;

      oscillator.type = type;
      oscillator.frequency.value = frequency;
      gainNode.gain.value = gain;
      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);

      if (typeof gainNode.gain.setValueAtTime === 'function') {
        gainNode.gain.setValueAtTime(gain, startTime);
      }
      if (typeof gainNode.gain.exponentialRampToValueAtTime === 'function') {
        gainNode.gain.exponentialRampToValueAtTime(0.0001, endTime);
      }

      if (typeof oscillator.start === 'function') {
        oscillator.start(startTime);
      }
      if (typeof oscillator.stop === 'function') {
        oscillator.stop(endTime);
      }

      if (typeof oscillator.disconnect === 'function' && typeof gainNode.disconnect === 'function') {
        oscillator.onended = () => {
          try {
            oscillator.disconnect();
            gainNode.disconnect();
          } catch {
            // Ignore teardown failures; cues should never break gameplay.
          }
        };
      }
    } catch {
      disabled = true;
    }
  }

  return {
    success() {
      playTone({ frequency: 659.25, duration: 0.08, type: 'sine', gain: 0.04 });
    },
    error() {
      playTone({ frequency: 196, duration: 0.12, type: 'triangle', gain: 0.05 });
    },
  };
}

export function createVigenereRack(container, { onAnswerChange } = {}) {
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
    previewLetter: '',
    previewAnswer: '',
    decodedMask: [],
    decodedAnswer: '',
  };
  let interactionBound = false;
  const audioCue = createAudioCuePlayer();

  function notifyAnswerChange() {
    if (typeof onAnswerChange === 'function') {
      onAnswerChange(state.answer);
    }
  }

  function ciphertextText() {
    return String(state.packet?.ciphertext ?? '');
  }

  function keyText() {
    return String(state.packet?.cipher_key ?? '').toUpperCase();
  }

  function canInteract() {
    return Boolean(state.packet) && state.revealed;
  }

  function slotIndexForCipherChar(cipherIndex) {
    if (!state.chosenLength || !Number.isInteger(cipherIndex) || cipherIndex < 0) {
      return null;
    }

    const ciphertext = [...ciphertextText()];
    if (cipherIndex >= ciphertext.length || !isAlphabeticChar(ciphertext[cipherIndex])) {
      return null;
    }

    let alphabeticOffset = 0;
    for (let index = 0; index <= cipherIndex; index += 1) {
      if (!isAlphabeticChar(ciphertext[index])) {
        continue;
      }
      if (index === cipherIndex) {
        return alphabeticOffset % state.chosenLength;
      }
      alphabeticOffset += 1;
    }

    return null;
  }

  function computePreviewAnswer(previewLetter) {
    const guess = normalizeGuess(previewLetter);
    if (!guess || !state.chosenLength || state.resolvedSlots[state.activeSlot]) {
      return state.decodedAnswer;
    }

    const ciphertext = [...ciphertextText()];
    const preview = [...state.decodedAnswer];
    for (let index = 0; index < ciphertext.length; index += 1) {
      if (slotIndexForCipherChar(index) !== state.activeSlot || state.decodedMask[index]) {
        continue;
      }
      preview[index] = decryptChar(ciphertext[index], guess);
    }

    return preview.join('');
  }

  function findNextUnresolvedSlot(currentSlot) {
    if (!state.chosenLength || !state.resolvedSlots.length) {
      return 0;
    }

    for (let offset = 1; offset <= state.chosenLength; offset += 1) {
      const candidate = (currentSlot + offset) % state.chosenLength;
      if (!state.resolvedSlots[candidate]) {
        return candidate;
      }
    }

    return currentSlot;
  }

  function resetSlotState() {
    state.candidateLengths = [];
    state.chosenLength = null;
    state.activeSlot = 0;
    state.slotGuesses = [];
    state.resolvedSlots = [];
    state.previewLetter = '';
    state.previewAnswer = '';
    state.decodedMask = buildDecodedMask(ciphertextText());
    state.decodedAnswer = buildDecodedAnswer(ciphertextText());
    state.answer = '';
    notifyAnswerChange();
  }

  function syncDecodedFromAnswer(answerText = state.answer) {
    const ciphertext = [...ciphertextText()];
    const normalized = [...normalizeAnswer(answerText)];
    const decodedChars = [...buildDecodedAnswer(ciphertextText())];

    for (let index = 0; index < decodedChars.length; index += 1) {
      if (!isAlphabeticChar(ciphertext[index])) {
        continue;
      }

      const candidate = normalized[index] ?? '.';
      decodedChars[index] = isAlphabeticChar(candidate) ? String(candidate).toUpperCase() : '.';
    }

    state.decodedAnswer = decodedChars.join('');
    state.decodedMask = decodedChars.map((char, index) => (
      !isAlphabeticChar(ciphertext[index]) || char !== '.'
    ));
    state.previewAnswer = state.previewLetter ? computePreviewAnswer(state.previewLetter) : state.decodedAnswer;
  }

  function scanPeriods() {
    if (!canInteract()) {
      return false;
    }

    state.candidateLengths = candidateLengthsFor(ciphertextText());
    if (!state.candidateLengths.includes(state.chosenLength)) {
      state.chosenLength = null;
      state.activeSlot = 0;
      state.slotGuesses = [];
      state.resolvedSlots = [];
      state.previewLetter = '';
      state.previewAnswer = '';
      state.decodedMask = buildDecodedMask(ciphertextText());
      state.decodedAnswer = buildDecodedAnswer(ciphertextText());
      state.answer = '';
      notifyAnswerChange();
    }

    return true;
  }

  function chooseLength(length) {
    const nextLength = Number(length);
    if (!Number.isInteger(nextLength) || !state.candidateLengths.includes(nextLength)) {
      return false;
    }

    state.chosenLength = nextLength;
    state.activeSlot = 0;
    state.slotGuesses = Array.from({ length: nextLength }, () => '');
    state.resolvedSlots = Array.from({ length: nextLength }, () => false);
    state.previewLetter = '';
    state.decodedMask = buildDecodedMask(ciphertextText());
    state.decodedAnswer = buildDecodedAnswer(ciphertextText());
    state.previewAnswer = state.decodedAnswer;
    state.answer = state.decodedAnswer;
    notifyAnswerChange();
    return true;
  }

  function chooseSlot(slotIndex) {
    const nextSlot = Number(slotIndex);
    if (!Number.isInteger(nextSlot) || !state.chosenLength || nextSlot < 0 || nextSlot >= state.chosenLength) {
      return false;
    }

    state.activeSlot = nextSlot;
    state.previewLetter = '';
    state.previewAnswer = state.decodedAnswer;
    return true;
  }

  function activePreviewLetter() {
    const fromPreview = normalizeGuess(state.previewLetter);
    if (fromPreview) {
      return fromPreview;
    }

    const fromGuess = normalizeGuess(state.slotGuesses[state.activeSlot]);
    if (fromGuess) {
      return fromGuess;
    }

    return 'A';
  }

  function activePreviewIndex() {
    return Math.max(letterToAlphabetIndex(activePreviewLetter()), 0);
  }

  function setPreviewLetter(letter) {
    if (!canInteract() || !state.chosenLength || state.resolvedSlots[state.activeSlot]) {
      return false;
    }

    const guess = normalizeGuess(letter);
    if (!guess) {
      return false;
    }

    state.previewLetter = guess;
    state.previewAnswer = computePreviewAnswer(guess);
    return true;
  }

  function revealSlot(slotIndex, keyLetter) {
    const ciphertext = [...ciphertextText()];
    const decoded = [...state.decodedAnswer];
    for (let index = 0; index < ciphertext.length; index += 1) {
      if (slotIndexForCipherChar(index) !== slotIndex || state.decodedMask[index]) {
        continue;
      }

      decoded[index] = decryptChar(ciphertext[index], keyLetter);
      state.decodedMask[index] = true;
    }

    state.decodedAnswer = decoded.join('');
    state.answer = state.decodedAnswer;
    state.previewAnswer = state.decodedAnswer;
    notifyAnswerChange();
    audioCue.success();
  }

  function guessSlotKey(letterGuess) {
    if (!canInteract() || !state.chosenLength) {
      return false;
    }

    const guess = normalizeGuess(letterGuess);
    if (!guess) {
      return false;
    }

    const slot = state.activeSlot;
    if (state.resolvedSlots[slot]) {
      return false;
    }

    const expected = keyText()[slot] ?? '';
    if (guess !== expected) {
      state.feedback = 'Esa letra no encaja en este slot. Prueba otra.';
      audioCue.error();
      return false;
    }

    state.feedback = '';
    revealSlot(slot, guess);
    state.slotGuesses[slot] = guess;
    state.resolvedSlots[slot] = true;
    state.previewLetter = '';
    state.activeSlot = findNextUnresolvedSlot(slot);
    return true;
  }

  function stepPreviewLetter(delta) {
    if (!canInteract() || !state.chosenLength || state.resolvedSlots[state.activeSlot]) {
      return false;
    }

    const shift = Number(delta);
    if (!Number.isInteger(shift)) {
      return false;
    }

    const nextIndex = activePreviewIndex() + shift;
    return setPreviewLetter(alphabetIndexToLetter(nextIndex));
  }

  function confirmPreviewLetter() {
    if (!canInteract() || !state.chosenLength || state.resolvedSlots[state.activeSlot]) {
      return false;
    }

    const letter = normalizeGuess(state.previewLetter) || activePreviewLetter();
    return guessSlotKey(letter);
  }

  function bindInteractions() {
    if (interactionBound || !container || typeof container.addEventListener !== 'function') {
      return;
    }

    container.addEventListener('click', (event) => {
      if (event.target.closest('[data-vigenere-scan]')) {
        scanPeriods();
        render();
        return;
      }

      const lengthButton = event.target.closest('[data-vigenere-length]');
      if (lengthButton) {
        chooseLength(lengthButton.dataset.vigenereLength);
        render();
        return;
      }

      const slotButton = event.target.closest('[data-vigenere-slot]');
      if (slotButton) {
        chooseSlot(slotButton.dataset.vigenereSlot);
        render();
        return;
      }

      const sliderButton = event.target.closest('[data-vigenere-slider]');
      if (sliderButton) {
        setPreviewLetter(sliderButton.dataset.vigenereSlider);
        render();
        return;
      }

      const stepButton = event.target.closest('[data-vigenere-step]');
      if (stepButton) {
        stepPreviewLetter(stepButton.dataset.vigenereStep);
        render();
        return;
      }

      if (event.target.closest('[data-vigenere-confirm]')) {
        confirmPreviewLetter();
        render();
        return;
      }

      const guessButton = event.target.closest('[data-vigenere-guess]');
      if (guessButton) {
        guessSlotKey(guessButton.dataset.vigenereGuess);
        render();
      }
    });

    container.addEventListener('input', (event) => {
      const rangeInput = event.target.closest('[data-vigenere-range]');
      if (!rangeInput) {
        return;
      }
      setPreviewLetter(alphabetIndexToLetter(rangeInput.value));
      render();
    });

    interactionBound = true;
  }

  function render() {
    if (!container) {
      return;
    }

    const rawCiphertext = ciphertextText();
    const ciphertext = state.revealed ? rawCiphertext : 'BLOQUEADO HASTA SINTONIZAR';
    const renderedCiphertext = state.revealed ? rawCiphertext : buildMaskedCiphertext(rawCiphertext);
    const keyword = String(state.packet?.cipher_key ?? '').toUpperCase();
    container.dataset.component = 'vigenere-rack';
    const selectedLength = state.chosenLength ?? '-';
    const activeSlotLabel = state.chosenLength ? `Slot ${state.activeSlot + 1}` : 'Slot -';
    const feedbackLine = state.feedback ? `Estado: ${state.feedback}` : 'Estado: esperando envío';
    const escapedCiphertext = escapeHtml(ciphertext || 'esperando paquete');
    const escapedKeywordRack = escapeHtml(repeatKeyword(keyword, Math.max((state.packet?.ciphertext ?? '').length, 1)));
    const escapedSelectedLength = escapeHtml(selectedLength);
    const escapedActiveSlotLabel = escapeHtml(activeSlotLabel);
    const escapedAnswer = escapeHtml(state.answer || '...');
    const escapedPreview = escapeHtml(state.previewAnswer || state.decodedAnswer || '...');
    const escapedFeedbackLine = escapeHtml(feedbackLine);
    const summary = [
      'Soporte Vigenère',
      `Texto cifrado: ${ciphertext || 'esperando paquete'}`,
      `Regleta de clave: ${repeatKeyword(keyword, Math.max((state.packet?.ciphertext ?? '').length, 1))}`,
      `Longitudes candidatas: ${state.candidateLengths.join(', ') || 'sin escanear'}`,
      `Longitud activa: ${selectedLength}`,
      activeSlotLabel,
      'Tabla de Vigenère:',
      VIGENERE_TABLE,
      `Respuesta: ${state.answer || '...'}`,
      `Previsualización: ${state.previewAnswer || state.decodedAnswer || '...'}`,
      state.feedback ? `Estado: ${state.feedback}` : 'Estado: esperando envío',
    ].join('\n');
    container.textContent = summary;

    if (typeof container.innerHTML === 'string' && typeof container.addEventListener === 'function') {
      const lengthControls = state.candidateLengths.map(length => (
        `<button type="button" data-vigenere-length="${length}" ${!canInteract() ? 'disabled' : ''}>${length}</button>`
      )).join('');
      const slotControls = state.chosenLength
        ? Array.from({ length: state.chosenLength }, (_, slot) => (
          `<button type="button" data-vigenere-slot="${slot}" data-state="${state.resolvedSlots[slot] ? 'resolved' : (slot === state.activeSlot ? 'active' : 'pending')}" ${slot === state.activeSlot ? 'aria-current="true"' : ''}>Slot ${slot + 1}</button>`
        )).join('')
        : '';
      const sliderControls = [...ALPHABET].map(letter => (
        `<button type="button" data-vigenere-slider="${letter}" ${!state.chosenLength || !canInteract() || state.resolvedSlots[state.activeSlot] ? 'disabled' : ''}>${letter}</button>`
      )).join('');
      const guessControls = [...ALPHABET].map(letter => (
        `<button type="button" data-vigenere-guess="${letter}" ${!state.chosenLength || !canInteract() || state.resolvedSlots[state.activeSlot] ? 'disabled' : ''}>${letter}</button>`
      )).join('');
      const ciphertextChars = [...String(renderedCiphertext ?? '')].map((char, index) => {
        const slot = slotIndexForCipherChar(index);
        const isActive = slot !== null && slot === state.activeSlot;
        const slotGroup = slot === null ? 'none' : `slot-${slot}`;
        return `<span data-vigenere-char-index="${index}" data-slot-group="${slotGroup}" data-slot-active="${isActive ? 'true' : 'false'}">${escapeHtml(char)}</span>`;
      }).join('');
      const previewActive = Boolean(state.previewLetter && state.previewAnswer !== state.decodedAnswer);
      const previewIndex = activePreviewIndex();
      const resolvedCount = state.resolvedSlots.filter(Boolean).length;
      const controlsDisabled = !state.chosenLength || !canInteract() || state.resolvedSlots[state.activeSlot];

      container.innerHTML = `
        <p><strong>Soporte Vigenère</strong></p>
        <p>Texto cifrado: ${escapedCiphertext}</p>
        <section data-vigenere-ciphertext-track data-active-slot="${state.chosenLength ? state.activeSlot : -1}" data-active-length="${state.chosenLength ?? 0}">
          <div data-vigenere-ciphertext>${ciphertextChars || '<span data-vigenere-char-index="-1" data-slot-group="none" data-slot-active="false">sin texto</span>'}</div>
        </section>
        <section data-vigenere-key-rack data-active-slot="${state.chosenLength ? state.activeSlot : -1}" data-active-length="${state.chosenLength ?? 0}" data-resolved-slots="${resolvedCount}">
          <p>Regleta de clave: ${escapedKeywordRack}</p>
          <p>Longitud activa: ${escapedSelectedLength}</p>
          <p>${escapedActiveSlotLabel}</p>
          <div data-vigenere-slots>${slotControls || '<span>Selecciona una longitud.</span>'}</div>
        </section>
        <button type="button" data-vigenere-scan ${!canInteract() ? 'disabled' : ''}>Escanear periodos</button>
        <div data-vigenere-candidates>${lengthControls || '<span>Sin candidatos todavía</span>'}</div>
        <section data-vigenere-slider-console data-active-slot="${state.chosenLength ? state.activeSlot : -1}" data-preview-index="${previewIndex}">
          <button type="button" data-vigenere-step="-1" ${controlsDisabled ? 'disabled' : ''}>◀</button>
          <input type="range" min="0" max="${LAST_ALPHABET_INDEX}" step="1" value="${previewIndex}" data-vigenere-range ${controlsDisabled ? 'disabled' : ''} />
          <button type="button" data-vigenere-step="1" ${controlsDisabled ? 'disabled' : ''}>▶</button>
          <button type="button" data-vigenere-confirm ${controlsDisabled ? 'disabled' : ''}>Confirmar</button>
          <div data-vigenere-slider-rack>${sliderControls}</div>
          <div data-vigenere-guesses>${guessControls}</div>
        </section>
        <p>Respuesta: ${escapedAnswer}</p>
        <p data-vigenere-preview="${previewActive ? 'true' : 'false'}" data-preview-active="${previewActive ? 'true' : 'false'}">Previsualización: ${escapedPreview}</p>
        <p>${escapedFeedbackLine}</p>
      `;
    }
  }

  bindInteractions();
  render();

  return {
    setPacket(packet, { revealed = false } = {}) {
      const previousPacketId = state.packet?.id ?? null;
      const nextPacketId = packet?.id ?? null;
      const changedPacket = previousPacketId !== nextPacketId;
      const nextRevealed = Boolean(revealed);
      const wasRevealed = state.revealed;

      state.packet = packet;
      state.revealed = nextRevealed;
      if (changedPacket) {
        state.feedback = '';
        resetSlotState();
      } else if (wasRevealed && !nextRevealed) {
        state.feedback = '';
        resetSlotState();
      }
      render();
    },
    setAnswer(answer) {
      state.answer = normalizeAnswer(answer);
      syncDecodedFromAnswer(state.answer);
      notifyAnswerChange();
      render();
    },
    getAnswer() {
      return state.answer;
    },
    setFeedback(feedback) {
      state.feedback = feedback ?? '';
      render();
    },
    setRevealed(revealed) {
      const nextRevealed = Boolean(revealed);
      const wasRevealed = state.revealed;
      state.revealed = nextRevealed;
      if (wasRevealed && !nextRevealed) {
        state.feedback = '';
        resetSlotState();
      }
      render();
    },
  };
}
