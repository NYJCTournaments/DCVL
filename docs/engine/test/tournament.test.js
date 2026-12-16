// End-to-end: settings CSVs + Sheet tabs → standings, bracket, schedule labels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseConfig } from '../config.js';
import { parseSheet, TABS } from '../sheet.js';
import { buildTournament } from '../tournament.js';
import { bracketFormat } from '../bracket.js';

const file = (path) => readFileSync(new URL(`../../data/${path}`, import.meta.url), 'utf8');
// Fixture settings (test/data): the original four divisions, so every bracket shape stays covered.
const fixture = (name) => readFileSync(new URL(`./data/${name}`, import.meta.url), 'utf8');
const { config } = parseConfig({ rules: fixture('Rules.csv'), gameTypes: fixture('GameTypes.csv'), divisions: fixture('Divisions.csv') });

const HEAD = 'Game ID,Division,Round,Home,Away,Home Score,Away Score,Forfeit';
const build = (teams, rows) => buildTournament(config, parseSheet({
  Teams: `Division,Team\n${teams.join('\n')}\n`,
  Schedule: `${HEAD}\n${rows.join('\n')}\n`,
}));
const div = (t, name) => t.divisions.find((d) => d.name === name);

// Women: 5 teams, single RR, top 4 → SF 1v4, 2v3.
const WOMEN = ['W1', 'W2', 'W3', 'W4', 'W5'].map((n) => `Women,${n}`);
const womenLeague = () => {
  // W1 wins all, W2 beats W3..W5, W3 beats W4, W5; W4 beats W5.
  const t = ['W1', 'W2', 'W3', 'W4', 'W5'];
  const rows = [];
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) rows.push(`L${i}${j},Women,League,${t[i]},${t[j]},21,${10 + j}`);
  return rows;
};

test('bracket formats from the 2027 divisions', () => {
  const f = (name) => bracketFormat({ ...config.divisions.find((d) => d.name === name) });
  assert.equal(f('Pro'), 'QF8');
  assert.equal(f('Masters'), 'QF8');
  assert.equal(f('Women'), 'SF4');
  assert.equal(f('Next Gen Boys'), 'ELIM3');
});

test('seeds stay as placeholders until every league game is final', () => {
  const rows = womenLeague();
  rows[rows.length - 1] = 'L34,Women,League,W4,W5,,';
  const t = build(WOMEN, [...rows, 'S1,Women,SF1,,,,', 'S2,Women,SF2,,,,']);
  const w = div(t, 'Women');
  assert.equal(w.leagueDone, false);
  assert.equal(w.leaguePlayed, 9);
  const sf1 = w.bracket.matches[0];
  assert.equal(sf1.home.name, null);
  assert.equal(sf1.home.projected, 'W1');
  const row = t.games.find((g) => g.id === 'S1');
  assert.equal(row.homeName, '');
  assert.equal(row.homeLabel, '#1 seed');
});

test('league done → SF 1v4, 2v3 fill in; winners advance; best-of-3 final', () => {
  const t = build(WOMEN, [
    ...womenLeague(),
    'S1,Women,SF1,,,25,20', // W1 beats W4
    'S2,Women,SF2,,,18,25', // W3 beats W2
    'F1,Women,Final G1,,,25,23',
    'F2,Women,Final G2,,,20,25',
    'F3,Women,Final G3,,,13,15',
  ]);
  const w = div(t, 'Women');
  assert.equal(w.leagueDone, true);
  const [sf1, sf2, final] = w.bracket.matches;
  assert.deepEqual([sf1.home.name, sf1.away.name, sf1.winner], ['W1', 'W4', 'home']);
  assert.deepEqual([sf2.home.name, sf2.away.name, sf2.winner], ['W2', 'W3', 'away']);
  assert.deepEqual([final.home.name, final.away.name], ['W1', 'W3']);
  assert.equal(final.bestOf, 3);
  assert.deepEqual(final.wins, { home: 1, away: 2 });
  assert.equal(w.bracket.champion, 'W3');
  assert.equal(t.games.find((g) => g.id === 'F1').homeName, 'W1');
});

test('a team typed into a playoff row overrides the computed seed', () => {
  const t = build(WOMEN, [...womenLeague(), 'S1,Women,SF1,W1,W5,25,10']);
  const sf1 = div(t, 'Women').bracket.matches[0];
  assert.deepEqual([sf1.home.name, sf1.away.name, sf1.winner], ['W1', 'W5', 'home']);
});

test('a single Final row means a one-game final', () => {
  const t = build(WOMEN, [...womenLeague(), 'S1,Women,SF1,,,25,20', 'S2,Women,SF2,,,25,20', 'F,Women,Final,,,25,20']);
  const w = div(t, 'Women');
  assert.equal(w.bracket.matches[2].bestOf, 1);
  assert.equal(w.bracket.champion, 'W1');
});

