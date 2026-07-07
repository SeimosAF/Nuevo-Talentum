import { createSocketClient, getStoredToken, requireRole, setStoredToken } from './socket-client.js';
import { createAtbashGrid } from './components/atbash-grid.js';
import { createCaesarWheel } from './components/caesar-wheel.js';
import { createPacketDisplay } from './components/packet-display.js';
import { createSpectrumAnalyzer } from './components/spectrum-analyzer.js';
import { createVigenereRack } from './components/vigenere-rack.js';

function redirectTo(path) {
  const location = globalThis.window?.location ?? globalThis.location ?? null;
  if (typeof location?.replace === 'function') {
    location.replace(path);
    return true;
  }

  return false;
}

function resolvePanels(mount) {
  const sections =
    mount?.querySelectorAll?.('section')
    ?? mount?.querySelectorAll?.('.panel')
    ?? mount?.querySelectorAll?.('.card.panel')
    ?? [];

  return {
    mission: sections[0] ?? mount,
    packet: sections[1] ?? mount,
    cipher: sections[2] ?? mount,
  };
}

function activeCipherComponent(components, cipherType) {
  if (cipherType === 'atbash') return components.atbash;
  if (cipherType === 'vigenere') return components.vigenere;
  return components.caesar;
}

function updateMountState(mount, state, components) {
  mount.dataset.gameStatus = state.status ?? 'lobby';
  mount.dataset.currentCipher = state.currentPacket?.cipher_type ?? '';
  mount.dataset.currentPacketId = state.currentPacket?.id ?? '';
  mount.dataset.packetLocked = components.spectrum.isLocked() ? 'true' : 'false';
  mount.dataset.endResult = state.endResult ?? '';
}

function renderEndingPanel(endingPanel, player, winnerTeam) {
  if (!endingPanel) {
    return;
  }

  const won = Boolean(player?.team) && winnerTeam === player.team;
  endingPanel.hidden = false;
  endingPanel.dataset.result = won ? 'win' : 'lose';
  endingPanel.textContent = won
    ? '¡Victoria! Tu equipo ha descifrado el objetivo final.'
    : 'Derrota. El equipo rival ganó esta partida.';
}

