// DCVL live site (JCC Basketball layout): loads the rule settings once, then the six
// Sheet tabs every `refreshSeconds` (default 60), and re-renders the current page.
// Routes: #/<page>/<division>  e.g. #/standings/Pro. Division applies to every page.

import { parseConfig, formatError } from '../engine/config.js';
import { parseSheet, TABS } from '../engine/sheet.js';
import { buildTournament } from '../engine/tournament.js';
import { loadSiteConfig, loadSettings, loadSheetTabs } from './load-data.js';
import { el, $ } from './dom.js';
import { scheduleView, standingsView, playoffsView, rostersView, sponsorsView, rulesView } from './views.js';

const PAGES = {
  schedule: { title: '📅 Schedule', render: scheduleView },
  standings: { title: '📊 Standings', render: standingsView },
  playoffs: { title: '🏆 Playoffs', render: playoffsView },
  rosters: { title: '👥 Rosters', render: rostersView },
  sponsors: { title: '🤝 Sponsors', render: sponsorsView },
  rules: { title: '📜 Rules', render: rulesView, noDivision: true },
};

const state = {
  site: null,
  config: null,
  refreshSeconds: 60,
  lastGood: {},          // tab name → last CSV text that loaded
  sheet: null,
  t: null,
  source: null,
  syncedAt: null,
  syncing: false,
  syncError: null,
  scores: new Map(),     // game id → "21-19", to highlight changes
  flash: new Set(),
  division: null,        // remembered when moving to Rules (which has no division)
  ui: { openWhy: new Set(), team: '' },
};

// ---------- routing ----------

function route() {
  const [, page = 'schedule', division = ''] = location.hash.split('/');
  const p = PAGES[page] ? page : 'schedule';
  const names = state.t ? state.t.divisions.map((x) => x.name) : [];
  let d = decodeURIComponent(division);
  if (!names.includes(d)) d = names.includes(state.division) ? state.division : names[0] ?? '';
  return { page: p, division: d };
}

const href = (page, division) => `#/${page}${division ? `/${encodeURIComponent(division)}` : ''}`;

// ---------- rendering ----------

function render() {
  if (!state.t) return;
  const { page, division } = route();
  state.division = division;

  $('nav').replaceChildren(...Object.entries(PAGES).map(([key, p]) =>
    el('a', { class: `nav-btn${key === page ? ' active' : ''}`, href: href(key, division), 'aria-current': key === page ? 'page' : null }, p.title)));
  $('divisions').replaceChildren(...state.t.divisions.map((d) =>
    el('a', { class: `div-btn${d.name === division ? ' active' : ''}`, href: href(page, d.name), 'aria-current': d.name === division ? 'true' : null },
      `${d.name} (${d.teams.length})`)));
  $('divisions').parentElement.hidden = !!PAGES[page].noDivision;

  const ev = state.sheet.event;
  $('announce').replaceChildren(...(ev.announcement ? [el('div', { class: 'announce' }, `📢 ${ev.announcement}`)] : []));

  const ctx = {
    t: state.t, sheet: state.sheet, config: state.config, ui: state.ui, flash: state.flash,
    current: state.t.divisions.find((d) => d.name === division) ?? state.t.divisions[0],
    refreshSeconds: state.refreshSeconds, href, rerender: render,
  };
  let node;
  try {
    node = PAGES[page].render(ctx);
  } catch (e) {
    console.error(e);
    node = el('div', { class: 'card' }, el('p', { class: 'empty' }, 'Something went wrong showing this page. Try 🔄 Refresh.'));
  }
  $('view').replaceChildren(node);
  document.title = `${PAGES[page].title.slice(3)} · ${ev.name || 'DCVL Volleyball'}`;
  renderHeader();
  renderProblems();
  state.flash.clear();
}

