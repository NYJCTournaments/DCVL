// Rules page: shows the current rules in plain English, any rule errors, and a
// sample standings table with what-if tie-breaker controls (never saved).
// Every value from the Sheet goes into the page as text, never as HTML.

import { parseConfig, divisionOptions, formatError } from '../engine/config.js';
import { rankStandings, TIE_BREAKERS } from '../engine/tiebreak.js';
import { parseGames, gamesForDivision, teamsFromGames } from '../engine/games.js';
import { loadTabs } from './load-data.js';

const TAB_NAMES = ['Rules', 'GameTypes', 'Divisions', 'Games'];

const TIE_BREAKER_TEXT = {
  H2H: 'Head-to-head (only when exactly two teams are tied; must have won every meeting)',
  PD: 'Point difference (PD): points scored − points conceded',
  PF: 'Points scored',
  RATIO: 'Points ratio: points scored ÷ points conceded',
};
const SHORT = { H2H: 'Head-to-head', PD: 'PD', PF: 'Points scored', RATIO: 'Points ratio' };
const RULE_LABEL = {
  WP: 'WP', H2H: 'Head-to-head', PD: 'PD', PF: 'Points scored', RATIO: 'Points ratio',
  CHIT: 'Chit draw', ELIMINATOR: 'Eliminator',
};
const FORMAT_TEXT = { partial: 'partial schedule', single: 'single round robin', double: 'double round robin' };

const state = { config: null, games: [], division: null, whatIf: null };

// ---------- tiny DOM helper: strings always become text nodes ----------
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, '');
    else if (v !== false && v != null) node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}
const $ = (id) => document.getElementById(id);

// ---------- plain-English rule text ----------
// Word joiners keep a score like 25–24 from breaking across lines.
const scoreText = (a, b) => `${a}⁠–⁠${b}`;

function gameTypeText(t, forfeit) {
  const play = t.winBy2
    ? `First to ${t.target}, win by 2, hard cap ${t.cap} (${scoreText(t.cap, t.cap - 1)} is a valid final score).`
    : `First to ${t.target} wins, no win-by-2 (${scoreText(t.target, t.target - 1)} is a valid final score).`;
  return [play, `Forfeit is recorded as ${scoreText(forfeit[0], forfeit[1])}.`];
}

function cutText(d) {
  if (d.cutLines.length === 0) return 'All teams qualify for the playoffs.';
  return d.cutLines.map((c) =>
    `Top ${c} qualify. A tie across ${c}/${c + 1} is settled by an eliminator game, never a chit draw.`).join(' ');
}

// ---------- page ----------
async function main() {
  let data;
  try {
    data = await loadTabs(TAB_NAMES);
  } catch (e) {
    showErrors([e.message]);
    $('source').textContent = 'Rules could not be loaded.';
    return;
  }

  const time = data.loadedAt.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  $('source').replaceChildren(
    el('strong', {}, data.source === 'demo' ? 'Demo data' : 'Live Google Sheet'),
    data.source === 'demo' ? ' (no Google Sheet connected yet)' : '',
    ` · loaded ${time}`,
  );

  const ruleFailures = data.failures.filter((f) => !f.includes('Games tab'));
  const { config, errors } = parseConfig({
    rules: data.tabs.Rules, gameTypes: data.tabs.GameTypes, divisions: data.tabs.Divisions,
  });
  if (ruleFailures.length || !config) {
    showErrors([...ruleFailures, ...errors.map(formatError)]);
    return;
  }
  state.config = config;

  if (config.rulesLocked) {
    $('locked').hidden = false;
    $('locked').textContent = 'Rules are locked for the tournament. They should not change until it ends.';
  }
  renderRules(config);

  const parsed = parseGames(data.tabs.Games);
  state.games = parsed.games;
  $('sample').hidden = false;
  if (data.tabs.Games == null || parsed.errors.length) {
    const problems = data.tabs.Games == null
      ? data.failures.filter((f) => f.includes('Games tab'))
      : parsed.errors.map(formatError);
    $('sample-notes').replaceChildren(el('div', { class: 'warn' }, 'Sample games could not be loaded: ', problems.join(' ')));
    return;
  }
  renderDivisionTabs();
  selectDivision(config.divisions[0].name);
}