test('Boys: #1 to the Final, #2 v #3 eliminator to 25', () => {
  const teams = ['B1', 'B2', 'B3'].map((n) => `Next Gen Boys,${n}`);
  const t = build(teams, [
    'a,Next Gen Boys,League,B1,B2,21,15', 'b,Next Gen Boys,League,B1,B3,21,15', 'c,Next Gen Boys,League,B2,B3,21,15',
    'd,Next Gen Boys,League,B2,B1,15,21', 'e,Next Gen Boys,League,B3,B1,15,21', 'f,Next Gen Boys,League,B3,B2,15,21',
    'E,Next Gen Boys,Eliminator,,,23,25',
  ]);
  const [elim, final] = div(t, 'Next Gen Boys').bracket.matches;
  assert.deepEqual([elim.home.name, elim.away.name, elim.winner], ['B2', 'B3', 'away']);
  assert.deepEqual([final.home.name, final.away.name], ['B1', 'B3']);
});

test('invalid scores are flagged, not counted, and reported to the organizer', () => {
  const t = build(WOMEN, ['x,Women,League,W1,W2,21,20', 'y,Women,League,W1,Nobody,21,5', 'z,Women,QF1,,,25,0']);
  const [x, y] = ['x', 'y'].map((id) => t.games.find((g) => g.id === id));
  assert.equal(x.status, 'invalid');
  assert.match(x.error, /2-point lead/);
  assert.equal(y.status, 'invalid');
  assert.match(y.error, /"Nobody" isn't a Women team/);
  assert.equal(div(t, 'Women').leaguePlayed, 0);
  assert.equal(div(t, 'Women').table.standings[0].row.played, 0);
  assert.ok(t.problems.some((p) => p.row === 2));
  // QF1 doesn't exist in a 4-team bracket, so it's never placed in it.
  assert.equal(div(t, 'Women').bracket.matches.length, 3);
});

test('team names match the Teams tab regardless of case and spacing', () => {
  const t = build(WOMEN, ['x,women,League,w1 ,W2,21,10']);
  const g = t.games[0];
  assert.deepEqual([g.division, g.home, g.status], ['Women', 'W1', 'final']);
});

test('Tie-break row settles a two-team tie across the cut line', () => {
  // Pro: cut 8. Ten teams, two tied for 8th with equal PD and no meeting.
  const names = Array.from({ length: 10 }, (_, i) => `P${i + 1}`);
  const teams = names.map((n) => `Pro,${n}`);
  // P1..P7 beat P8/P9-like teams so only P8 and P9 are level; easier: every team plays one game vs a
  // partner, giving pairs (P1>P10), (P2>P3)... keep it simple: no games at all → 10-way tie on 0 WP.
  const before = build(teams, []);
  assert.ok(div(before, 'Pro').table.standings.every((s) => s.status === 'ELIMINATOR_REQUIRED'));

  const rows = [
    'g1,Pro,League,P1,P10,21,10', 'g2,Pro,League,P2,P10,21,10', 'g3,Pro,League,P3,P10,21,10',
    'g4,Pro,League,P4,P10,21,10', 'g5,Pro,League,P5,P10,21,10', 'g6,Pro,League,P6,P10,21,10',
    'g7,Pro,League,P7,P10,21,10',
    // P8 and P9 both beat nobody; P10 lost 7. P8, P9 tied on 0 WP, 0 PD, never met → straddle 8/9.
  ];
  const tied = build(teams, rows);
  const pro = div(tied, 'Pro').table.standings;
  assert.deepEqual(pro.filter((s) => s.status === 'ELIMINATOR_REQUIRED').map((s) => s.team.name).sort(), ['P8', 'P9']);

  const settled = build(teams, [...rows, 'tb,Pro,Tie-break,P9,P8,15,12']);
  const ranked = div(settled, 'Pro').table.standings;
  assert.equal(ranked[7].team.name, 'P9');
  assert.equal(ranked[7].decidedBy.rule, 'ELIMINATOR');
  assert.equal(ranked[8].team.name, 'P8');
});

test('Chit row settles a two-team tie that does not cross a cut', () => {
  const t1 = build(WOMEN, ['a,Women,League,W1,W5,21,10', 'b,Women,League,W2,W4,21,10']);
  // W1 and W2: 2 WP, +11 PD, never met → chit required for 1st/2nd.
  assert.equal(div(t1, 'Women').table.standings[0].status, 'CHIT_REQUIRED');
  const t2 = build(WOMEN, ['a,Women,League,W1,W5,21,10', 'b,Women,League,W2,W4,21,10', 'c,Women,Chit,W2,W1,,']);
  const s = div(t2, 'Women').table.standings;
  assert.deepEqual([s[0].team.name, s[0].decidedBy.rule], ['W2', 'CHIT']);
});

test('the demo data builds cleanly under the season settings', () => {
  const season = parseConfig({ rules: file('settings/Rules.csv'), gameTypes: file('settings/GameTypes.csv'), divisions: file('settings/Divisions.csv') });
  assert.deepEqual(season.errors, []);
  const sheet = parseSheet(Object.fromEntries(TABS.map((t) => [t, file(`demo/${t}.csv`)])));
  const t = buildTournament(season.config, sheet);
  assert.deepEqual(t.problems, []);
  assert.deepEqual(t.divisions.map((d) => [d.name, d.teams.length]), [['Pro', 8], ['Masters', 8], ['Next Gen', 6]]);
  assert.ok(t.games.length > 60);
});
