function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function createBruteForceBar(container, { maxLines = 6 } = {}) {
  const state = {
    teamId: null,
    progress: 0,
    level: 1,
    lines: ['[.] awaiting telemetry'],
  };

  function render() {
    if (!container) {
      return;
    }

    const filled = Math.round((state.progress / 100) * 20);
    const bar = `${'█'.repeat(filled)}${'░'.repeat(20 - filled)}`;
    container.dataset.component = 'brute-force-bar';
    container.dataset.progress = String(state.progress);
    container.textContent = [
      `Attack monitor ${state.teamId ?? 'team unknown'}`,
      `[${bar}] ${state.progress}%`,
      `Level ${state.level}`,
      ...state.lines,
    ].join('\n');
  }

  function pushLine(line) {
    state.lines = [line, ...state.lines].slice(0, maxLines);
    render();
  }

  render();

  return {
    setProgress({ teamId, progress, level }) {
      state.teamId = teamId ?? state.teamId;
      state.progress = clamp(Number(progress) || 0, 0, 100);
      state.level = Number(level) || state.level;
      pushLine(`[>] ${state.teamId ?? 'team'} at ${state.progress}%`);
    },
    pushLine,
    reset(level = 1) {
      state.progress = 0;
      state.level = level;
      pushLine('[*] level reset');
    },
    getState() {
      return {
        ...state,
        lines: [...state.lines],
      };
    },
  };
}
