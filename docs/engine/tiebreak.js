// Standings with the DCVL tie-breaker ladder (CLAUDE.md "Standings & tie-breakers").
// Every position records the rule that decided it, so the UI can explain it.
//
//   1. WP.
//   2. Teams tied on WP go through the configured tie-breaker list in order
//      (default ['H2H', 'PD'], the 2027 rules):
//        H2H   — only for exactly two tied teams, only if one won every meeting
//                (skipped if they never met or split, e.g. Boys 1–1).
//        PD    — points scored − conceded, league games only.
//        PF    — points scored.
//        RATIO — points scored ÷ points conceded.
//   3. A criterion that separates some but not all: the still-tied subgroup
//      restarts at the top of the list (restartOnPartial, default true),
//      otherwise it continues with the next criterion.
//   4. Still tied: chit draw entered by the organizer (resolutions).
//   5. Still tied across a cut line: no chit; eliminator game required.

import { computeTable } from './standings.js';
import { validateScore } from './scoring.js';

export const TIE_BREAKERS = {
  H2H: 'head-to-head',
  PD: 'PD',
  PF: 'points scored',
  RATIO: 'points ratio',
};

const METRICS = {
  PD: { value: (r) => r.pd, show: signed },
  PF: { value: (r) => r.pf, show: String },
  RATIO: { value: ratio, show: (v) => (v === Infinity ? '(no points conceded)' : v.toFixed(3)) },
};

// options:
//   tieBreakers: ordered list from TIE_BREAKERS keys (default ['H2H', 'PD']).
//   cutLines: [8] means positions 1–8 qualify, 9+ do not (Pro 8/9, Women 4/5, Boys 1/2).
//   restartOnPartial: boolean (default true).
//   resolutions: organizer entries for ties the rules can't break:
//     { type: 'chit', teams: [ids], order: [ids], note?, enteredBy?, enteredAt? }
//     { type: 'eliminator', teams: [ids], game: { home, away, homeScore, awayScore, type? } }
//     { type: 'eliminator', teams: [ids], order: [ids] }  (3+ team eliminator, format TBD)
//   eliminatorType: game type used to validate eliminator games (default 'to15').
//
// Returns { standings, rejected, warnings, resolutionsApplied }. Each standings entry:
//   { rank, status, team, row, decidedBy: { rule, detail }, tiedPositions?, tiedWith? }
//   status: 'RANKED' | 'CHIT_REQUIRED' | 'ELIMINATOR_REQUIRED'; rank is null unless RANKED.
//   rule: 'WP' | 'H2H' | 'PD' | 'PF' | 'RATIO' | 'CHIT' | 'ELIMINATOR' | 'TIED'.
export function rankStandings(teams, games, options = {}) {
  const { cutLines = [], restartOnPartial = true, resolutions = [], tieBreakers = ['H2H', 'PD'] } = options;
  const unknown = tieBreakers.filter((t) => !(t in TIE_BREAKERS));
  if (unknown.length) throw new Error(`Unknown tie-breaker: ${unknown.join(', ')}`);
  const { rows, accepted, rejected } = computeTable(teams, games, options);
  const ladder = { tieBreakers, restartOnPartial, games: accepted };
  const warnings = [];
  const used = new Set(); // resolutions that matched a tie (applied or not)
  const resolutionsApplied = [];

  const slots = [];
  for (const group of groupByDesc(rows, (r) => r.wp)) {
    if (group.length === 1) {
      slots.push(slot(group, 'WP', `${group[0].wp} WP`));
    } else {
      const context = `Tied on ${group[0].wp} WP (${names(group)})`;
      slots.push(...resolveTie(group, ladder, context));
    }
  }

  const standings = [];
  let position = 1;
  for (const s of slots) {
    if (s.rows.length === 1) {
      standings.push(ranked(s.rows[0], position, s.rule, s.detail));
      position += 1;
      continue;
    }

    const first = position;
    const last = position + s.rows.length - 1;
    const ids = s.rows.map((r) => r.team.id);
    const cut = cutLines.find((c) => c >= first && c < last);

    if (cut !== undefined) {
      const chit = findResolution(resolutions, 'chit', ids);
      if (chit) {
        used.add(chit);
        warnings.push(`Chit draw for ${names(s.rows)} ignored: the tie crosses the ${cut}/${cut + 1} cut, so an eliminator is required.`);
      }
      const elim = findResolution(resolutions, 'eliminator', ids);
      if (elim) used.add(elim);
      const order = elim && eliminatorOrder(elim, ids, options, warnings);
      if (order) {
        resolutionsApplied.push(elim);
        order.forEach((id, i) => {
          const row = s.rows.find((r) => r.team.id === id);
          standings.push(ranked(row, first + i, 'ELIMINATOR', `${s.detail}; ${eliminatorDetail(elim, row, i)}`));
        });
      } else {
        for (const row of s.rows) {
          standings.push(unresolved(row, 'ELIMINATOR_REQUIRED', s, [first, last],
            `${s.detail}; tie crosses the ${cut}/${cut + 1} cut, eliminator game required`));
        }
      }
    } else {
      const chit = findResolution(resolutions, 'chit', ids);
      if (chit) used.add(chit);
      const order = chit && checkOrder(chit, ids, warnings);
      if (order) {
        resolutionsApplied.push(chit);
        const by =[chit.enteredBy && `entered by ${chit.enteredBy}`, chit.enteredAt && `at ${chit.enteredAt}`]
          .filter(Boolean).join(' ');
        order.forEach((id, i) => {
          const row = s.rows.find((r) => r.team.id === id);
          standings.push(ranked(row, first + i, 'CHIT',
            `${s.detail}; chit draw${by ? ` ${by}` : ''}${chit.note ? ` (${chit.note})` : ''}`));
        });
      } else {
        for (const row of s.rows) {
          standings.push(unresolved(row, 'CHIT_REQUIRED', s, [first, last], `${s.detail}; chit draw required`));
        }
      }
    }
    position = last + 1;
  }

  for (const r of resolutions) {
    if (!used.has(r)) warnings.push(`${r.type} entry for ${(r.teams ?? []).join(', ')} not applied: no matching tie.`);
  }
  return { standings, rejected, warnings, resolutionsApplied };
}

