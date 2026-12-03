import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankStandings } from '../tiebreak.js';
import {
  teams, league, pfVsPd, ratioVsPd, restartVsContinue, twoWayH2H, twoWayNeverMet, boysSweep, boysSplit, threeWayPd, partialPd, proCut, womenCut, boysCut,
} from './fixtures.js';

function rank(fixture, options) {
  return rankStandings(fixture.teams, fixture.games, options);
}

// [teamId, rank, rule] for each entry, in standings order.
function summary(result) {
  return result.standings.map((e) => [e.team.id, e.rank, e.decidedBy.rule]);
}

function entry(result, id) {
  return result.standings.find((e) => e.team.id === id);
}

test('step 1: WP alone decides when nobody is tied', () => {
  const r = rankStandings(teams('A', 'B', 'C'), [league('A', 'B', 21, 19), league('A', 'C', 21, 19), league('B', 'C', 21, 5)]);
  // B has better PD than A (+14 vs +4), but WP comes first.
  assert.deepEqual(summary(r), [['A', 1, 'WP'], ['B', 2, 'WP'], ['C', 3, 'WP']]);
  assert.equal(entry(r, 'A').decidedBy.detail, '4 WP');
});

test('2-way H2H: winner ranks higher despite worse PD', () => {
  const r = rank(twoWayH2H);
  assert.deepEqual(summary(r), [
    ['B', 1, 'H2H'], ['A', 2, 'H2H'], ['D', 3, 'H2H'], ['C', 4, 'H2H'],
  ]);
  assert.match(entry(r, 'B').decidedBy.detail, /beat Team A head-to-head \(21–19\)/);
});

test('2-way never met: H2H skipped, PD decides', () => {
  const r = rank(twoWayNeverMet);
  assert.deepEqual(summary(r), [
    ['A', 1, 'PD'], ['B', 2, 'PD'], ['C', 3, 'PD'], ['D', 4, 'PD'],
  ]);
  assert.match(entry(r, 'A').decidedBy.detail, /never met/);
});

test('Boys 2–0: sweep decides H2H despite worse PD', () => {
  const r = rank(boysSweep, { cutLines: [1] });
  assert.deepEqual(summary(r), [['A', 1, 'H2H'], ['B', 2, 'H2H'], ['C', 3, 'WP']]);
  assert.match(entry(r, 'A').decidedBy.detail, /21–19, 21–19/);
});

test('Boys 1–1: split skips H2H, PD decides', () => {
  const r = rank(boysSplit, { cutLines: [1] });
  assert.deepEqual(summary(r), [['B', 1, 'PD'], ['A', 2, 'PD'], ['C', 3, 'WP']]);
  assert.match(entry(r, 'B').decidedBy.detail, /split 1–1/);
});

test('3-way: PD only, head-to-head ignored', () => {
  const r = rank(threeWayPd);
  // B beat C, but C has better PD.
  assert.deepEqual(summary(r), [['A', 1, 'PD'], ['C', 2, 'PD'], ['B', 3, 'PD']]);
  assert.match(entry(r, 'C').decidedBy.detail, /head-to-head not used/);
});

test('partial PD resolution: remaining pair restarts at H2H', () => {
  const r = rank(partialPd);
  assert.deepEqual(summary(r), [['A', 1, 'PD'], ['B', 2, 'H2H'], ['C', 3, 'H2H'], ['D', 4, 'WP']]);
  assert.match(entry(r, 'B').decidedBy.detail, /restarted at head-to-head/);
});

test('partial PD resolution with restart off: pair needs a chit draw', () => {
  const r = rank(partialPd, { restartOnPartial: false });
  const b = entry(r, 'B');
  assert.equal(b.status, 'CHIT_REQUIRED');
  assert.equal(b.rank, null);
  assert.deepEqual(b.tiedPositions, [2, 3]);
  assert.deepEqual(b.tiedWith, ['C']);
  assert.equal(entry(r, 'D').rank, 4);
});

test('chit draw resolves a tie away from any cut and is logged', () => {
  const chit = { type: 'chit', teams: ['B', 'C'], order: ['C', 'B'], enteredBy: 'Organizer', enteredAt: '2027-02-07T15:00' };
  const r = rank(partialPd, { restartOnPartial: false, resolutions: [chit] });
  assert.deepEqual(summary(r), [['A', 1, 'PD'], ['C', 2, 'CHIT'], ['B', 3, 'CHIT'], ['D', 4, 'WP']]);
  assert.match(entry(r, 'C').decidedBy.detail, /chit draw entered by Organizer at 2027-02-07T15:00/);
  assert.deepEqual(r.resolutionsApplied, [chit]);
  assert.deepEqual(r.warnings, []);
});