function showErrors(messages) {
  $('errors').hidden = false;
  $('error-list').replaceChildren(...messages.map((m) => el('li', {}, m)));
}

function renderRules(config) {
  $('rules').hidden = false;
  $('scoring-summary').textContent =
    `A win is worth ${config.winPoints} win points (WP). PD counts league games only. ` +
    (config.restartOnPartial
      ? 'When a tie-breaker separates some tied teams but not all, the teams still tied go back to the top of their tie-breaker list.'
      : 'When a tie-breaker separates some tied teams but not all, the teams still tied move on to the next tie-breaker in the list.');

  $('game-types').replaceChildren(...Object.entries(config.gameTypes).map(([key, t]) =>
    el('div', { class: 'card' },
      el('h3', {}, t.label),
      ...gameTypeText(t, config.forfeitScores[key]).map((line) => el('p', {}, line)))));

  $('divisions').replaceChildren(...config.divisions.map((d) =>
    el('div', { class: 'card' },
      el('h3', {}, d.name),
      el('p', {}, `${d.teams} teams, ${FORMAT_TEXT[d.format]}, ${d.gamesPerTeam} league games each.`),
      el('p', { class: 'small' }, cutText(d)),
      el('p', { class: 'small' }, 'Ranking order:'),
      el('ol', {},
        el('li', {}, 'Win points (WP)'),
        ...d.tieBreakers.map((tb) => el('li', {}, TIE_BREAKER_TEXT[tb])),
        el('li', {}, d.cutLines.length ? 'Chit draw, or an eliminator game if the tie crosses the cut line' : 'Chit draw')))));
}

function renderDivisionTabs() {
  $('division-tabs').replaceChildren(...state.config.divisions.map((d) =>
    el('button', { type: 'button', role: 'tab', 'data-division': d.name, onclick: () => selectDivision(d.name) }, d.name)));
}

function selectDivision(name) {
  const d = state.config.divisions.find((x) => x.name === name);
  state.division = d;
  state.whatIf = { tieBreakers: [...d.tieBreakers], restart: state.config.restartOnPartial };
  for (const b of $('division-tabs').children) b.setAttribute('aria-selected', String(b.dataset.division === name));
  renderSample();
}

function isChanged() {
  const d = state.division;
  return state.whatIf.restart !== state.config.restartOnPartial ||
    state.whatIf.tieBreakers.join() !== d.tieBreakers.join();
}

function renderWhatIf() {
  const w = state.whatIf;
  const move = (i, delta) => {
    const list = w.tieBreakers;
    [list[i], list[i + delta]] = [list[i + delta], list[i]];
    renderSample();
  };
  const unused = Object.keys(TIE_BREAKERS).filter((k) => !w.tieBreakers.includes(k));

  $('whatif').replaceChildren(
    el('h3', {}, 'What if? Try a different tie-breaker order for this sample'),
    el('ol', {}, ...w.tieBreakers.map((tb, i) => el('li', {},
      el('span', { class: 'tb-name' }, SHORT[tb]), ' ',
      el('button', { type: 'button', class: 'mini', 'aria-label': `Move ${SHORT[tb]} up`, disabled: i === 0, onclick: () => move(i, -1) }, '↑'), ' ',
      el('button', { type: 'button', class: 'mini', 'aria-label': `Move ${SHORT[tb]} down`, disabled: i === w.tieBreakers.length - 1, onclick: () => move(i, 1) }, '↓'), ' ',
      el('button', {
        type: 'button', class: 'mini', 'aria-label': `Remove ${SHORT[tb]}`, disabled: w.tieBreakers.length === 1,
        onclick: () => { w.tieBreakers.splice(i, 1); renderSample(); },
      }, '✕')))),
    el('div', { class: 'controls' },
      unused.length ? el('label', {}, 'Add',
        el('select', {
          onchange: (e) => { if (e.target.value) { w.tieBreakers.push(e.target.value); renderSample(); } },
        }, el('option', { value: '' }, 'choose…'), ...unused.map((k) => el('option', { value: k }, SHORT[k])))) : null,
      el('label', {},
        el('input', { type: 'checkbox', checked: w.restart, onchange: (e) => { w.restart = e.target.checked; renderSample(); } }),
        'Restart the list for teams still tied'),
      el('button', { type: 'button', class: 'reset', onclick: () => selectDivision(state.division.name) }, 'Reset to Sheet rules')),
    ...(isChanged()
      ? [el('p', { class: 'changed' },
        `What-if only — not saved. To make this real, edit the ${state.division.name} row in the Divisions tab ` +
        '(and "Restart on partial" in the Rules tab) of the Google Sheet.')]
      : []),
  );
}

