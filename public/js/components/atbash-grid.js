const TOP_ROW = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const BOTTOM_ROW = 'ZYXWVUTSRQPONMLKJIHGFEDCBA';

function normalizeAnswer(answer) {
  return typeof answer === 'string' ? answer.trim() : '';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function isAlphabeticChar(value) {
  return TOP_ROW.includes(String(value ?? '').toUpperCase());
}

function countAlphabeticChars(value) {
  return [...String(value ?? '')].reduce((count, char) => count + (isAlphabeticChar(char) ? 1 : 0), 0);
}

function hasNonAlphabeticChars(value) {
  return [...String(value ?? '')].some(char => !isAlphabeticChar(char));
}

function mirrorLetter(letter) {
  const index = TOP_ROW.indexOf(String(letter ?? '').toUpperCase());
  return index === -1 ? null : BOTTOM_ROW[index];
}

function buildAnswerTemplate(ciphertext, revealedLetters) {
  if (!hasNonAlphabeticChars(ciphertext)) {
    return [...revealedLetters].join('');
  }

  const letters = [...revealedLetters];
  let revealIndex = 0;

  return [...String(ciphertext ?? '')].map(char => {
    if (!isAlphabeticChar(char)) {
      return char;
    }

    const revealed = letters[revealIndex] ?? '_';
    revealIndex += 1;
    return revealed;
  }).join('');
}

export function createAtbashGrid(container, { onAnswerChange } = {}) {
  const state = {
    packet: null,
    answer: '',
    displayAnswer: '',
    feedback: '',
    revealed: false,
    lastPressed: null,
    revealedLetters: [],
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

  function targetLength() {
    return countAlphabeticChars(ciphertextText());
  }

  function answerLength() {
    return state.revealedLetters.length;
  }

  function canInteract() {
    return Boolean(state.packet) && state.revealed;
  }

  function isComplete() {
    return answerLength() >= targetLength();
  }

  function clearAnswer() {
    state.revealedLetters = [];
    state.answer = '';
    state.displayAnswer = buildAnswerTemplate(ciphertextText(), state.revealedLetters);
    state.lastPressed = null;
    notifyAnswerChange();
  }

  function pressTopLetter(letter) {
    if (!canInteract() || isComplete()) {
      return false;
    }

    const mirrored = mirrorLetter(letter);
    if (!mirrored) {
      return false;
    }

    state.revealedLetters = [...state.revealedLetters, mirrored];
    state.answer = `${state.answer}${mirrored}`;
    state.displayAnswer = buildAnswerTemplate(ciphertextText(), state.revealedLetters);
    state.lastPressed = {
      top: String(letter).toUpperCase(),
      bottom: mirrored,
    };
    notifyAnswerChange();
    render();
    return true;
  }

  function bindInteractions() {
    if (interactionBound || !container || typeof container.addEventListener !== 'function') {
      return;
    }

    container.addEventListener('click', (event) => {
      const topButton = event.target.closest('[data-atbash-top]');
      if (topButton) {
        pressTopLetter(topButton.dataset.atbashTop);
        return;
      }

      if (event.target.closest('[data-atbash-clear]')) {
        if (state.packet) {
          clearAnswer();
          render();
        }
      }
    });

    interactionBound = true;
  }

  function rowClass(position) {
    return `atbash-row atbash-row--${position}`;
  }

  function renderInteractive() {
    const revealed = state.revealed ? 'true' : 'false';
    const canPress = canInteract() && !isComplete();
    const escapedCiphertext = escapeHtml(ciphertextText() || 'esperando paquete');
    const escapedAnswer = escapeHtml(state.displayAnswer || state.answer || '...');
    const escapedFeedback = escapeHtml(state.feedback || 'Estado: esperando envío');
    const topRow = [...TOP_ROW].map(letter => (
      `<button type="button" class="atbash-key atbash-key--top" data-atbash-top="${letter}" ${!canPress ? 'disabled' : ''} aria-pressed="${state.lastPressed?.top === letter ? 'true' : 'false'}">${letter}</button>`
    )).join('');
    const bottomRow = [...BOTTOM_ROW].map(letter => (
      `<span class="atbash-key atbash-key--bottom" data-atbash-bottom="${letter}" data-active="${state.lastPressed?.bottom === letter ? 'true' : 'false'}">${letter}</span>`
    )).join('');

    container.innerHTML = `
      <p><strong>Atbash por inversión</strong></p>
      <p>Pulsa la fila superior; la fila inferior se ilumina con el reflejo.</p>
      <p>Objetivo cifrado: ${escapedCiphertext}</p>
      <div class="atbash-alphabet ${rowClass('top')}" data-atbash-row="top" data-revealed="${revealed}">${topRow}</div>
      <div class="atbash-alphabet ${rowClass('bottom')}" data-atbash-row="bottom">${bottomRow}</div>
      <p>Respuesta: ${escapedAnswer}</p>
      <button type="button" data-atbash-clear ${state.packet ? '' : 'disabled'}>Limpiar</button>
      <p>${escapedFeedback}</p>
    `;
  }

  function renderText() {
    const lines = [
      'Atbash por inversión',
      `Objetivo cifrado: ${ciphertextText() || 'esperando paquete'}`,
      `Respuesta: ${state.displayAnswer || state.answer || '...'}`,
      state.lastPressed
        ? `Última pulsación: ${state.lastPressed.top} → ${state.lastPressed.bottom}`
        : 'Última pulsación: ninguna',
      state.feedback || 'Estado: esperando envío',
    ];

    container.textContent = lines.join('\n');
  }

  function render() {
    if (!container) {
      return;
    }

    container.dataset.component = 'atbash-grid';

    if (typeof container.innerHTML === 'string' && typeof container.addEventListener === 'function') {
      renderInteractive();
      return;
    }

    renderText();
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
        clearAnswer();
      } else if (!packet) {
        state.revealedLetters = [];
        state.answer = '';
        state.displayAnswer = '';
        state.lastPressed = null;
      }
      render();
    },
    setAnswer(answer) {
      state.answer = normalizeAnswer(answer);
      state.revealedLetters = [...state.answer].filter(char => isAlphabeticChar(char));
      state.displayAnswer = buildAnswerTemplate(ciphertextText(), state.revealedLetters);
      if (!state.answer) {
        state.lastPressed = null;
      }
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
    setSelection() {
      // no-op: compatibility with the field-agent controller contract.
    },
    setRevealed(revealed) {
      state.revealed = Boolean(revealed);
      render();
    },
  };
}