test('chit draw with a bad order is ignored with a warning', () => {
  const chit = { type: 'chit', teams: ['B', 'C'], order: ['C', 'C'] };
  const r = rank(partialPd, { restartOnPartial: false, resolutions: [chit] });
  assert.equal(entry(r, 'B').status, 'CHIT_REQUIRED');
  assert.equal(r.warnings.length, 1);
});

test('Pro 8/9 cut: tie across the cut needs an eliminator; tie above it needs a chit', () => {
  const r = rank(proCut, { cutLines: [8] });
  const ids = (status) => r.standings.filter((e) => e.status === status).map((e) => e.team.id);
  assert.deepEqual(ids('ELIMINATOR_REQUIRED'), ['P8', 'P9']);
  assert.deepEqual(ids('CHIT_REQUIRED'), ['P2', 'P3']);
  assert.deepEqual(entry(r, 'P8').tiedPositions, [8, 9]);
  assert.match(entry(r, 'P8').decidedBy.detail, /8\/9 cut, eliminator game required/);
  assert.deepEqual(
    r.standings.filter((e) => e.status === 'RANKED').map((e) => [e.team.id, e.rank]),
    [['P1', 1], ['P4', 4], ['P5', 5], ['P6', 6], ['P7', 7], ['P10', 10]],
  );
});

test('Pro 8/9 cut: chit draw is not allowed across the cut', () => {
  const chit = { type: 'chit', teams: ['P8', 'P9'], order: ['P8', 'P9'] };
  const r = rank(proCut, { cutLines: [8], resolutions: [chit] });
  assert.equal(entry(r, 'P8').status, 'ELIMINATOR_REQUIRED');
  assert.equal(r.resolutionsApplied.length, 0);
  assert.match(r.warnings[0], /Chit draw .* ignored/);
});

test('Pro 8/9 cut: eliminator result places the tied teams', () => {
  const elim = { type: 'eliminator', teams: ['P9', 'P8'], game: { home: 'P8', away: 'P9', homeScore: 13, awayScore: 15 } };
  const r = rank(proCut, { cutLines: [8], resolutions: [elim] });
  assert.deepEqual([entry(r, 'P9').rank, entry(r, 'P8').rank], [8, 9]);
  assert.equal(entry(r, 'P9').decidedBy.rule, 'ELIMINATOR');
  assert.match(entry(r, 'P9').decidedBy.detail, /won eliminator 15–13/);
  assert.match(entry(r, 'P8').decidedBy.detail, /lost eliminator 15–13/);
  assert.deepEqual(r.resolutionsApplied, [elim]);
});

test('Pro 8/9 cut: invalid eliminator score is rejected', () => {
  const elim = { type: 'eliminator', teams: ['P8', 'P9'], game: { home: 'P8', away: 'P9', homeScore: 16, awayScore: 14 } };
  const r = rank(proCut, { cutLines: [8], resolutions: [elim] });
  assert.equal(entry(r, 'P8').status, 'ELIMINATOR_REQUIRED');
  assert.match(r.warnings[0], /Eliminator game .* rejected/);
});

test('Women 4/5 cut: tie across the cut needs an eliminator', () => {
  const r = rank(womenCut, { cutLines: [4] });
  assert.equal(entry(r, 'W2').status, 'ELIMINATOR_REQUIRED');
  assert.equal(entry(r, 'W4').status, 'ELIMINATOR_REQUIRED');
  assert.deepEqual(entry(r, 'W2').tiedPositions, [4, 5]);
  assert.equal(entry(r, 'W5').rank, 3);
});

test('tie ending exactly on the cut line does not need an eliminator', () => {
  // Both tied teams are at positions 4–5 and 1–5 qualify: seeding only, so chit.
  const r = rank(womenCut, { cutLines: [5] });
  assert.equal(entry(r, 'W2').status, 'CHIT_REQUIRED');
  assert.equal(entry(r, 'W4').status, 'CHIT_REQUIRED');
});

test('Boys 1/2 cut: 1–1 split with equal PD needs an eliminator', () => {
  const r = rank(boysCut, { cutLines: [1] });
  assert.equal(entry(r, 'A').status, 'ELIMINATOR_REQUIRED');
  assert.equal(entry(r, 'B').status, 'ELIMINATOR_REQUIRED');
  assert.deepEqual(entry(r, 'A').tiedPositions, [1, 2]);
  assert.match(entry(r, 'A').decidedBy.detail, /split 1–1.*PD equal \(\+22\).*1\/2 cut/);
  assert.deepEqual([entry(r, 'C').rank, entry(r, 'C').decidedBy.rule], [3, 'WP']);
});

