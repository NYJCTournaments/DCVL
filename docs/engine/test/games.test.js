import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseGames, gamesForDivision, teamsFromGames } from '../games.js';
import { parseConfig, divisionOptions } from '../config.js';
import { rankStandings } from '../tiebreak.js';

const demo = (name) => readFileSync(new URL(`../../data/demo/${name}.csv`, import.meta.url), 'utf8');

test('reads games, defaults Type to league, reads Forfeit', () => {
  const { games, errors } = parseGames(
    'Division,Home,Away,Home score,Away score,Type,Forfeit\nPro,A,B,21,19,,\nPro,C,D,21,0,League,TRUE\nPro,A,C,25,20,Playoff,',
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(games.map((g) => [g.row, g.type, g.home, g.homeScore, g.awayScore, g.forfeit]), [
    [2, 'league', 'A', 21, 19, false],
    [3, 'league', 'C', 21, 0, true],
    [4, 'playoff', 'A', 25, 20, false],
  ]);
});

test('Type and Forfeit columns are optional; column order does not matter', () => {
  const { games, errors } = parseGames('Away score,Home score,Away,Home,Division\n19,21,B,A,Pro');
  assert.deepEqual(errors, []);
  assert.deepEqual([games[0].home, games[0].homeScore, games[0].type, games[0].forfeit], ['A', 21, 'league', false]);
});

test('games with no scores yet are skipped as unplayed', () => {
  const { games, unplayed } = parseGames('Division,Home,Away,Home score,Away score\nPro,A,B,,\nPro,C,D,21,10');
  assert.equal(games.length, 1);
  assert.equal(unplayed, 1);
});

test('half-entered or non-numeric scores are kept so they get rejected with a reason', () => {
  const { games } = parseGames('Division,Home,Away,Home score,Away score\nPro,A,B,21,\nPro,C,D,2l,19');
  assert.equal(games[0].awayScore, undefined);
  assert.ok(Number.isNaN(games[1].homeScore));
});

test('missing required column is an error', () => {
  const { errors } = parseGames('Division,Home,Away,Home score\nPro,A,B,21');
  assert.deepEqual(errors, [{ tab: 'Games', row: 1, message: 'Missing column "Away score".' }]);
});

test('empty tab is an error', () => {
  assert.equal(parseGames('').errors[0].message, 'Tab is empty or missing.');
});

test('filters by division and lists teams in order of appearance', () => {
  const { games } = parseGames('Division,Home,Away,Home score,Away score\nPro,A,B,21,19\nwomen,C,D,21,5\nPro,B,E,21,5');
  const pro = gamesForDivision(games, 'PRO');
  assert.equal(pro.length, 2);
  assert.deepEqual(teamsFromGames(pro).map((t) => t.id), ['A', 'B', 'E']);
});

// The Rules page sample must keep showing each tie-breaker situation.
test('demo sample games show the intended situations under the 2027 rules', () => {
  const { config } = parseConfig({ rules: demo('Rules'), gameTypes: demo('GameTypes'), divisions: demo('Divisions') });
  const { games, errors } = parseGames(demo('Games'));
  assert.deepEqual(errors, []);
  const rank = (division) => {
    const g = gamesForDivision(games, division);
    const r = rankStandings(teamsFromGames(g), g, divisionOptions(config, division));
    assert.deepEqual(r.rejected, [], `${division} sample has invalid games`);
    return r.standings.map((e) => [e.team.id, e.rank, e.status === 'RANKED' ? e.decidedBy.rule : e.status]);
  };

  assert.deepEqual(rank('Pro'), [
    ['Pro A', 1, 'PD'], ['Pro B', null, 'CHIT_REQUIRED'], ['Pro C', null, 'CHIT_REQUIRED'], ['Pro D', 4, 'PD'],
    ['Pro E', 5, 'PD'], ['Pro F', 6, 'PD'], ['Pro G', 7, 'PD'], ['Pro H', null, 'ELIMINATOR_REQUIRED'],
    ['Pro I', null, 'ELIMINATOR_REQUIRED'], ['Pro J', 10, 'PD'],
  ]);
  assert.deepEqual(rank('Masters'), [
    ['Masters A', 1, 'PD'], ['Masters B', 2, 'H2H'], ['Masters C', 3, 'H2H'], ['Masters G', 4, 'PD'],
    ['Masters E', 5, 'PD'], ['Masters F', 6, 'PD'], ['Masters H', 7, 'PD'], ['Masters D', 8, 'WP'],
  ]);
  assert.deepEqual(rank('Next Gen Boys'), [
    ['Boys A', null, 'ELIMINATOR_REQUIRED'], ['Boys B', null, 'ELIMINATOR_REQUIRED'], ['Boys C', 3, 'WP'],
  ]);
  assert.deepEqual(rank('Women'), [
    ['Women B', 1, 'H2H'], ['Women A', 2, 'H2H'], ['Women D', 3, 'H2H'], ['Women C', 4, 'H2H'], ['Women E', 5, 'WP'],
  ]);
});
