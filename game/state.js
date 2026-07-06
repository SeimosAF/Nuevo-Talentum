const DEFAULT_THRESHOLDS = {
  1: 15,
  2: 20,
  3: 25,
};

const TEAM_NAMES = ['Alpha', 'Omega'];

function cloneThresholds(thresholds = {}) {
  return {
    ...DEFAULT_THRESHOLDS,
    ...thresholds,
  };
}

function createTeam() {
  return {
    level: 1,
    solves: 0,
    brute_force_progress: 0,
    servers_defeated: 0,
  };
}

function resetTeam(team) {
  team.level = 1;
  team.solves = 0;
  team.brute_force_progress = 0;
  team.servers_defeated = 0;
}

function getSolvedBeforeCurrentLevel(team, thresholds) {
  let solvedBeforeCurrentLevel = 0;

  for (let level = 1; level < team.level; level += 1) {
    solvedBeforeCurrentLevel += thresholds[level] ?? 0;
  }

  return solvedBeforeCurrentLevel;
}

function getProgressPercent(team, thresholds) {
  const threshold = thresholds?.[team.level] ?? Number.POSITIVE_INFINITY;
  if (!Number.isFinite(threshold) || threshold <= 0) {
    return 0;
  }

  const solvedOnCurrentLevel = Math.max(
    0,
    team.solves - getSolvedBeforeCurrentLevel(team, thresholds),
  );

  return Math.min(100, Math.floor((solvedOnCurrentLevel / threshold) * 100));
}

export function createGameState({ thresholds } = {}) {
  return {
    status: 'lobby',
    ended: false,
    winnerTeam: null,
    deckRemaining: 0,
    deckExhaustedNotified: false,
    thresholds: cloneThresholds(thresholds),
    activePackets: new Map(),
    teams: TEAM_NAMES.reduce((acc, name) => {
      acc[name] = createTeam();
      return acc;
    }, {}),
  };
}

export function resetGameState(state) {
  state.status = 'lobby';
  state.ended = false;
  state.winnerTeam = null;
  state.deckRemaining = 0;
  state.deckExhaustedNotified = false;

  if (state.activePackets instanceof Map) {
    state.activePackets.clear();
  } else {
    state.activePackets = new Map();
  }

  for (const team of Object.values(state.teams ?? {})) {
    resetTeam(team);
  }

  return state;
}

export function setSolveThreshold(state, level, value) {
  state.thresholds[level] = value;
  return state;
}

export function cipherForTeam(teamOrLevel) {
  const level =
    typeof teamOrLevel === 'number' ? teamOrLevel : teamOrLevel?.level;

  if (level === 2) return 'atbash';
  if (level === 3) return 'vigenere';
  return 'caesar';
}

export function applyFragment(state, teamName) {
  const team = state.teams?.[teamName];
  if (!team) {
    throw new Error(`Unknown team: ${teamName}`);
  }

  if (state.ended || state.status === 'ended') {
    state.ended = true;
    state.status = 'ended';
    return { levelUp: false, ended: true };
  }

  if (state.status !== 'active') {
    return { levelUp: false, ended: false };
  }

  team.solves += 1;

  const threshold = state.thresholds?.[team.level] ?? Number.POSITIVE_INFINITY;
  const solvedOnCurrentLevel =
    team.solves - getSolvedBeforeCurrentLevel(team, state.thresholds);
  team.brute_force_progress = getProgressPercent(team, state.thresholds);

  let levelUp = false;
  let ended = false;

  if (solvedOnCurrentLevel >= threshold) {
    levelUp = true;
    team.brute_force_progress = 0;
    team.servers_defeated += 1;

    if (team.level >= 3) {
      ended = true;
      state.ended = true;
      state.status = 'ended';
      state.winnerTeam = teamName;
    } else {
      team.level += 1;
    }
  }

  return { levelUp, ended };
}
