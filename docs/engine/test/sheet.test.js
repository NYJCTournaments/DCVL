import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSheet, parseRound, normTime, normDate, safeUrl, timeValue } from '../sheet.js';

test('times in every Google Sheets format become "9:00 AM"', () => {
  assert.equal(normTime('9:00:00 AM'), '9:00 AM');
  assert.equal(normTime('9:00 AM'), '9:00 AM');
  assert.equal(normTime('13:30'), '1:30 PM');
  assert.equal(normTime('13:30:00'), '1:30 PM');
  assert.equal(normTime('12:15 PM'), '12:15 PM');
  assert.equal(normTime('12:15 AM'), '12:15 AM');
  assert.equal(normTime('0.375'), '9:00 AM');
  assert.equal(normTime('noon-ish'), 'noon-ish');
  assert.equal(normTime(''), '');
  assert.ok(timeValue('8:30 AM') < timeValue('1:00 PM'));
  assert.equal(timeValue('TBD'), Infinity);
});

test('dates become ISO; unknown text is kept', () => {
  assert.equal(normDate('2/7/2027'), '2027-02-07');
  assert.equal(normDate('2027-2-7'), '2027-02-07');
  assert.equal(normDate('Date(2027,1,7)'), '2027-02-07');
  assert.equal(normDate('Rain date'), 'Rain date');
});

test('only https links survive', () => {
  assert.equal(safeUrl('https://example.com/logo.png'), 'https://example.com/logo.png');
  assert.equal(safeUrl('http://example.com'), '');
  assert.equal(safeUrl('javascript:alert(1)'), '');
  assert.equal(safeUrl('https://x.com/"><script>'), '');
  assert.equal(safeUrl(''), '');
});

test('round names', () => {
  assert.equal(parseRound('League').gameType, 'league');
  assert.equal(parseRound('').key, 'League');
  assert.equal(parseRound('QF3').key, 'QF3');
  assert.equal(parseRound('Quarter-final 2').key, 'QF2');
  assert.equal(parseRound('SF 1').key, 'SF1');
  assert.equal(parseRound('Final G1').gameType, 'playoff');
  assert.equal(parseRound('Final Game 3').gameType, 'final game 3');
  assert.equal(parseRound('Final').key, 'F1');
  assert.equal(parseRound('Eliminator').gameType, 'playoff');
  assert.equal(parseRound('Tie-break').gameType, 'eliminator');
  assert.equal(parseRound('Chit').kind, 'chit');
  assert.equal(parseRound('QF5'), null);
  assert.equal(parseRound('Semis'), null);
});

test('reads only whitelisted columns; private columns never come through', () => {
  const s = parseSheet({
    Players: 'Division,Team,Player,Jersey,Phone,Email\nPro,Pro A,Alex P.,7,555-0100,a@example.com\n',
  });
  assert.deepEqual(s.players, [{ division: 'Pro', team: 'Pro A', name: 'Alex P.', jersey: '7' }]);
  assert.ok(!JSON.stringify(s).includes('555-0100'));
  assert.ok(!JSON.stringify(s).includes('example.com'));
});

test('columns found by name in any order; scores and forfeits parsed', () => {
  const s = parseSheet({
    Schedule: 'Away,Home,Round,Division,Away Score,Home Score,Time,Forfeit\nB,A,League,Pro,19,21,9:00:00 AM,\nD,C,QF1,Pro,,,13:00,\nF,E,League,Pro,0,21,,TRUE\n',
  });
  assert.equal(s.problems.length, 0);
  const [g1, g2, g3] = s.schedule;
  assert.deepEqual([g1.home, g1.away, g1.homeScore, g1.awayScore, g1.time, g1.played], ['A', 'B', 21, 19, '9:00 AM', true]);
  assert.equal(g2.played, false);
  assert.equal(g2.round.key, 'QF1');
  assert.equal(g3.forfeit, true);
  assert.equal(g1.id, 'row 2');
});

test('a misnamed tab (Google returns the first tab instead) is reported, not shown', () => {
  const s = parseSheet({ Sponsors: 'Division,Team\nPro,Pro A\n' });
  assert.equal(s.sponsors.length, 0);
  assert.match(s.problems[0].message, /Missing columns "Company", "Names".*named exactly "Sponsors"/);
});

test('unknown round and duplicate team are reported', () => {
  const s = parseSheet({
    Teams: 'Division,Team\nPro,Pro A\nPro,pro a\n',
    Schedule: 'Division,Round,Home,Away,Home Score,Away Score\nPro,Semis,A,B,,\n',
  });
  assert.equal(s.teams.length, 1);
  assert.equal(s.schedule.length, 0);
  assert.equal(s.problems.length, 2);
});

test('event settings, team sponsors and rule documents', () => {
  const s = parseSheet({
    Event: 'Setting,Value\nName,DCVL 2027\nSubtitle,Spike it\nRain Date,Feb 14\nSecret thing,xyz\n',
    Sponsors: 'Division,Team,Company,Names,Phone\nPro,Pro A,Acme,Raj & Priya P.,555-0100\nPro,Pro A,Beta Co,,\n,,Title Corp,Sam S.,\nPro,Pro B,,,\n',
    Rules: 'Title,Google Doc URL\nRules,https://docs.google.com/document/d/abc/pub\nBad,javascript:alert(1)\n',
  });
  assert.deepEqual(s.event, { name: 'DCVL 2027', subtitle: 'Spike it', rainDate: 'Feb 14' });
  assert.deepEqual(s.sponsors, [
    { division: 'Pro', team: 'Pro A', company: 'Acme', names: 'Raj & Priya P.' },
    { division: 'Pro', team: 'Pro A', company: 'Beta Co', names: '' },
    { division: '', team: '', company: 'Title Corp', names: 'Sam S.' },
  ]);
  assert.ok(!JSON.stringify(s.sponsors).includes('555'));
  assert.deepEqual(s.rules, [{ division: '', title: 'Rules', link: 'https://docs.google.com/document/d/abc/pub' }]);
  assert.match(s.problems[0].message, /must start with https/);
});

test('missing tabs are simply empty', () => {
  const s = parseSheet({});
  assert.deepEqual([s.teams, s.players, s.schedule, s.sponsors, s.rules, s.problems], [[], [], [], [], [], []]);
});
