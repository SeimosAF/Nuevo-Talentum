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

export function createVigenereRack(container) {
  const state = {
    packet: null,
    answer: '',
    feedback: '',
    revealed: false,
  };

  function render() {
    if (!container) {
      return;
    }

    const ciphertext = state.revealed
      ? (state.packet?.ciphertext ?? '')
      : 'BLOQUEADO HASTA SINTONIZAR';
    const keyword = String(state.packet?.cipher_key ?? '').toUpperCase();
    container.dataset.component = 'vigenere-rack';
    container.textContent = [
      'Soporte Vigenère',
      `Texto cifrado: ${ciphertext || 'esperando paquete'}`,
      `Regleta de clave: ${repeatKeyword(keyword, Math.max((state.packet?.ciphertext ?? '').length, 1))}`,
      'Tabla de Vigenère:',
      VIGENERE_TABLE,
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
    setRevealed(revealed) {
      state.revealed = Boolean(revealed);
      render();
    },
  };
}
