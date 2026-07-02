const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function rotateAlphabet(shift) {
  const normalized = ((shift % ALPHABET.length) + ALPHABET.length) % ALPHABET.length;
  return `${ALPHABET.slice(normalized)}${ALPHABET.slice(0, normalized)}`;
}

function decryptWithShift(input, shift) {
  const normalizedShift = ((Number(shift) || 0) % ALPHABET.length + ALPHABET.length) % ALPHABET.length;
  let out = '';

  for (const char of String(input ?? '').toUpperCase()) {
    const index = ALPHABET.indexOf(char);
    if (index === -1) {
      out += char;
    } else {
      out += ALPHABET[(index - normalizedShift + ALPHABET.length) % ALPHABET.length];
    }
  }

  return out;
}

function normalizeAnswer(answer) {
  return typeof answer === 'string' ? answer.trim() : '';
}

export function createCaesarWheel(container) {
  const state = {
    packet: null,
    answer: '',
    feedback: '',
    dialShift: 0,
    revealed: false,
  };

  function render() {
    if (!container) {
      return;
    }

    const ciphertext = state.revealed
      ? (state.packet?.ciphertext ?? 'esperando paquete')
      : 'BLOQUEADO HASTA SINTONIZAR';
    const preview = state.revealed
      ? decryptWithShift(state.packet?.ciphertext ?? '', state.dialShift)
      : 'Vista previa bloqueada por espectro';

    container.dataset.component = 'caesar-wheel';
    container.textContent = [
      'Rueda César',
      `Texto cifrado: ${ciphertext}`,
      `Dial de desplazamiento: +${state.dialShift}`,
      `Anillo exterior: ${ALPHABET}`,
      `Anillo interior: ${rotateAlphabet(state.dialShift)}`,
      `Vista previa descifrada: ${preview || '...'}`,
      `Respuesta: ${state.answer || '...'}`,
      state.feedback ? `Estado: ${state.feedback}` : 'Estado: esperando envío',
    ].join('\n');
  }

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
        state.dialShift = 0;
      }
      render();
    },
    setAnswer(answer) {
      state.answer = normalizeAnswer(answer);
      render();
    },
    getAnswer() {
      return state.answer;
    },
    setFeedback(feedback) {
      state.feedback = feedback ?? '';
      render();
    },
    setDialShift(shift) {
      state.dialShift = ((Number(shift) || 0) % 26 + 26) % 26;
      render();
    },
    getDialShift() {
      return state.dialShift;
    },
    setRevealed(revealed) {
      state.revealed = Boolean(revealed);
      render();
    },
  };
}