// Steps 2–3 for a group tied on WP: walk the tie-breaker list from `from`.
// Recursion always runs on a strictly smaller subgroup, so it terminates.
function resolveTie(group, ladder, context, from = 0) {
  const { tieBreakers, restartOnPartial, games } = ladder;
  let notes = context;
  for (let i = from; i < tieBreakers.length; i++) {
    const criterion = tieBreakers[i];

    if (criterion === 'H2H') {
      if (group.length !== 2) {
        notes += `; ${group.length} teams tied, head-to-head not used`;
        continue;
      }
      const [a, b] = group;
      const h2h = headToHead(a, b, games);
      if (h2h.winner) {
        const [w, l] = h2h.winner === a ? [a, b] : [b, a];
        return [
          slot([w], 'H2H', `${notes}; beat ${l.team.name} head-to-head (${h2h.scores})`),
          slot([l], 'H2H', `${notes}; lost head-to-head to ${w.team.name} (${h2h.scores})`),
        ];
      }
      notes += `; ${h2h.reason}`;
      continue;
    }

    const metric = METRICS[criterion];
    const label = TIE_BREAKERS[criterion];
    const groups = groupByDesc(group, metric.value);
    if (groups.length === 1) {
      notes += `; ${label} equal (${metric.show(metric.value(group[0]))})`;
      continue;
    }
    const out = [];
    for (const g of groups) {
      const shown = metric.show(metric.value(g[0]));
      if (g.length === 1) {
        out.push(slot(g, criterion, `${notes}; ${label} ${shown}`));
      } else if (restartOnPartial) {
        out.push(...resolveTie(g, ladder,
          `${notes}; still tied on ${label} ${shown} (${names(g)}), restarted at ${TIE_BREAKERS[tieBreakers[0]]}`));
      } else {
        out.push(...resolveTie(g, ladder, `${notes}; still tied on ${label} ${shown} (${names(g)})`, i + 1));
      }
    }
    return out;
  }
  return [slot(group, 'TIED', notes)];
}

function ratio(r) {
  if (r.pa === 0) return r.pf === 0 ? 0 : Infinity;
  return r.pf / r.pa;
}