export function bootFieldAgentController(root = globalThis.document) {
  if (!root?.querySelector) return null;

  const mount = root.querySelector('[data-field-agent-app]');
  if (!mount) return null;

  if (!getStoredToken()) {
    redirectTo('/');
    return null;
  }

  const panels = resolvePanels(mount);
  const endingPanel = mount.querySelector?.('[data-ending-screen]');
  let answerInputRef = null;
  let endResetTimer = null;

  // Use dedicated display sub-containers when present (browser) so components
  // don't wipe the slider / answer input / submit button. Fall back to the
  // full panel for test environments where querySelector always returns null.
  const spectrumContainer = mount.querySelector?.('[data-spectrum-display]') ?? panels.mission;
  const packetContainer = mount.querySelector?.('[data-packet-display]') ?? panels.packet;
  const cipherContainer = mount.querySelector?.('[data-cipher-display]') ?? panels.cipher;

  const components = {
    spectrum: createSpectrumAnalyzer(spectrumContainer),
    packetDisplay: createPacketDisplay(packetContainer),
    caesar: createCaesarWheel(cipherContainer),
    atbash: createAtbashGrid(cipherContainer, {
      onAnswerChange(nextAnswer) {
        state.answer = nextAnswer;
        if (answerInputRef) {
          answerInputRef.value = nextAnswer;
        }
      },
    }),
    vigenere: createVigenereRack(cipherContainer, {
      onAnswerChange(nextAnswer) {
        state.answer = nextAnswer;
        if (answerInputRef) {
          answerInputRef.value = nextAnswer;
        }
      },
    }),
  };

  const state = {
    currentPacket: null,
    status: 'lobby',
    player: null,
    answer: '',
    endResult: '',
    pendingSubmissionPacketId: null,
  };

  function syncCipherPanel() {
    const component = activeCipherComponent(components, state.currentPacket?.cipher_type);
    const revealed = components.spectrum.isLocked();

    if (state.currentPacket) {
      component.setPacket(state.currentPacket, { revealed });
      component.setRevealed?.(revealed);
      if (state.answer) {
        component.setAnswer(state.answer);
      }
    } else {
      component.setFeedback('Esperando asignación de paquete.');
    }

    return component;
  }

  function syncCaesarControls() {
    const caesarControls = mount.querySelector?.('[data-caesar-controls]');
    if (!caesarControls) return;
    caesarControls.hidden = state.currentPacket?.cipher_type !== 'caesar';
  }

  function syncPacketPanel() {
    const revealed = components.spectrum.isLocked();
    components.packetDisplay.render(state.currentPacket, { revealed });
  }

  function syncAll() {
    if (!state.currentPacket) {
      components.spectrum.reset();
      components.packetDisplay.render(null);
      syncCipherPanel();
      syncCaesarControls();
      updateMountState(mount, state, components);
      return;
    }

    syncPacketPanel();
    syncCipherPanel();
    syncCaesarControls();
    updateMountState(mount, state, components);
  }

  function resetInputs() {
    const slider = mount.querySelector?.('[data-spectrum-slider]');
    const answerInput = mount.querySelector?.('[data-cipher-answer]');
    const feedbackEl = mount.querySelector?.('[data-submit-feedback]');
    const caesarDial = mount.querySelector?.('[data-caesar-shift-dial]');
    const caesarDialValue = mount.querySelector?.('[data-caesar-shift-value]');

    if (slider) {
      slider.value = '0';
    }
    if (answerInput) {
      answerInput.value = '';
    }
    if (feedbackEl) {
      feedbackEl.textContent = '';
    }
    if (caesarDial) {
      caesarDial.value = '0';
    }
    if (caesarDialValue) {
      caesarDialValue.textContent = '0';
    }
  }

  function clearCurrentPacket() {
    state.currentPacket = null;
    state.answer = '';
    state.pendingSubmissionPacketId = null;
    syncAll();
  }

  function setAnswer(answer) {
    state.answer = typeof answer === 'string' ? answer.trim() : '';
    activeCipherComponent(components, state.currentPacket?.cipher_type).setAnswer(state.answer);
    return state.answer;
  }

  function setCaesarShift(shift) {
    components.caesar.setDialShift(shift);
    return components.caesar.getDialShift();
  }

  function submitAnswer(answer = state.answer) {
    if (!state.currentPacket || !client?.socket?.emit) {
      return null;
    }

    if (!components.spectrum.isLocked()) {
      return null;
    }

    if (state.pendingSubmissionPacketId) {
      return null;
    }

    const normalizedAnswer = setAnswer(answer);
    const payload = {
      packetId: state.currentPacket.id,
      answer: normalizedAnswer,
    };

    client.socket.emit('packet:submit', payload);
    state.pendingSubmissionPacketId = payload.packetId;
    return payload;
  }

  function tuneSpectrum(value) {
    components.spectrum.setValue(value);
    syncPacketPanel();
    syncCipherPanel();
    updateMountState(mount, state, components);
    return components.spectrum.getState();
  }

  mount.dataset.controllerReady = 'true';
  syncAll();

  // Wire spectrum slider and answer submission
  const slider = mount.querySelector('[data-spectrum-slider]');
  const answerInput = mount.querySelector('[data-cipher-answer]');
  answerInputRef = answerInput;
  const submitBtn = mount.querySelector('[data-submit-answer]');
  const feedbackEl = mount.querySelector('[data-submit-feedback]');
  const caesarDial = mount.querySelector('[data-caesar-shift-dial]');
  const caesarDialValue = mount.querySelector('[data-caesar-shift-value]');

  slider?.addEventListener('input', () => {
    const specState = tuneSpectrum(Number(slider.value));
    if (specState.locked && answerInput) answerInput.focus();
  });

  caesarDial?.addEventListener('input', () => {
    const shift = setCaesarShift(Number(caesarDial.value));
    if (caesarDialValue) {
      caesarDialValue.textContent = String(shift);
    }
  });

  submitBtn?.addEventListener('click', () => {
    const answer = answerInput?.value?.trim() ?? '';
    if (!answer) {
      if (feedbackEl) feedbackEl.textContent = 'Escribe una respuesta antes de enviar.';
      return;
    }
    if (!components.spectrum.isLocked()) {
      if (feedbackEl) feedbackEl.textContent = 'Debes bloquear la sintonía para revelar el cifrado.';
      return;
    }

    const payload = submitAnswer(answer);
    if (payload && feedbackEl) {
      feedbackEl.textContent = 'Envío en proceso...';
    }
  });

  const client = createSocketClient({
    role: 'field_agent',
    onStateSync: payload => {
      const player = payload?.player ?? null;
      globalThis.__NUEVO_TALENTUM_PLAYER__ = player;
      state.player = player;
      state.status = payload?.state?.status ?? state.status;

      if (!player) {
        setStoredToken(null);
        redirectTo('/');
        return;
      }

      mount.dataset.playerRole = player.role ?? '';

      if (requireRole('captain', player)) {
        redirectTo('/captain');
      } else if (!requireRole('field_agent', player)) {
        redirectTo('/');
      }

      updateMountState(mount, state, components);
    },
  });

  if (client?.socket) {
    client.socket.on('packet:assigned', packet => {
      state.currentPacket = packet ?? null;
      state.answer = '';
      state.pendingSubmissionPacketId = null;
      components.spectrum.setPacket(packet);
      syncAll();

      if (caesarDial) {
        caesarDial.value = '0';
      }
      if (caesarDialValue) {
        caesarDialValue.textContent = '0';
      }
    });

    client.socket.on('packet:result', result => {
      if (state.pendingSubmissionPacketId && result?.packetId === state.pendingSubmissionPacketId) {
        state.pendingSubmissionPacketId = null;
      }

      if (result?.accepted && state.currentPacket?.id && result?.packetId === state.currentPacket.id) {
        clearCurrentPacket();
        resetInputs();
      }

      const component = activeCipherComponent(components, state.currentPacket?.cipher_type);
      const submitFeedback = mount.querySelector('[data-submit-feedback]');
      component.setFeedback(result?.message ?? '');
      if (submitFeedback) {
        submitFeedback.textContent = result?.message ?? '';
      }
      updateMountState(mount, state, components);
    });

    client.socket.on('game:started', () => {
      if (endResetTimer) {
        clearTimeout(endResetTimer);
        endResetTimer = null;
      }
      state.status = 'active';
      state.endResult = '';
      if (endingPanel) {
        endingPanel.hidden = true;
        endingPanel.textContent = '';
        endingPanel.dataset.result = '';
      }
      updateMountState(mount, state, components);
    });

    client.socket.on('game:paused', () => {
      state.status = 'paused';
      updateMountState(mount, state, components);
    });

    client.socket.on('game:resumed', () => {
      state.status = 'active';
      updateMountState(mount, state, components);
    });

    client.socket.on('game:ended', payload => {
      state.status = 'ended';
      const winnerTeam = payload?.winnerTeam ?? null;
      const won = Boolean(state.player?.team) && winnerTeam === state.player.team;
      state.endResult = won ? 'win' : 'lose';
      state.currentPacket = null;
      state.pendingSubmissionPacketId = null;
      renderEndingPanel(endingPanel, state.player, winnerTeam);
      updateMountState(mount, state, components);
      syncAll();

      if (state.player?.role !== 'admin') {
        if (endResetTimer) {
          clearTimeout(endResetTimer);
        }
        endResetTimer = setTimeout(() => {
          setStoredToken(null);
          state.currentPacket = null;
          state.answer = '';
          state.endResult = '';
          redirectTo('/');
        }, 6000);
      }
    });

    client.socket.on('game:reset', () => {
      if (endResetTimer) {
        clearTimeout(endResetTimer);
        endResetTimer = null;
      }
      state.currentPacket = null;
      state.answer = '';
      state.endResult = '';
      state.pendingSubmissionPacketId = null;
      resetInputs();
      if (endingPanel) {
        endingPanel.hidden = true;
        endingPanel.textContent = '';
        endingPanel.dataset.result = '';
      }
      syncAll();
      updateMountState(mount, state, components);
    });
  }

  return {
    mount,
    client,
    token: getStoredToken(),
    state,
    components,
    tuneSpectrum,
    setCaesarShift,
    setAnswer,
    submitAnswer,
  };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      bootFieldAgentController();
    });
  } else {
    bootFieldAgentController();
  }
}
