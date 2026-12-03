import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeTable } from '../standings.js';
import { teams, league, twoWayH2H } from './fixtures.js';

function row(table, id) {
  return table.rows.find((r) => r.team.id === id);
}

test('computes W, L, WP, PF, PA, PD', () => {
  const table = computeTable(twoWayH2H.teams, twoWayH2H.games);
  assert.deepEqual(
    (({ played, wins, losses, wp, pf, pa, pd }) => ({ played, wins, losses, wp, pf, pa, pd }))(row(table, 'A')),
    { played: 3, wins: 2, losses: 1, wp: 4, pf: 61, pa: 31, pd: 30 },
  );
  assert.equal(row(table, 'B').pd, 2);
  assert.equal(table.rejected.length, 0);
});

test('only league games count toward standings', () => {
  const games = [
    league('A', 'B', 21, 10),
    { type: 'playoff25', home: 'B', away: 'A', homeScore: 25, awayScore: 0 },
    { type: 'to15', home: 'B', away: 'A', homeScore: 15, awayScore: 0 },
  ];
  const table = computeTable(teams('A', 'B'), games);
  assert.equal(row(table, 'B').wp, 0);
  assert.equal(row(table, 'B').pd, -11);
  assert.equal(table.accepted.length, 1);
});

test('invalid scores are rejected and excluded', () => {
  const games = [league('A', 'B', 21, 20), league('A', 'B', 21, 19)];
  const table = computeTable(teams('A', 'B'), games);
  assert.equal(table.rejected.length, 1);
  assert.equal(table.rejected[0].game, games[0]);
  assert.equal(row(table, 'A').played, 1);
  assert.equal(row(table, 'A').pd, 2);
});

test('games with unknown teams or a team playing itself are rejected', () => {
  const table = computeTable(teams('A', 'B'), [league('A', 'Z', 21, 10), league('A', 'A', 21, 10)]);
  assert.equal(table.rejected.length, 2);
  assert.equal(row(table, 'A').played, 0);
});

test('forfeit gives 2 WP and counts as 21–0 in PD', () => {
  const table = computeTable(teams('A', 'B'), [league('A', 'B', 21, 0, { forfeit: true })]);
  assert.equal(row(table, 'A').wp, 2);
  assert.equal(row(table, 'A').pd, 21);
  assert.equal(row(table, 'B').pd, -21);
});

test('teams with no games appear with zeros', () => {
  const table = computeTable(teams('A', 'B', 'C'), [league('A', 'B', 21, 10)]);
  assert.equal(row(table, 'C').played, 0);
  assert.equal(row(table, 'C').wp, 0);
});
