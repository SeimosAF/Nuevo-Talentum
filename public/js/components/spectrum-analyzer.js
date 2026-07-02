function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function hashSeed(text = '') {
  return [...String(text)].reduce((total, char, index) => total + (char.charCodeAt(0) * (index + 1)), 0);
}

function waveformFor(value, target, locked) {
  const blocks = '▁▂▃▄▅▆▇█';
  const base = Math.max(0, Math.min(100, Number(value) || 0));
  const distance = Math.abs(base - target);
  const bias = Math.max(0, 7 - Math.floor(distance / 14));
  const points = [];

  for (let index = 0; index < 20; index += 1) {
    const signal = (base + (index * 7) + (target * 3)) % 100;
    const normalized = Math.max(0, Math.min(7, Math.round((signal / 100) * 7)));
    const boosted = locked ? Math.min(7, normalized + 1) : Math.max(0, normalized - (index % 2 ? 1 : 0));
    points.push(blocks[Math.max(0, Math.min(7, boosted + Math.floor(bias / 3) - 1))]);
  }

  return points.join('');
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
      'Analizador de espectro',
      `Paquete: ${state.packetId ?? 'esperando señal'}`,
      `Frecuencia objetivo: ${state.target}`,
      `Frecuencia actual: ${state.value}`,
      `Ventana de ajuste: ±${state.tolerance}`,
      `Onda simulada: ${waveformFor(state.value, state.target, state.locked)}`,
      state.locked ? 'Estado de sintonía: BLOQUEADO' : `Estado de sintonía: escaneando (${delta} fuera)`,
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
