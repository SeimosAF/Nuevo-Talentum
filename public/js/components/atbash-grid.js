const TOP_ROW = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const BOTTOM_ROW = 'ZYXWVUTSRQPONMLKJIHGFEDCBA';

function normalizeAnswer(answer) {
  return typeof answer === 'string' ? answer.trim() : '';
}

export function createAtbashGrid(container) {
  const state = {
    packet: null,
    answer: '',
    feedback: '',
  };

  function render() {
    if (!container) {
      return;
    }

    container.dataset.component = 'atbash-grid';
    container.textContent = [
      'Atbash grid',
      `Ciphertext: ${state.packet?.ciphertext ?? 'awaiting packet'}`,
      TOP_ROW,
      BOTTOM_ROW,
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
