import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateScore } from '../scoring.js';

function check(type, homeScore, awayScore, extra = {}) {
  return validateScore({ type, homeScore, awayScore, ...extra });
}

const cases = {
  league: {
    valid: [[21, 0], [21, 19], [22, 20], [23, 21], [24, 22], [25, 23], [25, 24], [19, 21], [24, 25]],
    invalid: [[21, 20], [20, 18], [22, 19], [24, 21], [25, 22], [26, 24], [26, 25], [21, 21]],
  },
  playoff25: {
    valid: [[25, 0], [25, 23], [26, 24], [29, 27], [30, 28], [30, 29], [29, 30]],
    invalid: [[21, 19], [25, 24], [27, 24], [30, 27], [31, 29], [25, 25]],
  },
  to15: {
    valid: [[15, 0], [15, 13], [15, 14], [14, 15]],
    invalid: [[14, 12], [16, 14], [17, 15], [15, 15]],
  },
};

for (const [type, { valid, invalid }] of Object.entries(cases)) {
  for (const [h, a] of valid) {
    test(`${type}: ${h}–${a} is valid`, () => {
      const r = check(type, h, a);
      assert.equal(r.ok, true, r.errors.join(' '));
      assert.equal(r.winner, h > a ? 'home' : 'away');
    });
  }
  for (const [h, a] of invalid) {
    test(`${type}: ${h}–${a} is rejected with a reason`, () => {
      const r = check(type, h, a);
      assert.equal(r.ok, false);
      assert.equal(r.winner, null);
      assert.equal(r.errors.length, 1);
    });
  }
}

test('rejects non-integer, negative and string scores', () => {
  assert.equal(check('league', 21.5, 10).ok, false);
  assert.equal(check('league', 21, -1).ok, false);
  assert.equal(check('league', '21', 10).ok, false);
  assert.equal(check('league', 21, undefined).ok, false);
});

test('rejects unknown game type', () => {
  const r = check('beach', 21, 10);
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /Unknown game type/);
});

test('forfeit: league 21–0 and 0–21 accepted, other scores rejected', () => {
  assert.equal(check('league', 21, 0, { forfeit: true }).winner, 'home');
  assert.equal(check('league', 0, 21, { forfeit: true }).winner, 'away');
  assert.equal(check('league', 25, 0, { forfeit: true }).ok, false);
  assert.equal(check('league', 21, 5, { forfeit: true }).ok, false);
});

test('forfeit: playoff recorded as 25–0', () => {
  assert.equal(check('playoff25', 25, 0, { forfeit: true }).ok, true);
  assert.equal(check('playoff25', 21, 0, { forfeit: true }).ok, false);
});

test('forfeit scores are configurable', () => {
  const r = validateScore(
    { type: 'league', homeScore: 15, awayScore: 0, forfeit: true },
    { forfeitScores: { league: [15, 0] } },
  );
  assert.equal(r.ok, true);
});