function renderSample() {
  renderWhatIf();
  const d = state.division;
  const games = gamesForDivision(state.games, d.name);
  const teams = teamsFromGames(games);
  const options = {
    ...divisionOptions(state.config, d.name),
    tieBreakers: state.whatIf.tieBreakers,
    restartOnPartial: state.whatIf.restart,
  };
  const result = rankStandings(teams, games, options);
  renderTable(result, d);
  renderNotes(result, d, teams.length);
}

function renderTable(result, d) {
  const COLS = 7;
  const rows = [];
  result.standings.forEach((e, i) => {
    const r = e.row;
    const pos = e.rank ?? `T${e.tiedPositions.join('–')}`;
    const badge = e.status === 'RANKED'
      ? el('span', { class: 'badge' }, RULE_LABEL[e.decidedBy.rule] ?? e.decidedBy.rule)
      : el('span', { class: 'badge action' }, e.status === 'CHIT_REQUIRED' ? 'Chit draw needed' : 'Eliminator needed');
    const why = el('tr', { class: 'why-row', hidden: true },
      el('td', { colspan: COLS }, el('ul', {}, ...e.decidedBy.detail.split('; ').map((s) => el('li', {}, s)))));
    const btn = el('button', {
      type: 'button', class: 'team-btn', 'aria-expanded': 'false',
      onclick: () => {
        why.hidden = !why.hidden;
        btn.setAttribute('aria-expanded', String(!why.hidden));
      },
    }, e.team.name);
    rows.push(el('tr', {},
      el('td', {}, String(pos)),
      el('td', {}, btn),
      el('td', {}, `${r.wins}–${r.losses}`),
      el('td', { class: 'num' }, String(r.wp)),
      el('td', { class: 'num' }, r.pd > 0 ? `+${r.pd}` : String(r.pd)),
      el('td', { class: 'num hide-sm' }, String(r.pf)),
      el('td', {}, badge)));
    rows.push(why);
    const position = i + 1;
    if (d.cutLines.includes(position) && i < result.standings.length - 1) {
      rows.push(el('tr', { class: 'cut-row' }, el('td', { colspan: COLS }, `Cut line: top ${position} qualify`)));
    }
  });

  $('table').replaceChildren(el('table', { class: 'standings' },
    el('thead', {}, el('tr', {},
      el('th', { scope: 'col' }, '#'),
      el('th', { scope: 'col' }, 'Team'),
      el('th', { scope: 'col' }, 'W–L'),
      el('th', { scope: 'col', class: 'num' }, 'WP'),
      el('th', { scope: 'col', class: 'num' }, 'PD'),
      el('th', { scope: 'col', class: 'num hide-sm' }, 'PF'),
      el('th', { scope: 'col' }, 'Decided by'))),
    el('tbody', {}, ...rows)));
}

function renderNotes(result, d, teamCount) {
  const notes = [];
  if (teamCount !== d.teams) {
    notes.push(el('p', { class: 'note' },
      `The sample has ${teamCount} teams; the ${d.name} rules say ${d.teams}. The sample is only for showing how ties are broken.`));
  }
  if (result.rejected.length) {
    notes.push(el('div', { class: 'rejected' },
      el('strong', {}, `${result.rejected.length} sample game${result.rejected.length === 1 ? '' : 's'} don't fit these rules and were not counted:`),
      el('ul', {}, ...result.rejected.map(({ game, errors }) =>
        el('li', {}, `${game.home} ${game.homeScore ?? '?'}–${game.awayScore ?? '?'} ${game.away}: ${errors.join(' ')}`)))));
  }
  if (result.warnings.length) {
    notes.push(el('div', { class: 'warn' }, el('ul', {}, ...result.warnings.map((w) => el('li', {}, w)))));
  }
  $('sample-notes').replaceChildren(...notes);
}

main();