// Head-to-head applies only if one team won every meeting between the two.
function headToHead(a, b, games) {
  const idA = a.team.id;
  const idB = b.team.id;
  const meetings = games.filter((g) => (g.home === idA && g.away === idB) || (g.home === idB && g.away === idA));
  if (meetings.length === 0) return { winner: null, reason: 'never met, head-to-head skipped' };

  let winsA = 0;
  const scoresA = meetings.map((g) => {
    const [sa, sb] = g.home === idA ? [g.homeScore, g.awayScore] : [g.awayScore, g.homeScore];
    if (sa > sb) winsA += 1;
    return [sa, sb];
  });
  const winsB = meetings.length - winsA;
  if (winsA > 0 && winsB > 0) {
    return { winner: null, reason: `head-to-head split ${winsA}–${winsB}, skipped` };
  }
  const winner = winsA > 0 ? a : b;
  const scores = scoresA.map(([sa, sb]) => (winner === a ? `${sa}–${sb}` : `${sb}–${sa}`)).join(', ');
  return { winner, scores };
}

function eliminatorOrder(res, ids, options, warnings) {
  if (!res.game) return checkOrder(res, ids, warnings);
  const game = { ...res.game, type: res.game.type ?? options.eliminatorType ?? 'to15' };
  if (ids.length !== 2 || !sameSet([game.home, game.away], ids)) {
    warnings.push(`Eliminator game for ${ids.join(', ')} must be played between exactly those two teams.`);
    return null;
  }
  const result = validateScore(game, options);
  if (!result.ok) {
    warnings.push(`Eliminator game for ${ids.join(', ')} rejected: ${result.errors.join(' ')}`);
    return null;
  }
  return result.winner === 'home' ? [game.home, game.away] : [game.away, game.home];
}

function eliminatorDetail(res, row, index) {
  if (!res.game) return `placed ${ordinal(index + 1)} of the tied teams by eliminator${res.note ? ` (${res.note})` : ''}`;
  const g = res.game;
  const score = `${Math.max(g.homeScore, g.awayScore)}–${Math.min(g.homeScore, g.awayScore)}`;
  return `${index === 0 ? 'won' : 'lost'} eliminator ${score}`;
}

function checkOrder(res, ids, warnings) {
  if (!Array.isArray(res.order) || res.order.length !== ids.length || !sameSet(res.order, ids)) {
    warnings.push(`${res.type} entry for ${ids.join(', ')} ignored: its order must list each tied team exactly once.`);
    return null;
  }
  return res.order;
}

function findResolution(resolutions, type, ids) {
  return resolutions.find((r) => r.type === type && Array.isArray(r.teams) && sameSet(r.teams, ids));
}

function sameSet(a, b) {
  return a.length === b.length && new Set(a).size === a.length && a.every((x) => b.includes(x));
}

// Groups rows by key, highest key first. Order within a group is stable.
function groupByDesc(rows, key) {
  // Comparison (not subtraction) so Infinity ratios sort correctly.
  const sorted = [...rows].sort((x, y) => (key(y) > key(x) ? 1 : key(y) < key(x) ? -1 : 0));
  const groups = [];
  for (const row of sorted) {
    const last = groups[groups.length - 1];
    if (last && key(last[0]) === key(row)) last.push(row);
    else groups.push([row]);
  }
  return groups;
}

function slot(rows, rule, detail) {
  return { rows, rule, detail };
}

function ranked(row, rank, rule, detail) {
  return { rank, status: 'RANKED', team: row.team, row, decidedBy: { rule, detail } };
}

function unresolved(row, status, s, tiedPositions, detail) {
  return {
    rank: null,
    status,
    team: row.team,
    row,
    decidedBy: { rule: 'TIED', detail },
    tiedPositions,
    tiedWith: s.rows.filter((r) => r !== row).map((r) => r.team.id),
  };
}

function names(rows) {
  return rows.map((r) => r.team.name).join(', ');
}

function signed(n) {
  return n > 0 ? `+${n}` : `${n}`;
}

function ordinal(n) {
  return ['1st', '2nd', '3rd'][n - 1] ?? `${n}th`;
}
