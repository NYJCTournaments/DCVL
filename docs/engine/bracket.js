// Playoff bracket for one division (CLAUDE.md "Bracket"). Pure: no DOM, no network.
//
//   8+ qualifiers  QF1 1v8, QF2 2v7, QF3 3v6, QF4 4v5; SF1 W(QF1) v W(QF4), SF2 W(QF2) v W(QF3); Final
//   4 qualifiers   SF1 1v4, SF2 2v3; Final
//   1 of 3 teams   Eliminator 2v3; Final 1 v W(Eliminator)            (Next Gen Boys)
//   2 qualifiers   Final 1v2
//
// Seeds fill in only once every league game in the division is final and the
// seed's position is decided. A team name typed into a playoff row of the
// Schedule always wins over the computed one. The Final is best of 3 unless
// the Schedule lists exactly one Final row.

export function bracketFormat(division) {
  const q = division.cutLines?.[0] ?? division.teams;
  if (q >= 8) return 'QF8';
  if (q === 4) return 'SF4';
  if (q === 1 && division.teams === 3) return 'ELIM3';
  if (q === 2) return 'F2';
  return null;
}

const PLANS = {
  QF8: [
    ['QF1', 'Quarter-final 1', seed(1), seed(8)],
    ['QF2', 'Quarter-final 2', seed(2), seed(7)],
    ['QF3', 'Quarter-final 3', seed(3), seed(6)],
    ['QF4', 'Quarter-final 4', seed(4), seed(5)],
    ['SF1', 'Semi-final 1', win('QF1'), win('QF4')],
    ['SF2', 'Semi-final 2', win('QF2'), win('QF3')],
    ['F', 'Final', win('SF1'), win('SF2')],
  ],
  SF4: [
    ['SF1', 'Semi-final 1', seed(1), seed(4)],
    ['SF2', 'Semi-final 2', seed(2), seed(3)],
    ['F', 'Final', win('SF1'), win('SF2')],
  ],
  ELIM3: [
    ['ELIM', 'Eliminator', seed(2), seed(3)],
    ['F', 'Final', seed(1), win('ELIM')],
  ],
  F2: [
    ['F', 'Final', seed(1), seed(2)],
  ],
};

// division: { teams, cutLines }
// seeds: { leagueDone, ranked: [{ rank, status, team: { name } }] } — rankStandings().standings
// rows: this division's playoff Schedule rows, each { round: { key }, home, away, result }
//   where result is null (not played / invalid) or { winner: 'home' | 'away' }.
// Returns { format, matches: [{ key, label, home, away, rows, bestOf, wins, winner, done }], champion }
//   home/away: { name: string | null, label: string, projected: string | null }
export function buildBracket(division, seeds, rows) {
  const format = bracketFormat(division);
  if (!format) return { format: null, matches: [], champion: null };

  const byKey = new Map();
  for (const r of rows) {
    const key = r.round.key.startsWith('F') ? 'F' : r.round.key;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(r);
  }

  const done = new Map(); // match key → { winner, loser }
  const matches = [];
  for (const [key, label, homeFrom, awayFrom] of PLANS[format]) {
    const games = (byKey.get(key) ?? []).slice().sort((a, b) => a.round.key.localeCompare(b.round.key));
    const first = games[0];
    const home = side(homeFrom, first?.home, seeds, done);
    const away = side(awayFrom, first?.away, seeds, done);
    const bestOf = key === 'F' && games.length !== 1 ? 3 : 1;
    const need = bestOf === 3 ? 2 : 1;

    const wins = { home: 0, away: 0 };
    if (home.name && away.name) {
      for (const g of games) {
        if (!g.result) continue;
        // Each game's own typed teams decide which side won (rows may list them either way round).
        const gHome = g.home || home.name;
        const winnerName = g.result.winner === 'home' ? gHome : (g.away || away.name);
        if (sameName(winnerName, home.name)) wins.home += 1;
        else if (sameName(winnerName, away.name)) wins.away += 1;
      }
    }
    let winner = null;
    if (wins.home >= need) winner = 'home';
    else if (wins.away >= need) winner = 'away';
    if (winner) {
      done.set(key, { winner: (winner === 'home' ? home : away).name, loser: (winner === 'home' ? away : home).name });
    }
    matches.push({ key, label, home, away, rows: games, bestOf, wins, winner, done: !!winner });
  }
  const final = done.get('F');
  return { format, matches, champion: final ? final.winner : null };
}

function side(from, typed, seeds, done) {
  if (from.seed) {
    const label = `#${from.seed} seed`;
    const entry = seeds.ranked?.[from.seed - 1];
    const decided = entry && entry.status === 'RANKED' && entry.rank === from.seed ? entry.team.name : null;
    if (typed) return { name: typed, label, projected: null };
    if (seeds.leagueDone && decided) return { name: decided, label, projected: null };
    return { name: null, label, projected: decided ?? null };
  }
  const label = `Winner ${from.winnerOf === 'ELIM' ? 'Eliminator' : from.winnerOf}`;
  if (typed) return { name: typed, label, projected: null };
  return { name: done.get(from.winnerOf)?.winner ?? null, label, projected: null };
}

function seed(n) {
  return { seed: n };
}

function win(key) {
  return { winnerOf: key };
}

function sameName(a, b) {
  return String(a).toLowerCase().replace(/[^a-z0-9]/g, '') === String(b).toLowerCase().replace(/[^a-z0-9]/g, '');
}
