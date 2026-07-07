function normalizeAnswer(answer) {
  return typeof answer === 'string' ? answer.trim() : '';
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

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

function decryptChar(cipherChar, keyChar) {
  const cipherIndex = ALPHABET.indexOf(String(cipherChar ?? '').toUpperCase());
  const keyIndex = ALPHABET.indexOf(String(keyChar ?? '').toUpperCase());
  if (cipherIndex === -1 || keyIndex === -1) {
    return String(cipherChar ?? '');
  }

  return ALPHABET[(cipherIndex - keyIndex + ALPHABET.length) % ALPHABET.length];
}

function buildDecodedMask(ciphertext) {
  return [...String(ciphertext ?? '')].map(char => ALPHABET.includes(String(char).toUpperCase()) ? false : true);
}

function buildDecodedAnswer(ciphertext) {
  return [...String(ciphertext ?? '')].map(char => (ALPHABET.includes(String(char).toUpperCase()) ? '.' : char)).join('');
}

function candidateLengthsFor(ciphertext) {
  const length = [...String(ciphertext ?? '')].length;
  if (length < 2) {
    return [];
  }

  const max = Math.min(length, 12);
  const candidates = [];
  for (let size = 2; size <= max; size += 1) {
    candidates.push(size);
  }
  return candidates;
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
    decodedMask: [],
    decodedAnswer: '',
  };
  let interactionBound = false;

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

  function resetSlotState() {
    state.candidateLengths = [];
    state.chosenLength = null;
    state.activeSlot = 0;
    state.slotGuesses = [];
    state.decodedMask = buildDecodedMask(ciphertextText());
    state.decodedAnswer = buildDecodedAnswer(ciphertextText());
    state.answer = '';
    notifyAnswerChange();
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
    state.decodedMask = buildDecodedMask(ciphertextText());
    state.decodedAnswer = buildDecodedAnswer(ciphertextText());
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
    return true;
  }

  function revealSlot(slotIndex, keyLetter) {
    const ciphertext = [...ciphertextText()];
    const decoded = [...state.decodedAnswer];
    for (let index = 0; index < ciphertext.length; index += 1) {
      if ((index % state.chosenLength) !== slotIndex) {
        continue;
      }

      if (state.decodedMask[index]) {
        continue;
      }

      decoded[index] = decryptChar(ciphertext[index], keyLetter);
      state.decodedMask[index] = true;
    }

    state.decodedAnswer = decoded.join('');
    state.answer = state.decodedAnswer;
    notifyAnswerChange();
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
    state.slotGuesses[slot] = guess;
    const expected = keyText()[slot] ?? '';
    if (guess !== expected) {
      return false;
    }

    revealSlot(slot, guess);
    return true;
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

      const guessButton = event.target.closest('[data-vigenere-guess]');
      if (guessButton) {
        guessSlotKey(guessButton.dataset.vigenereGuess);
        render();
      }
    });

    interactionBound = true;
  }

  function render() {
    if (!container) {
      return;
    }

    const ciphertext = state.revealed
      ? (state.packet?.ciphertext ?? '')
      : 'BLOQUEADO HASTA SINTONIZAR';
    const keyword = String(state.packet?.cipher_key ?? '').toUpperCase();
    container.dataset.component = 'vigenere-rack';
    const selectedLength = state.chosenLength ?? '-';
    const activeSlotLabel = state.chosenLength ? `Slot ${state.activeSlot + 1}` : 'Slot -';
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
      state.feedback ? `Estado: ${state.feedback}` : 'Estado: esperando envío',
    ].join('\n');
    container.textContent = summary;

    if (typeof container.innerHTML === 'string' && typeof container.addEventListener === 'function') {
      const lengthControls = state.candidateLengths.map(length => (
        `<button type="button" data-vigenere-length="${length}" ${!canInteract() ? 'disabled' : ''}>${length}</button>`
      )).join('');
      const slotControls = state.chosenLength
        ? Array.from({ length: state.chosenLength }, (_, slot) => (
          `<button type="button" data-vigenere-slot="${slot}" ${slot === state.activeSlot ? 'aria-current="true"' : ''}>Slot ${slot + 1}</button>`
        )).join('')
        : '';
      const guessControls = [...ALPHABET].map(letter => (
        `<button type="button" data-vigenere-guess="${letter}" ${!state.chosenLength || !canInteract() ? 'disabled' : ''}>${letter}</button>`
      )).join('');

      container.innerHTML = `
        <p><strong>Soporte Vigenère</strong></p>
        <p>Texto cifrado: ${ciphertext || 'esperando paquete'}</p>
        <p>Regleta de clave: ${repeatKeyword(keyword, Math.max((state.packet?.ciphertext ?? '').length, 1))}</p>
        <button type="button" data-vigenere-scan ${!canInteract() ? 'disabled' : ''}>Escanear periodos</button>
        <div data-vigenere-candidates>${lengthControls || '<span>Sin candidatos todavía</span>'}</div>
        <p>Longitud activa: ${selectedLength}</p>
        <p>${activeSlotLabel}</p>
        <div data-vigenere-slots>${slotControls || '<span>Selecciona una longitud.</span>'}</div>
        <div data-vigenere-guesses>${guessControls}</div>
        <p>Respuesta: ${state.answer || '...'}</p>
        <p>${state.feedback ? `Estado: ${state.feedback}` : 'Estado: esperando envío'}</p>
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

      state.packet = packet;
      state.revealed = Boolean(revealed);
      if (changedPacket) {
        state.feedback = '';
        resetSlotState();
      }
      render();
    },
    setAnswer(answer) {
      state.answer = normalizeAnswer(answer);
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
      state.revealed = Boolean(revealed);
      render();
    },
  };
}
