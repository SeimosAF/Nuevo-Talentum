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
    atbash: createAtbashGrid(cipherContainer),
    vigenere: createVigenereRack(cipherContainer),
  };
  const state = {
    currentPacket: null,
    status: 'lobby',
    player: null,
    answer: '',
  };

  function syncCipherPanel() {
    const component = activeCipherComponent(components, state.currentPacket?.cipher_type);
    if (state.currentPacket) {
      component.setPacket(state.currentPacket);
      if (state.answer) {
        component.setAnswer(state.answer);
      }
    } else {
      component.setFeedback('Awaiting packet assignment.');
    }
    return component;
  }

  function syncPacketPanel() {
    components.packetDisplay.render(state.currentPacket, {
      revealed: components.spectrum.isLocked(),
    });
  }

  function syncAll() {
    if (!state.currentPacket) {
      components.spectrum.reset();
      components.packetDisplay.render(null);
      syncCipherPanel();
      updateMountState(mount, state, components);
      return;
    }

    syncPacketPanel();
    syncCipherPanel();
    updateMountState(mount, state, components);
  }

  function setAnswer(answer) {
    state.answer = typeof answer === 'string' ? answer.trim() : '';
    activeCipherComponent(components, state.currentPacket?.cipher_type).setAnswer(state.answer);
    return state.answer;
  }

  function submitAnswer(answer = state.answer) {
    if (!state.currentPacket || !client?.socket?.emit) {
      return null;
    }

    const normalizedAnswer = setAnswer(answer);
    const payload = {
      packetId: state.currentPacket.id,
      answer: normalizedAnswer,
    };

    client.socket.emit('packet:submit', payload);
    return payload;
  }

  function tuneSpectrum(value) {
    components.spectrum.setValue(value);
    syncPacketPanel();
    updateMountState(mount, state, components);
    return components.spectrum.getState();
  }

  mount.dataset.controllerReady = 'true';
  syncAll();

  // Wire spectrum slider and answer submission
  const slider = mount.querySelector('[data-spectrum-slider]');
  const answerInput = mount.querySelector('[data-cipher-answer]');
  const submitBtn = mount.querySelector('[data-submit-answer]');
  const feedbackEl = mount.querySelector('[data-submit-feedback]');

  slider?.addEventListener('input', () => {
    const specState = tuneSpectrum(Number(slider.value));
    if (specState.locked && answerInput) answerInput.focus();
  });

  submitBtn?.addEventListener('click', () => {
    const answer = answerInput?.value?.trim() ?? '';
    if (!answer) {
      if (feedbackEl) feedbackEl.textContent = 'Enter an answer first.';
      return;
    }
    submitAnswer(answer);
    if (feedbackEl) feedbackEl.textContent = 'Submitted…';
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
      components.spectrum.setPacket(packet);
      activeCipherComponent(components, packet?.cipher_type).setPacket(packet);
      syncPacketPanel();
      updateMountState(mount, state, components);
    });

    client.socket.on('packet:result', result => {
      const component = activeCipherComponent(components, state.currentPacket?.cipher_type);
      const feedbackEl = mount.querySelector('[data-submit-feedback]');
      component.setFeedback(result?.message ?? '');
      if (feedbackEl) feedbackEl.textContent = result?.message ?? '';
      if (result?.correct) {
        state.answer = '';
        const slider = mount.querySelector('[data-spectrum-slider]');
        const answerInput = mount.querySelector('[data-cipher-answer]');
        if (slider) slider.value = '0';
        if (answerInput) answerInput.value = '';
        if (feedbackEl) feedbackEl.textContent = 'Correct! Waiting for next packet…';
      }
      updateMountState(mount, state, components);
    });

    client.socket.on('game:started', () => {
      state.status = 'active';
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
      activeCipherComponent(components, state.currentPacket?.cipher_type).setFeedback(
        `Winner: ${payload?.winnerTeam ?? 'unknown'}`,
      );
      updateMountState(mount, state, components);
    });

    client.socket.on('game:reset', () => {
      state.currentPacket = null;
      state.answer = '';
      const slider = mount.querySelector('[data-spectrum-slider]');
      const answerInput = mount.querySelector('[data-cipher-answer]');
      const feedbackEl = mount.querySelector('[data-submit-feedback]');
      if (slider) slider.value = '0';
      if (answerInput) answerInput.value = '';
      if (feedbackEl) feedbackEl.textContent = '';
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
