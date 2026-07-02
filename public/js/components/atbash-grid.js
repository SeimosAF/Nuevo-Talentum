const TOP_ROW = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const BOTTOM_ROW = 'ZYXWVUTSRQPONMLKJIHGFEDCBA';

function normalizeAnswer(answer) {
  return typeof answer === 'string' ? answer.trim() : '';
}

function mirrorLetter(letter) {
  const index = TOP_ROW.indexOf(String(letter ?? '').toUpperCase());
  return index === -1 ? null : BOTTOM_ROW[index];
}

export function createAtbashGrid(container) {
  const state = {
    packet: null,
    answer: '',
    feedback: '',
    selectedLetter: null,
    revealed: false,
  };
  let interactionBound = false;

  function bindInteractions() {
    if (interactionBound || !container || typeof container.addEventListener !== 'function') {
      return;
    }

    container.addEventListener('click', event => {
      const button = event.target.closest('[data-atbash-letter]');
      if (!button) {
        return;
      }
      state.selectedLetter = String(button.dataset.atbashLetter ?? '').toUpperCase() || null;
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
    const mirrored = mirrorLetter(state.selectedLetter);

    if (typeof container.innerHTML === 'string' && typeof container.addEventListener === 'function') {
      const buttons = [...TOP_ROW].map(letter => (
        `<button type="button" data-atbash-letter="${letter}" ${state.selectedLetter === letter ? 'aria-pressed="true"' : 'aria-pressed="false"'}>${letter}↔${mirrorLetter(letter)}</button>`
      )).join('');
      container.innerHTML = `
        <p><strong>Rejilla espejo Atbash</strong></p>
        <p>Texto cifrado: ${ciphertext}</p>
        <p>Rejilla interactiva: selecciona una letra para ver su reflejo.</p>
        <p>Selección actual: ${state.selectedLetter ?? 'ninguna'}${mirrored ? ` → ${mirrored}` : ''}</p>
        <div data-atbash-grid-buttons>${buttons}</div>
        <p>Respuesta: ${state.answer || '...'}</p>
        <p>${state.feedback ? `Estado: ${state.feedback}` : 'Estado: esperando envío'}</p>
      `;
      return;
    }

    container.textContent = [
      'Rejilla espejo Atbash',
      `Texto cifrado: ${ciphertext}`,
      TOP_ROW,
      BOTTOM_ROW,
      `Selección: ${state.selectedLetter ?? 'ninguna'}${mirrored ? ` -> ${mirrored}` : ''}`,
      `Respuesta: ${state.answer || '...'}`,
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
        state.selectedLetter = null;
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
    setSelection(letter) {
      state.selectedLetter = String(letter ?? '').toUpperCase() || null;
      render();
    },
    setRevealed(revealed) {
      state.revealed = Boolean(revealed);
      render();
    },
  };
}
