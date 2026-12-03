// Score validation for every DCVL game type. Pure functions: no DOM, no network.

// winBy2 games end when the winner reaches `target` with a 2-point lead,
// or at `cap` (hard cap, so cap–(cap-1) is valid). firstTo games end the
// moment one side reaches `target`, with no win-by-2.
export const GAME_TYPES = {
  league: { label: 'League game', winBy2: true, target: 21, cap: 25 },
  playoff25: { label: 'Playoff game to 25', winBy2: true, target: 25, cap: 30 },
  to15: { label: 'Game to 15', winBy2: false, target: 15 },
};

// Forfeits are recorded as winner–loser with these scores.
export const DEFAULT_FORFEIT_SCORES = {
  league: [21, 0],
  playoff25: [25, 0],
  to15: [15, 0],
};

// game: { type, homeScore, awayScore, forfeit? }
// Returns { ok, winner: 'home' | 'away' | null, errors: string[] }.
export function validateScore(game, options = {}) {
  const gameTypes = options.gameTypes ?? GAME_TYPES;
  const forfeitScores = options.forfeitScores ?? DEFAULT_FORFEIT_SCORES;

  const rules = gameTypes[game?.type];
  if (!rules) return fail(`Unknown game type "${game?.type}".`);

  const { homeScore: h, awayScore: a } = game;
  if (!isScore(h) || !isScore(a)) return fail('Scores must be whole numbers, 0 or higher.');
  if (h === a) return fail(`A game cannot end tied (${h}–${a}).`);

  const winner = h > a ? 'home' : 'away';
  const w = Math.max(h, a);
  const l = Math.min(h, a);

  if (game.forfeit) {
    const [fw, fl] = forfeitScores[game.type] ?? [];
    if (w !== fw || l !== fl) {
      return fail(`A forfeit in a ${rules.label.toLowerCase()} must be recorded as ${fw}–${fl} (got ${w}–${l}).`);
    }
    return { ok: true, winner, errors: [] };
  }

  const problem = rules.winBy2 ? checkWinBy2(w, l, rules) : checkFirstTo(w, l, rules);
  if (problem) return fail(`${rules.label}: ${problem}`);
  return { ok: true, winner, errors: [] };
}

function checkWinBy2(w, l, { target, cap }) {
  if (w < target) return `the winner must reach ${target} (got ${w}–${l}).`;
  if (w > cap) return `scores cannot go past the hard cap of ${cap} (got ${w}–${l}).`;
  if (w === target) {
    return l <= target - 2 ? null : `${w}–${l} is not a 2-point lead; play continues past ${target}.`;
  }
  if (w === cap) {
    return l >= cap - 2 ? null : `a game only reaches the ${cap} cap from ${cap - 1}–${cap - 2} or later (got ${w}–${l}).`;
  }
  return w - l === 2 ? null : `past ${target}, the game ends on the first 2-point lead (got ${w}–${l}).`;
}

function checkFirstTo(w, l, { target }) {
  return w === target ? null : `the winner must have exactly ${target}, first to ${target} wins (got ${w}–${l}).`;
}

function isScore(n) {
  return Number.isInteger(n) && n >= 0;
}

function fail(message) {
  return { ok: false, winner: null, errors: [message] };
}