test('3+ team eliminator can be entered as an order', () => {
  // Three teams in a 21–19 cycle: identical WP and PD, tied across a 2/3 cut.
  const games = [league('A', 'B', 21, 19), league('B', 'C', 21, 19), league('C', 'A', 21, 19)];
  const elim = { type: 'eliminator', teams: ['A', 'B', 'C'], order: ['C', 'A', 'B'] };
  const r = rankStandings(teams('A', 'B', 'C'), games, { cutLines: [2], resolutions: [elim] });
  assert.deepEqual(summary(r), [['C', 1, 'ELIMINATOR'], ['A', 2, 'ELIMINATOR'], ['B', 3, 'ELIMINATOR']]);
});

test('unmatched resolution produces a warning', () => {
  const r = rank(twoWayH2H, { resolutions: [{ type: 'chit', teams: ['A', 'C'], order: ['A', 'C'] }] });
  assert.match(r.warnings[0], /not applied: no matching tie/);
});

test('configurable: head-to-head removed, PD decides', () => {
  const r = rank(twoWayH2H, { tieBreakers: ['PD'] });
  assert.deepEqual(summary(r).slice(0, 2), [['A', 1, 'PD'], ['B', 2, 'PD']]);
});

test('configurable: points scored before PD reverses the order', () => {
  assert.deepEqual(summary(rank(pfVsPd)).slice(0, 2), [['A', 1, 'PD'], ['B', 2, 'PD']]);
  const r = rank(pfVsPd, { tieBreakers: ['PF', 'PD'] });
  assert.deepEqual(summary(r).slice(0, 2), [['B', 1, 'PF'], ['A', 2, 'PF']]);
  assert.match(entry(r, 'B').decidedBy.detail, /points scored 25/);
});

test('configurable: points ratio', () => {
  assert.deepEqual(summary(rank(ratioVsPd)).slice(0, 3), [['B', 1, 'PD'], ['A', 2, 'PD'], ['E', 3, 'PD']]);
  const r = rank(ratioVsPd, { tieBreakers: ['RATIO'] });
  assert.deepEqual(summary(r).slice(0, 3), [['A', 1, 'RATIO'], ['B', 2, 'RATIO'], ['E', 3, 'RATIO']]);
  assert.match(entry(r, 'A').decidedBy.detail, /points ratio 2\.100/);
});

test('configurable: ratio handles teams that conceded no points', () => {
  // C never played (0/0); D won 21–0 (no points conceded) and ranks first.
  const r = rankStandings(teams('C', 'D', 'X'), [league('D', 'X', 21, 0)], { tieBreakers: ['RATIO'] });
  assert.deepEqual(summary(r)[0], ['D', 1, 'WP']);
  const tied = rankStandings(teams('A', 'B', 'X', 'Y'), [league('A', 'X', 21, 0), league('B', 'Y', 21, 10)], { tieBreakers: ['RATIO'] });
  assert.deepEqual(summary(tied).slice(0, 2), [['A', 1, 'RATIO'], ['B', 2, 'RATIO']]);
});

test('configurable: restart sends the still-tied pair back to head-to-head', () => {
  const r = rank(restartVsContinue, { tieBreakers: ['H2H', 'PD', 'PF'] });
  assert.deepEqual(summary(r), [['A', 1, 'PD'], ['B', 2, 'H2H'], ['C', 3, 'H2H'], ['D', 4, 'WP']]);
});

test('configurable: with restart off the pair continues to the next criterion', () => {
  const r = rank(restartVsContinue, { tieBreakers: ['H2H', 'PD', 'PF'], restartOnPartial: false });
  assert.deepEqual(summary(r), [['A', 1, 'PD'], ['C', 2, 'PF'], ['B', 3, 'PF'], ['D', 4, 'WP']]);
  assert.match(entry(r, 'C').decidedBy.detail, /still tied on PD \+10 \(Team B, Team C\); points scored 63/);
});

test('unknown tie-breaker throws', () => {
  assert.throws(() => rank(twoWayH2H, { tieBreakers: ['H2H', 'COIN'] }), /Unknown tie-breaker: COIN/);
});

test('every ranked position is explainable', () => {
  for (const fixture of [twoWayH2H, twoWayNeverMet, boysSweep, boysSplit, threeWayPd, partialPd, proCut, womenCut, boysCut]) {
    for (const e of rank(fixture).standings) {
      assert.ok(e.decidedBy.rule, `${e.team.id} has no rule`);
      assert.ok(e.decidedBy.detail.length > 0, `${e.team.id} has no detail`);
    }
  }
});
