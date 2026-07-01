function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function hashSeed(text = '') {
  return [...String(text)].reduce((total, char, index) => total + (char.charCodeAt(0) * (index + 1)), 0);
}

export function deriveSpectrumTarget(packet) {
  const seed = hashSeed(packet?.id ?? packet?.ciphertext ?? '');
  return 10 + (seed % 81);
}

export function createSpectrumAnalyzer(container, { tolerance = 5, onLock } = {}) {
  const state = {
    packetId: null,
    target: 50,
    value: 0,
    locked: false,
    tolerance,
  };

  function render() {
    if (!container) {
      return;
    }

    const delta = Math.abs(state.value - state.target);
    container.dataset.component = 'spectrum-analyzer';
    container.dataset.locked = state.locked ? 'true' : 'false';
    container.textContent = [
      'Spectrum analyzer',
      `Packet: ${state.packetId ?? 'awaiting signal'}`,
      `Target: ${state.target}`,
      `Current: ${state.value}`,
      `Window: ±${state.tolerance}`,
      state.locked ? 'Lock status: LOCKED' : `Lock status: scanning (${delta} away)`,
    ].join('\n');
  }

  function setValue(nextValue) {
    state.value = clamp(Number(nextValue) || 0, 0, 100);
    state.locked = Math.abs(state.value - state.target) <= state.tolerance;
    render();

    if (state.locked) {
      onLock?.({ ...state });
    }

    return state.locked;
  }

  function setPacket(packet) {
    state.packetId = packet?.id ?? null;
    state.target = deriveSpectrumTarget(packet);
    state.value = 0;
    state.locked = false;
    render();
  }

  render();

  return {
    setPacket,
    setValue,
    reset() {
      state.value = 0;
      state.locked = false;
      render();
    },
    isLocked() {
      return state.locked;
    },
    getState() {
      return { ...state };
    },
  };
}
