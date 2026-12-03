import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseConfig, divisionOptions, formatError } from '../config.js';
import { validateScore } from '../scoring.js';
import { rankStandings } from '../tiebreak.js';
import { computeTable } from '../standings.js';
import { teams, league, proCut, twoWayH2H } from './fixtures.js';

const demo = (name) => readFileSync(new URL(`../../data/demo/${name}.csv`, import.meta.url), 'utf8');
const DEMO = { rules: demo('Rules'), gameTypes: demo('GameTypes'), divisions: demo('Divisions') };

function withTab(tab, text) {
  return parseConfig({ ...DEMO, [tab]: text });
}

// Replaces one data line of a demo tab (index 0 = first row after the header).
function editRow(tab, index, line) {
  const lines = DEMO[tab].trim().split('\n');
  lines[index + 1] = line;
  return withTab(tab, lines.join('\n'));
}

function messages(result) {
  return result.errors.map(formatError);
}

test('demo templates parse into the 2027 rules with no errors', () => {
  const { config, errors } = parseConfig(DEMO);
  assert.deepEqual(errors, []);
  assert.equal(config.winPoints, 2);
  assert.equal(config.restartOnPartial, true);
  assert.equal(config.rulesLocked, false);
  assert.deepEqual(config.gameTypes.league, { label: 'League', winBy2: true, target: 21, cap: 25 });
  assert.deepEqual(config.gameTypes.playoff, { label: 'Playoff', winBy2: true, target: 25, cap: 30 });
  assert.deepEqual(config.gameTypes.eliminator, { label: 'Eliminator', winBy2: false, target: 15 });
  assert.deepEqual(config.forfeitScores.league, [21, 0]);
  assert.deepEqual(
    config.divisions.map((d) => [d.name, d.teams, d.format, d.gamesPerTeam, d.cutLines, d.tieBreakers]),
    [
      ['Pro', 10, 'partial', 5, [8], ['H2H', 'PD']],
      ['Masters', 8, 'partial', 5, [], ['H2H', 'PD']],
      ['Next Gen Boys', 3, 'double', 4, [1], ['H2H', 'PD']],
      ['Women', 5, 'single', 4, [4], ['H2H', 'PD']],
    ],
  );
});

test('division options drive the engine end to end', () => {
  const { config } = parseConfig(DEMO);
  const r = rankStandings(proCut.teams, proCut.games, divisionOptions(config, 'pro'));
  assert.deepEqual(r.standings.filter((e) => e.status === 'ELIMINATOR_REQUIRED').map((e) => e.team.id), ['P8', 'P9']);
});

test('eliminator games are validated with the Eliminator game type', () => {
  const { config } = parseConfig(DEMO);
  const elim = { type: 'eliminator', teams: ['P8', 'P9'], game: { home: 'P8', away: 'P9', homeScore: 15, awayScore: 14 } };
  const r = rankStandings(proCut.teams, proCut.games, { ...divisionOptions(config, 'Pro'), resolutions: [elim] });
  assert.equal(r.standings.find((e) => e.team.id === 'P8').rank, 8);
});

test('unknown division throws', () => {
  const { config } = parseConfig(DEMO);
  assert.throws(() => divisionOptions(config, 'Juniors'), /Unknown division/);
});

test('changing points per game changes which scores are valid', () => {
  const { config, errors } = editRow('gameTypes', 0, 'League,15,17,TRUE,15-0');
  assert.deepEqual(errors, []);
  const opts = divisionOptions(config, 'Pro');
  assert.equal(validateScore(league('A', 'B', 15, 13), opts).ok, true);
  assert.equal(validateScore(league('A', 'B', 17, 16), opts).ok, true);
  assert.equal(validateScore(league('A', 'B', 21, 19), opts).ok, false);
});

test('changing WP per win changes the table', () => {
  const { config } = editRow('rules', 0, 'WP per win,3');
  const table = computeTable(teams('A', 'B'), [league('A', 'B', 21, 10)], divisionOptions(config, 'Pro'));
  assert.equal(table.rows.find((r) => r.team.id === 'A').wp, 3);
});

test('changing the tie-breaker order changes the ranking', () => {
  // twoWayH2H: A and B tied on WP; B beat A head-to-head, A has the better PD.
  const top = (config) =>
    rankStandings(twoWayH2H.teams, twoWayH2H.games, divisionOptions(config, 'Pro')).standings[0].team.id;
  assert.equal(top(parseConfig(DEMO).config), 'B');
  assert.equal(top(editRow('divisions', 0, 'Pro,10,partial,5,8,"PD, H2H"').config), 'A');
});

test('tie-breaker names are flexible', () => {
  const { config, errors } = editRow('divisions', 0, 'Pro,10,partial,5,8,"Points scored, head-to-head, points ratio, point difference"');
  assert.deepEqual(errors, []);
  assert.deepEqual(config.divisions[0].tieBreakers, ['PF', 'H2H', 'RATIO', 'PD']);
});

