// Try the engine by hand: ranks a mock games file under the rules in a folder of
// Rules/GameTypes/Divisions CSVs and prints the standings with the reason for each
// position. Fake data only. No dependencies.
//
// Usage:
//   node tools/try-rules.mjs <division> <games.csv> [--rules <folder>] [--resolutions <file.csv>]
//
// games.csv columns: Home, Away, Home score, Away score, Type (optional, default League),
//   Forfeit (optional, TRUE/FALSE). Teams are taken from the games file.
// resolutions.csv columns: Kind (Chit or Eliminator), Order ("Team B, Team A"),
//   Score (eliminator only, e.g. 15-12: first team in Order beat the second).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsv, parseConfig, divisionOptions, formatError, rankStandings } from '../docs/engine/index.js';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  if (i === -1) return null;
  const [, value] = args.splice(i, 2);
  return value;
};
const rulesDir = flag('--rules') ?? 'docs/data/settings';
const resolutionsFile = flag('--resolutions');
const [division, gamesFile] = args;
if (!division || !gamesFile) {
  console.log('Usage: node tools/try-rules.mjs <division> <games.csv> [--rules <folder>] [--resolutions <file.csv>]');
  process.exit(2);
}

const read = (file) => readFileSync(file, 'utf8');
const tab = (name) => {
  try { return read(join(rulesDir, `${name}.csv`)); } catch { return ''; }
};

// 1. Rules
const { config, errors } = parseConfig({ rules: tab('Rules'), gameTypes: tab('GameTypes'), divisions: tab('Divisions') });
console.log(`Rules from: ${rulesDir}`);
if (!config) {
  console.log(`\nRULES REJECTED (${errors.length} problem${errors.length === 1 ? '' : 's'}). Nothing was ranked.`);
  for (const e of errors) console.log(`  - ${formatError(e)}`);
  process.exit(1);
}
let options;
try {
  options = divisionOptions(config, division);
} catch (e) {
  console.log(`\n${e.message} Divisions in the rules: ${config.divisions.map((d) => d.name).join(', ')}`);
  process.exit(1);
}
const d = config.divisions.find((x) => x.name.toLowerCase() === division.toLowerCase());
const league = config.gameTypes.league;
console.log(`Rules OK. ${d.name}: ${d.teams} teams, ${d.format}, ${d.gamesPerTeam} games each, ` +
  `cut line ${d.cutLines.join(', ') || 'none'}, tie-breakers ${d.tieBreakers.join(' > ')}`);
console.log(`League games: to ${league.target}${league.winBy2 ? `, win by 2, cap ${league.cap}` : ', first to win'}; ` +
  `${config.winPoints} WP per win; restart on partial ${config.restartOnPartial ? 'ON' : 'OFF'}`);

// 2. Games
const records = (file) => {
  const [header, ...rows] = parseCsv(read(file)).filter((r) => r.some((c) => c.trim()));
  const keys = header.map((h) => h.toLowerCase().replace(/[^a-z]/g, ''));
  return rows.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
};
const score = (s) => (/^\d+$/.test(s) ? Number(s) : s === '' ? undefined : NaN);
const games = records(gamesFile).map((g) => ({
  type: (g.type || 'League').toLowerCase(),
  home: g.home,
  away: g.away,
  homeScore: score(g.homescore),
  awayScore: score(g.awayscore),
  forfeit: /^(true|yes)$/i.test(g.forfeit ?? ''),
}));
const teamIds = [...new Set(games.flatMap((g) => [g.home, g.away]).filter(Boolean))];
const teams = teamIds.map((id) => ({ id, name: id }));

// 3. Organizer entries (chit draws, eliminator results)
const resolutions = resolutionsFile ? records(resolutionsFile).map((r) => {
  const order = r.order.split(',').map((s) => s.trim());
  if (r.kind.toLowerCase() === 'chit') return { type: 'chit', teams: order, order, enteredBy: 'try-rules' };
  const [w, l] = (r.score || '').split(/[-–]/).map(Number);
  return r.score
    ? { type: 'eliminator', teams: order, game: { home: order[0], away: order[1], homeScore: w, awayScore: l } }
    : { type: 'eliminator', teams: order, order };
}) : [];

// 4. Rank and print
const result = rankStandings(teams, games, { ...options, resolutions });
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
console.log(`\n${'#'.padEnd(6)}${'Team'.padEnd(14)}${'W-L'.padEnd(6)}${'WP'.padStart(3)}${'PD'.padStart(6)}${'PF'.padStart(5)}  Decided by`);
for (const [i, e] of result.standings.entries()) {
  const pos = e.rank ?? `T${e.tiedPositions.join('-')}`;
  const rule = e.status === 'RANKED' ? e.decidedBy.rule : e.status === 'CHIT_REQUIRED' ? 'CHIT DRAW NEEDED' : 'ELIMINATOR NEEDED';
  const r = e.row;
  console.log(`${String(pos).padEnd(6)}${e.team.name.padEnd(14)}${`${r.wins}-${r.losses}`.padEnd(6)}` +
    `${String(r.wp).padStart(3)}${signed(r.pd).padStart(6)}${String(r.pf).padStart(5)}  ${rule}`);
  console.log(`      why: ${e.decidedBy.detail}`);
  const position = i + 1;
  if (d.cutLines.includes(position) && i < result.standings.length - 1) console.log(`------ cut line: top ${position} qualify ------`);
}
if (result.rejected.length) {
  console.log('\nREJECTED GAMES (not counted):');
  for (const { game, errors: errs } of result.rejected) {
    console.log(`  - ${game.home} ${game.homeScore ?? '?'}–${game.awayScore ?? '?'} ${game.away}: ${errs.join(' ')}`);
  }
}
if (result.warnings.length) {
  console.log('\nWARNINGS:');
  for (const w of result.warnings) console.log(`  - ${w}`);
}
