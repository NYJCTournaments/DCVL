// League table: W, L, WP, points for/against and PD from league games only.

import { validateScore } from './scoring.js';

// teams: [{ id, name }]
// games: [{ type, home, away, homeScore, awayScore, forfeit? }] — only type 'league' counts.
// Invalid or unknown-team games are excluded and returned in `rejected`, so one
// bad entry can't corrupt the table.
export function computeTable(teams, games, options = {}) {
  const winPoints = options.winPoints ?? 2;
  const rows = new Map(
    teams.map((team) => [team.id, { team, played: 0, wins: 0, losses: 0, wp: 0, pf: 0, pa: 0, pd: 0 }]),
  );
  const accepted = [];
  const rejected = [];

  for (const game of games) {
    if (game.type !== 'league') continue;
    const home = rows.get(game.home);
    const away = rows.get(game.away);
    if (!home || !away || game.home === game.away) {
      rejected.push({ game, errors: ['A league game must be between two different teams in this division.'] });
      continue;
    }
    const result = validateScore(game, options);
    if (!result.ok) {
      rejected.push({ game, errors: result.errors });
      continue;
    }
    const [winner, loser] = result.winner === 'home' ? [home, away] : [away, home];
    winner.wins += 1;
    winner.wp += winPoints;
    loser.losses += 1;
    home.played += 1;
    away.played += 1;
    home.pf += game.homeScore;
    home.pa += game.awayScore;
    away.pf += game.awayScore;
    away.pa += game.homeScore;
    accepted.push(game);
  }

  for (const row of rows.values()) row.pd = row.pf - row.pa;
  return { rows: [...rows.values()], accepted, rejected };
}
