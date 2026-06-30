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

export function createGameState({ thresholds } = {}) {
  return {
    status: 'lobby',
    ended: false,
    thresholds: cloneThresholds(thresholds),
    teams: TEAM_NAMES.reduce((acc, name) => {
      acc[name] = createTeam();
      return acc;
    }, {}),
  };
}

export function cipherForTeam(teamOrLevel) {
  const level =
    typeof teamOrLevel === 'number' ? teamOrLevel : teamOrLevel?.level;

  if (level === 2) return 'atbash';
  if (level === 3) return 'vigenere';
  return 'caesar';
}

export function applyFragment(state, teamName) {
  if (state.ended) {
    return { levelUp: false, ended: true };
  }

  const team = state.teams?.[teamName];
  if (!team) {
    throw new Error(`Unknown team: ${teamName}`);
  }

  team.solves += 1;
  team.brute_force_progress += 1;

  const threshold = state.thresholds?.[team.level] ?? Number.POSITIVE_INFINITY;
  let levelUp = false;
  let ended = false;

  if (team.brute_force_progress >= threshold) {
    levelUp = true;
    team.brute_force_progress = 0;
    team.servers_defeated += 1;

    if (team.level >= 3) {
      ended = true;
      state.ended = true;
      state.status = 'ended';
    } else {
      team.level += 1;
    }
  }

  return { levelUp, ended };
}
