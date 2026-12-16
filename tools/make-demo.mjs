// Writes the FAKE demo data the site shows until a real Google Sheet is connected
// (docs/data/demo/*.csv), and the same six tabs are used for the Sheet template.
// Every name here is made up. Run: node tools/make-demo.mjs
//
// Deterministic (seeded), so rerunning gives the same files.

import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const OUT = 'docs/data/demo';
let seed = 20270207;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

const DIVISIONS = [
  { name: 'Pro', count: 8, rounds: 5, courts: ['Court 1', 'Court 2'], players: 8 },
  { name: 'Masters', count: 8, rounds: 5, courts: ['Court 3', 'Court 4'], players: 8 },
  { name: 'Next Gen', count: 6, rounds: 5, courts: ['Court 5'], players: 6 },
];
const TEAM_WORDS = ['Aces', 'Blockers', 'Diggers', 'Setters', 'Spikers', 'Servers', 'Smashers', 'Liberos', 'Jumpers', 'Rallies'];
const FIRST = ['Alex', 'Sam', 'Jordan', 'Taylor', 'Riley', 'Casey', 'Morgan', 'Jamie', 'Avery', 'Quinn', 'Rowan', 'Drew', 'Parker', 'Reese', 'Skyler', 'Devon', 'Kai', 'Rory', 'Emery', 'Hayden'];
const INITIALS = 'ABCDEFGHJKLMNPRSTVW';

