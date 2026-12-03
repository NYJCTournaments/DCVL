// Games tab: one row per game.
// Columns: Division, Home, Away, Home score, Away score, and optionally Type
// (default League) and Forfeit (TRUE/FALSE). Columns are found by header name.
// Rows with both scores blank are not played yet and are skipped. Anything else
// is passed through as-is; score validation happens in standings/validateScore,
// so a bad score is reported with its reason rather than silently dropped.

import { parseCsv } from './csv.js';

const REQUIRED = { division: 'Division', home: 'Home', away: 'Away', homeScore: 'Home score', awayScore: 'Away score' };
const OPTIONAL = { type: 'Type', forfeit: 'Forfeit' };

// Returns { games, unplayed, errors }. Each game keeps its Sheet `row` number.
export function parseGames(text) {
  const tab = 'Games';
  const rows = parseCsv(text ?? '')
    .map((cells, i) => ({ cells, row: i + 1 }))
    .filter((r) => r.cells.some((c) => c.trim() !== ''));
  if (rows.length === 0) return { games: [], unplayed: 0, errors: [{ tab, row: null, message: 'Tab is empty or missing.' }] };

  const header = rows[0].cells.map(norm);
  const index = {};
  const errors = [];
  for (const [key, label] of Object.entries({ ...REQUIRED, ...OPTIONAL })) {
    const i = header.indexOf(norm(label));
    if (i !== -1) index[key] = i;
    else if (key in REQUIRED) errors.push({ tab, row: rows[0].row, message: `Missing column "${label}".` });
  }
  if (errors.length) return { games: [], unplayed: 0, errors };

  const cell = (r, key) => (key in index ? (r.cells[index[key]] ?? '').trim() : '');
  const games = [];
  let unplayed = 0;
  for (const r of rows.slice(1)) {
    const homeScore = cell(r, 'homeScore');
    const awayScore = cell(r, 'awayScore');
    if (homeScore === '' && awayScore === '') {
      unplayed += 1;
      continue;
    }
    games.push({
      row: r.row,
      division: cell(r, 'division'),
      type: (cell(r, 'type') || 'League').toLowerCase(),
      home: cell(r, 'home'),
      away: cell(r, 'away'),
      homeScore: score(homeScore),
      awayScore: score(awayScore),
      forfeit: /^(true|yes)$/i.test(cell(r, 'forfeit')),
    });
  }
  return { games, unplayed, errors };
}

export function gamesForDivision(games, division) {
  return games.filter((g) => norm(g.division) === norm(division));
}

// Teams in order of first appearance. Team names are their ids.
export function teamsFromGames(games) {
  const names = [...new Set(games.flatMap((g) => [g.home, g.away]).filter(Boolean))];
  return names.map((name) => ({ id: name, name }));
}

// Blank → undefined, whole number → number, anything else → NaN (rejected later with a reason).
function score(text) {
  if (text === '') return undefined;
  return /^\d+$/.test(text) ? Number(text) : NaN;
}

function norm(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
}