test('columns can be in any order', () => {
  const { errors } = withTab('rules', 'Value,Setting\n2,WP per win\nTRUE,Restart on partial\nFALSE,Rules locked');
  assert.deepEqual(errors, []);
});

test('games per team is filled in for round robins when left blank', () => {
  const { config } = editRow('divisions', 3, 'Women,6,single RR,,4,"H2H, PD"');
  assert.equal(config.divisions[3].gamesPerTeam, 5);
});

// Each bad value must be caught with a message naming the tab, row and problem.
const badConfigs = [
  ['cap not above points to win', 'gameTypes', 0, 'League,21,21,TRUE,21-0', /GameTypes row 2: League: Hard cap \(21\) must be higher/],
  ['hard cap on a first-to game', 'gameTypes', 3, 'Eliminator,15,17,FALSE,15-0', /Hard cap only applies to win-by-2/],
  ['forfeit that is not a valid win', 'gameTypes', 0, 'League,21,25,TRUE,20-0', /Forfeit score is not a valid win/],
  ['badly written forfeit', 'gameTypes', 0, 'League,21,25,TRUE,21 to 0', /must look like 21-0/],
  ['blank points to win', 'gameTypes', 0, 'League,,25,TRUE,21-0', /Points to win is blank/],
  ['win by 2 not TRUE/FALSE', 'gameTypes', 0, 'League,21,25,maybe,21-0', /must be TRUE or FALSE/],
  ['cut line not less than teams', 'divisions', 0, 'Pro,10,partial,5,10,"H2H, PD"', /Divisions row 2: Pro: Cut line 10 must be less than the number of teams \(10\)/],
  ['unknown tie-breaker', 'divisions', 0, 'Pro,10,partial,5,8,"H2H, coin toss"', /Unknown tie-breaker "coin toss"/],
  ['duplicate tie-breaker', 'divisions', 0, 'Pro,10,partial,5,8,"PD, H2H, pd"', /listed more than once/],
  ['blank tie-breakers', 'divisions', 0, 'Pro,10,partial,5,8,', /Tie-breakers is blank/],
  ['blank team count', 'divisions', 0, 'Pro,,partial,5,8,"H2H, PD"', /Teams is blank/],
  ['team count not a number', 'divisions', 0, 'Pro,ten,partial,5,8,"H2H, PD"', /"ten" is not a whole number/],
  ['one team', 'divisions', 0, 'Pro,1,partial,5,,"H2H, PD"', /Teams must be at least 2/],
  ['unknown format', 'divisions', 0, 'Pro,10,swiss,5,8,"H2H, PD"', /Format "swiss"/],
  ['wrong games for single RR', 'divisions', 3, 'Women,5,single RR,3,4,"H2H, PD"', /Games per team must be 4/],
  ['partial with too many games', 'divisions', 0, 'Pro,10,partial,12,8,"H2H, PD"', /more than a full round robin/],
  ['partial with no games per team', 'divisions', 0, 'Pro,10,partial,,8,"H2H, PD"', /Games per team is blank/],
  ['duplicate division', 'divisions', 1, 'pro,8,partial,5,,"H2H, PD"', /listed more than once/],
  ['blank division name', 'divisions', 0, ',10,partial,5,8,"H2H, PD"', /Division name is blank/],
  ['blank WP per win', 'rules', 0, 'WP per win,', /WP per win is blank/],
  ['unknown setting', 'rules', 0, 'Points per win,2', /Unknown setting "Points per win"/],
];

for (const [name, tab, index, line, pattern] of badConfigs) {
  test(`rejects ${name}`, () => {
    const result = editRow(tab, index, line);
    assert.equal(result.config, null);
    assert.ok(messages(result).some((m) => pattern.test(m)), messages(result).join('\n'));
  });
}

test('rejects a missing required game type', () => {
  const result = withTab('gameTypes', 'Type,Points to win,Hard cap,Win by 2,Forfeit score\nLeague,21,25,TRUE,21-0');
  assert.ok(messages(result).includes('GameTypes: Missing required game type "eliminator".'));
});

test('rejects a missing column', () => {
  const result = withTab('divisions', 'Division,Teams,Format,Games per team,Cut line\nPro,10,partial,5,8');
  assert.ok(messages(result).includes('Divisions row 1: Missing column "Tie-breakers".'));
});

test('rejects a missing setting', () => {
  const result = withTab('rules', 'Setting,Value\nWP per win,2\nRules locked,FALSE');
  assert.ok(messages(result).includes('Rules: Missing setting "Restart on partial".'));
});

test('rejects an empty or missing tab', () => {
  const result = parseConfig({ ...DEMO, divisions: undefined });
  assert.ok(messages(result).includes('Divisions: Tab is empty or missing.'));
});

test('reports every problem at once, not just the first', () => {
  const lines = DEMO.divisions.trim().split('\n');
  lines[1] = 'Pro,10,partial,5,10,"H2H, coin toss"';
  const result = withTab('divisions', lines.join('\n'));
  assert.equal(result.errors.length, 2);
});