function renderHeader() {
  const ev = state.sheet?.event ?? {};
  $('event-sub').textContent = ev.subtitle || [ev.date, ev.venue].filter(Boolean).join(' · ') || 'Diamond & Colorstone Volleyball League';
  $('footer').textContent = [ev.name || 'DCVL', ev.date && `${ev.date}${ev.rainDate ? ` (rain date ${ev.rainDate})` : ''}`, ev.venue, ev.address]
    .filter(Boolean).join(' · ');
  const time = state.syncedAt ? state.syncedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  $('sync-dot').className = `sync-dot ${state.syncing ? 'syncing' : state.syncError ? 'err' : state.source === 'demo' ? 'demo' : 'ok'}`;
  $('sync-text').textContent = state.syncing ? 'Syncing…'
    : state.syncError ? `Offline · showing ${time || 'saved'} data`
      : state.source === 'demo' ? `Demo data · ${time}` : `Synced ${time}`;
  $('sync-text').parentElement.title = state.syncError ?? `Last updated ${time}`;
}

function renderProblems() {
  const box = $('problems');
  const list = (state.t?.problems ?? []).map(formatError);
  if (state.syncError) list.unshift(state.syncError);
  box.hidden = list.length === 0;
  if (!list.length) return;
  const open = box.open;
  box.replaceChildren(
    el('summary', {}, `⚠ ${list.length} thing${list.length > 1 ? 's' : ''} to fix in the Google Sheet (for organizers)`),
    el('ul', {}, list.map((p) => el('li', {}, p))),
  );
  box.open = open;
}

// ---------- data ----------

async function sync() {
  if (state.syncing) return;
  state.syncing = true;
  $('refresh').disabled = true;
  renderHeader();
  try {
    const data = await loadSheetTabs(state.site, TABS);
    const tabs = {};
    for (const name of TABS) {
      if (data.tabs[name] != null) state.lastGood[name] = data.tabs[name];
      tabs[name] = state.lastGood[name] ?? null;
    }
    const allFailed = TABS.every((n) => data.tabs[n] == null);
    state.syncError = data.failures.length ? data.failures.join(' ') : null;
    state.source = data.source;
    if (!allFailed) state.syncedAt = data.loadedAt;
    if (allFailed && state.t) return; // keep showing what we had

    state.sheet = parseSheet(tabs);
    state.t = buildTournament(state.config, state.sheet);
    markChanges(state.t.games);
  } catch (e) {
    state.syncError = `Couldn't refresh (${e.message}).`;
  } finally {
    state.syncing = false;
    $('refresh').disabled = false;
    if (state.t) render(); else renderHeader();
  }
}

function markChanges(games) {
  const first = state.scores.size === 0;
  for (const g of games) {
    const s = g.status === 'final' ? `${g.homeScore}-${g.awayScore}` : '';
    if (!first && s && state.scores.get(g.id) !== s) state.flash.add(g.id);
    state.scores.set(g.id, s);
  }
}

function fatal(messages) {
  $('view').replaceChildren(el('div', { class: 'problems' },
    el('strong', {}, 'The site can\'t start'),
    el('ul', {}, messages.map((m) => el('li', {}, m)))));
}

async function main() {
  $('refresh').addEventListener('click', sync);
  window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

  try {
    state.site = await loadSiteConfig();
  } catch (e) {
    fatal([e.message]);
    return;
  }
  const logo = state.site.logo;
  if (logo && /^[\w./-]+$/.test(logo)) {
    $('logo').src = logo;
    $('logo').hidden = false;
    $('logo-ball').hidden = true;
  }
  state.refreshSeconds = Math.max(15, Number(state.site.refreshSeconds) || 60);

  const settings = await loadSettings(['Rules', 'GameTypes', 'Divisions']);
  const { config, errors } = parseConfig({ rules: settings.tabs.Rules, gameTypes: settings.tabs.GameTypes, divisions: settings.tabs.Divisions });
  if (!config) {
    fatal([...settings.failures, ...errors.map(formatError)]);
    return;
  }
  state.config = config;

  await sync();
  setInterval(() => { if (!document.hidden) sync(); }, state.refreshSeconds * 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.syncedAt && Date.now() - state.syncedAt > state.refreshSeconds * 1000) sync();
  });
}

main();
