const TOP_ROW = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const BOTTOM_ROW = 'ZYXWVUTSRQPONMLKJIHGFEDCBA';

function normalizeAnswer(answer) {
  return typeof answer === 'string' ? answer.trim() : '';
}

function mirrorLetter(letter) {
  const index = TOP_ROW.indexOf(String(letter ?? '').toUpperCase());
  return index === -1 ? null : BOTTOM_ROW[index];
}

function buildSelectionMask(ciphertext) {
  return [...String(ciphertext ?? '')].map(() => false);
}

function selectionProgress(mask) {
  return mask.reduce((sum, selected) => (selected ? sum + 1 : sum), 0);
}

function decodeFromCiphertext(ciphertext) {
  return [...String(ciphertext ?? '')].map((ch) => mirrorLetter(ch) ?? ch).join('');
}

function encryptedSelectionFromMask(ciphertext, mask) {
  const chars = [...String(ciphertext ?? '')];
  return chars.map((char, index) => (mask[index] ? char : '_')).join('');
}

function remainingCountByLetter(ciphertext, mask) {
  const remaining = new Map();
  const chars = [...String(ciphertext ?? '')];
  chars.forEach((char, index) => {
    if (!mask[index]) {
      const key = String(char).toUpperCase();
      remaining.set(key, (remaining.get(key) ?? 0) + 1);
    }
  });
  return remaining;
}

export function createAtbashGrid(container, { onAnswerChange } = {}) {
  const state = {
    packet: null,
    answer: '',
    feedback: '',
    revealed: false,
    selectionMask: [],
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
    return ciphertextText().length;
  }

  function selectedCount() {
    return selectionProgress(state.selectionMask);
  }

  function canInteract() {
    return Boolean(state.packet) && state.revealed;
  }

  function canFlip() {
    return canInteract() && targetLength() > 0 && selectedCount() === targetLength();
  }

  function clearSelection() {
    state.selectionMask = buildSelectionMask(ciphertextText());
    state.answer = '';
    notifyAnswerChange();
  }

  function markLetterSelection(letter) {
    if (!canInteract()) {
      return false;
    }

    const normalized = String(letter ?? '').toUpperCase();
    if (!TOP_ROW.includes(normalized)) {
      return false;
    }

    const ciphertext = [...ciphertextText()];
    for (let index = 0; index < ciphertext.length; index++) {
      if (!state.selectionMask[index] && String(ciphertext[index]).toUpperCase() === normalized) {
        state.selectionMask[index] = true;
        return true;
      }
    }

    // Wrong letter for remaining target chars -> ignore without resetting.
    return false;
  }

  function flipToDecode() {
    if (!canFlip()) {
      return false;
    }

    state.answer = decodeFromCiphertext(ciphertextText());
    notifyAnswerChange();
    return true;
  }

  function bindInteractions() {
    if (interactionBound || !container || typeof container.addEventListener !== 'function') {
      return;
    }

    container.addEventListener('click', (event) => {
      const alphaButton = event.target.closest('[data-atbash-alpha]');
      if (alphaButton) {
        markLetterSelection(alphaButton.dataset.atbashAlpha);
        render();
        return;
      }

      if (event.target.closest('[data-atbash-clear]')) {
        clearSelection();
        render();
        return;
      }

      if (event.target.closest('[data-atbash-flip]')) {
        flipToDecode();
        render();
      }
    });

    interactionBound = true;
  }

  function render() {
    if (!container) {
      return;
    }

    container.dataset.component = 'atbash-grid';
    const ciphertext = state.revealed ? (state.packet?.ciphertext ?? 'esperando paquete') : 'BLOQUEADO HASTA SINTONIZAR';
    const selected = state.revealed ? encryptedSelectionFromMask(ciphertextText(), state.selectionMask) : 'BLOQUEADO';
    const progress = `${selectedCount()}/${targetLength()}`;
    const remainingByLetter = remainingCountByLetter(ciphertextText(), state.selectionMask);

    if (typeof container.innerHTML === 'string' && typeof container.addEventListener === 'function') {
      const alphabetButtons = [...TOP_ROW].map((letter) => {
        const remaining = remainingByLetter.get(letter) ?? 0;
        const disabled = !canInteract() || remaining === 0;
        return `<button type="button" data-atbash-alpha="${letter}" ${disabled ? 'disabled' : ''}>${letter}</button>`;
      }).join('');

      container.innerHTML = `
        <p><strong>Atbash por inversión</strong></p>
        <p>Pulsa letras del alfabeto para completar la palabra cifrada y luego voltea el alfabeto para descifrarla.</p>
        <p>Objetivo cifrado: ${ciphertext}</p>
        <div data-atbash-alphabet>${alphabetButtons}</div>
        <p>Selección cifrada: ${selected}</p>
        <p>Progreso: ${progress}</p>
        <button type="button" data-atbash-flip ${!canFlip() ? 'disabled' : ''}>Voltear alfabeto</button>
        <button type="button" data-atbash-clear ${!canInteract() ? 'disabled' : ''}>Limpiar</button>
        <p>Plaintext: ${state.answer || '...'}</p>
        <p>${state.feedback ? `Estado: ${state.feedback}` : 'Estado: esperando envío'}</p>
      `;
      return;
    }

    container.textContent = [
      'Atbash por inversión',
      `Objetivo cifrado: ${ciphertext}`,
      `Selección cifrada: ${selected}`,
      `Progreso: ${progress}`,
      `Plaintext: ${state.answer || '...'}`,
      state.feedback ? `Estado: ${state.feedback}` : 'Estado: esperando envío',
    ].join('\n');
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
        clearSelection();
      } else if (!packet) {
        state.selectionMask = [];
      } else if (state.selectionMask.length !== targetLength()) {
        state.selectionMask = buildSelectionMask(ciphertextText());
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
    setSelection() {
      // no-op: Atbash selection is now driven by alphabet button input.
    },
    setRevealed(revealed) {
      state.revealed = Boolean(revealed);
      render();
    },
  };
}
