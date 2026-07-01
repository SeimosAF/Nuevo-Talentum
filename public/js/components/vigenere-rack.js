function normalizeAnswer(answer) {
  return typeof answer === 'string' ? answer.trim() : '';
}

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
  };

  function render() {
    if (!container) {
      return;
    }

    const ciphertext = state.packet?.ciphertext ?? '';
    const keyword = String(state.packet?.cipher_key ?? '').toUpperCase();
    container.dataset.component = 'vigenere-rack';
    container.textContent = [
      'Vigenere rack',
      `Ciphertext: ${ciphertext || 'awaiting packet'}`,
      `Keyword rack: ${repeatKeyword(keyword, Math.max(ciphertext.length, 1))}`,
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