const csv = (rows) => rows.map((r) => r.map((c) => {
  const s = String(c ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}).join(',')).join('\n') + '\n';

// Circle-method round robin: rounds[r] = [[a, b], …] (index -1 = bye).
function roundRobin(n) {
  const ids = [...Array(n).keys()];
  if (n % 2) ids.push(-1);
  const m = ids.length;
  const rounds = [];
  for (let r = 0; r < m - 1; r++) {
    const pairs = [];
    for (let i = 0; i < m / 2; i++) {
      const a = ids[i];
      const b = ids[m - 1 - i];
      if (a !== -1 && b !== -1) pairs.push(r % 2 ? [b, a] : [a, b]);
    }
    rounds.push(pairs);
    ids.splice(1, 0, ids.pop());
  }
  return rounds;
}

function leagueScore() {
  const x = rand();
  if (x < 0.08) return [25, 24];
  if (x < 0.2) { const w = 22 + Math.floor(rand() * 3); return [w, w - 2]; }
  return [21, 4 + Math.floor(rand() * 16)];
}
function playoffScore() {
  return rand() < 0.15 ? [27, 25] : [25, 10 + Math.floor(rand() * 14)];
}
const order = (s) => (rand() < 0.5 ? s : [s[1], s[0]]);

const teams = [['Division', 'Team']];
const players = [['Division', 'Team', 'Player', 'Jersey']];
const schedule = [['Game ID', 'Division', 'Round', 'Date', 'Time', 'Court', 'Home', 'Away', 'Home Score', 'Away Score', 'Forfeit']];
const DATE = '2/7/2027';
const slot = (i) => {
  const mins = 8 * 60 + i * 30;
  const h = Math.floor(mins / 60);
  return `${h % 12 || 12}:${String(mins % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
let gameNo = 0;
const id = () => `G${String(++gameNo).padStart(2, '0')}`;

for (const d of DIVISIONS) {
  const names = TEAM_WORDS.slice(0, d.count).map((w) => `${d.name === 'Next Gen' ? 'NG' : d.name} ${w}`);
  for (const n of names) {
    teams.push([d.name, n]);
    const used = new Set();
    for (let p = 0; p < d.players; p++) {
      let j;
      do { j = 1 + Math.floor(rand() * 40); } while (used.has(j));
      used.add(j);
      players.push([d.name, n, `${pick(FIRST)} ${pick(INITIALS.split(''))}.`, String(j)]);
    }
  }

  let rounds = roundRobin(d.count);
  if (d.double) rounds = [...rounds, ...rounds.map((r) => r.map(([a, b]) => [b, a]))];
  else rounds = rounds.slice(0, d.rounds);

  // League: courts in parallel, one 30-minute slot after another.
  const flat = rounds.flat();
  let lastSlot = 0;
  flat.forEach(([a, b], i) => {
    const s = Math.floor(i / d.courts.length);
    lastSlot = s;
    const leaveOpen = d.name === 'Next Gen' && i === flat.length - 1; // one upcoming game
    const [hs, as] = leaveOpen ? ['', ''] : order(leagueScore());
    schedule.push([id(), d.name, 'League', DATE, slot(s), d.courts[i % d.courts.length], names[a], names[b], hs, as, '']);
  });

  // Playoffs: teams left blank — the site fills them from the standings.
  const next = lastSlot + 2;
  const court = (i) => d.courts[i % d.courts.length];
  const po = (round, s, c, score) => schedule.push([id(), d.name, round, DATE, slot(s), c, '', '', score?.[0] ?? '', score?.[1] ?? '', '']);
  if (d.name === 'Pro' || d.name === 'Masters') {
    po('QF1', next, court(0), order(playoffScore()));
    po('QF2', next, court(1), d.name === 'Pro' ? order(playoffScore()) : null);
    po('QF3', next + 1, court(0));
    po('QF4', next + 1, court(1));
    po('SF1', next + 3, court(0));
    po('SF2', next + 3, court(1));
    po('Final G1', next + 5, court(0));
    po('Final G2', next + 6, court(0));
    po('Final G3', next + 7, court(0));
  }
  // Next Gen: playoff format to be confirmed by AL, so no playoff rows yet.
}

// Team sponsors: one row per sponsor, some teams have two. Blank Team = tournament sponsor.
const COMPANIES = ['Sample Realty', 'Example Jewelers', 'Demo Dental', 'Placeholder Pharmacy', 'Test Kitchen Caterers', 'Sample Travel', 'Mock Motors', 'Example Insurance'];
const sponsors = [['Division', 'Team', 'Company', 'Names'], ['', '', 'Sample Title Sponsor Inc.', 'Alex & Jamie Sample']];
let c = 0;
for (const [division, team] of teams.slice(1)) {
  const n = rand() < 0.35 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    sponsors.push([division, team, COMPANIES[c++ % COMPANIES.length], `${pick(FIRST)} ${pick(INITIALS.split(''))}.${rand() < 0.5 ? ` & ${pick(FIRST)} ${pick(INITIALS.split(''))}.` : ''}`]);
  }
}

const event = [
  ['Setting', 'Value'],
  ['Name', 'DCVL Volleyball'],
  ['Subtitle', 'Diamond & Colorstone Volleyball League · 2027 Tournament'],
  ['Date', 'Sunday, February 7, 2027'],
  ['Rain Date', 'Sunday, February 14, 2027'],
  ['Venue', 'Venue to be announced'],
  ['Address', ''],
  ['Announcement', 'Demo data: these teams, players and scores are made up.'],
];

// Rules and playing format live in Google Docs; one row per document (example.com = placeholder).
const rules = [
  ['Division', 'Title', 'Google Doc URL'],
  ['', 'Tournament Rules & Playing Format (sample link)', 'https://example.com/'],
];

mkdirSync(OUT, { recursive: true });
const files = { Teams: teams, Players: players, Schedule: schedule, Sponsors: sponsors, Event: event, Rules: rules };

// The same league games, in the Games format, for the rules.html sample standings.
const sample = [['Division', 'Home', 'Away', 'Home score', 'Away score', 'Type', 'Forfeit'],
  ...schedule.slice(1).filter((r) => r[2] === 'League' && r[8] !== '').map((r) => [r[1], r[6], r[7], r[8], r[9], '', ''])];
writeFileSync('docs/data/settings/SampleGames.csv', csv(sample));
for (const [name, rows] of Object.entries(files)) {
  writeFileSync(join(OUT, `${name}.csv`), csv(rows));
  console.log(`${name}.csv  ${rows.length - 1} rows`);
}
