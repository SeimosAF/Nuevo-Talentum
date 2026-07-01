const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function rotateAlphabet(shift) {
  const normalized = ((shift % ALPHABET.length) + ALPHABET.length) % ALPHABET.length;
  return `${ALPHABET.slice(normalized)}${ALPHABET.slice(0, normalized)}`;
}

function normalizeAnswer(answer) {
  return typeof answer === 'string' ? answer.trim() : '';
}

export function createCaesarWheel(container) {
  const state = {
    packet: null,
    answer: '',
    feedback: '',
  };

  function render() {
    if (!container) {
      return;
    }

    const shift = Number(state.packet?.cipher_key ?? 0);
    container.dataset.component = 'caesar-wheel';
    container.textContent = [
      'Caesar wheel',
      `Ciphertext: ${state.packet?.ciphertext ?? 'awaiting packet'}`,
      `Shift hint: +${shift || 0}`,
      `Outer ring: ${ALPHABET}`,
      `Inner ring: ${rotateAlphabet(shift)}`,
      `Answer: ${state.answer || '...'}`,
      state.feedback ? `Feedback: ${state.feedback}` : 'Feedback: awaiting submission',
    ].join('\n');
  }

  render();

  return {
    setPacket(packet) {
      state.packet = packet;
      state.answer = '';
      state.feedback = '';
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
  };
}
