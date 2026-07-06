const TOP_ROW = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const BOTTOM_ROW = 'ZYXWVUTSRQPONMLKJIHGFEDCBA';

function normalizeAnswer(answer) {
  return typeof answer === 'string' ? answer.trim() : '';
}

function mirrorLetter(letter) {
  const index = TOP_ROW.indexOf(String(letter ?? '').toUpperCase());
  return index === -1 ? null : BOTTOM_ROW[index];
}

function writeMappedLetter(answer, index, ciphertext) {
  const chars = [...String(answer ?? '')];
  const requiredLength = Math.max(chars.length, ciphertext.length);
  while (chars.length < requiredLength) {
    chars.push(' ');
  }

  const cipherChar = String(ciphertext[index] ?? '');
  const mapped = mirrorLetter(cipherChar) ?? cipherChar;
  chars[index] = mapped;
  return chars.join('').trimEnd();
}

export function createAtbashGrid(container, { onAnswerChange } = {}) {
  const state = {
    packet: null,
    answer: '',
    feedback: '',
    revealed: false,
  };
  let interactionBound = false;

  function notifyAnswerChange() {
    if (typeof onAnswerChange === 'function') {
      onAnswerChange(state.answer);
    }
  }

  function bindInteractions() {
    if (interactionBound || !container || typeof container.addEventListener !== 'function') {
      return;
    }

    container.addEventListener('click', event => {
      const button = event.target.closest('[data-atbash-char-index]');
      if (!button || !state.packet || !state.revealed) {
        return;
      }

      const index = Number(button.dataset.atbashCharIndex);
      if (!Number.isInteger(index) || index < 0) {
        return;
      }

      state.answer = writeMappedLetter(state.answer, index, state.packet.ciphertext ?? '');
      notifyAnswerChange();
      render();
    });

    interactionBound = true;
  }

  function render() {
    if (!container) {
      return;
    }

    container.dataset.component = 'atbash-grid';
    const ciphertext = state.revealed
      ? (state.packet?.ciphertext ?? 'esperando paquete')
      : 'BLOQUEADO HASTA SINTONIZAR';

    if (typeof container.innerHTML === 'string' && typeof container.addEventListener === 'function') {
      const cipherButtons = [...String(ciphertext)].map((letter, index) => (
        `<button type="button" data-atbash-char-index="${index}" ${!state.revealed ? 'disabled' : ''}>${letter}</button>`
      )).join('');

      container.innerHTML = `
        <p><strong>Atbash por clic</strong></p>
        <p>Haz clic sobre cada letra cifrada para autocompletar su reflejo en texto plano.</p>
        <p>Texto cifrado:</p>
        <div data-atbash-ciphertext>${cipherButtons}</div>
        <p>Plaintext parcial: ${state.answer || '...'}</p>
        <p>${state.feedback ? `Estado: ${state.feedback}` : 'Estado: esperando envío'}</p>
      `;
      return;
    }

    container.textContent = [
      'Atbash por clic',
      `Texto cifrado: ${ciphertext}`,
      `Plaintext parcial: ${state.answer || '...'}`,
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
        state.answer = '';
        state.feedback = '';
        notifyAnswerChange();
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
      // no-op: el modo Atbash usa selección por posición de texto cifrado
    },
    setRevealed(revealed) {
      state.revealed = Boolean(revealed);
      render();
    },
  };
}
