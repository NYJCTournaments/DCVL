// One function per page, laid out like the JCC Basketball site. Each returns DOM
// built with el(), so every value from the Sheet is inserted as text, never HTML.
// ctx: see app.js render().

import { el, extLink, dateLabel } from './dom.js';

const RULE_LABEL = {
  WP: 'Win Points', H2H: 'Head-to-head', PD: 'Point difference', PF: 'Points scored', RATIO: 'Points ratio',
  CHIT: 'Chit draw', ELIMINATOR: 'Tie-break game', TIED: 'Still tied',
};

const same = (a, b) => String(a ?? '').toLowerCase().replace(/[^a-z0-9]/g, '') === String(b ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

function card(title, sub, ...body) {
  return el('div', { class: 'card' },
    el('div', { class: 'card-header' }, el('div', { class: 'card-title' }, title), sub),
    ...body);
}

function empty(text) {
  return el('div', { class: 'empty' }, text);
}

function progressText(d) {
  if (d.leagueTotal === 0) return 'No league games scheduled yet';
  if (d.leagueDone) return 'League complete';
  return `${d.leaguePlayed} of ${d.leagueTotal} league games played`;
}

// ---------- Schedule ----------

export function scheduleView(ctx) {
  const d = ctx.current;
  const { ui } = ctx;
  let games = ctx.t.games.filter((g) => g.division === d.name);
  const teamNames = d.teams.slice().sort();
  if (ui.team && !teamNames.includes(ui.team)) ui.team = '';
  if (ui.team) games = games.filter((g) => g.homeName === ui.team || g.awayName === ui.team);

  const select = el('select', {
    class: 'filter-select', 'aria-label': 'Show one team',
    onchange: (e) => { ui.team = e.target.value; ctx.rerender(); },
  }, el('option', { value: '' }, 'All teams'), teamNames.map((n) => el('option', { value: n }, n)));
  select.value = ui.team || '';

  const multiDay = new Set(games.map((g) => g.date)).size > 1;
  const rows = [];
  let lastGroup = null;
  for (const g of games) {
    const group = [multiDay ? dateLabel(g.date) : null, g.time || 'Time TBA'].filter(Boolean).join(' · ');
    if (group !== lastGroup) {
      rows.push(el('tr', { class: 'time-group-row' }, el('td', { colspan: '7' }, group)));
      lastGroup = group;
    }
    rows.push(gameRow(g, ctx));
  }

  return card(`${d.name} Schedule`, el('div', { class: 'tools' },
      select,
      el('button', { class: 'export-btn', type: 'button', onclick: () => exportCsv(d.name, games) }, '⬇ Export CSV')),
    el('div', { class: 'info-strip' }, el('span', {}, '📋'),
      el('span', {}, el('strong', {}, 'Scores are updated live from Google Sheets.'), ` Auto-refreshes every ${ctx.refreshSeconds} seconds, or tap 🔄 Refresh above.`)),
    games.length === 0 ? empty('No games scheduled yet.') : el('div', { style: 'overflow-x:auto' },
      el('table', { class: 'schedule-table' },
        el('thead', {}, el('tr', {},
          el('th', {}, 'Time'), el('th', {}, 'Round'), el('th', {}, 'Home Team'), el('th', {}),
          el('th', {}, 'Away Team'), el('th', {}, 'Score'), el('th', {}, 'Status'))),
        el('tbody', {}, rows))));
}

function teamCell(g, side) {
  const name = side === 'home' ? g.homeName : g.awayName;
  const final = g.status === 'final' && g.result;
  if (!name) return el('span', { class: 'team-name tbd' }, (side === 'home' ? g.homeLabel : g.awayLabel) || 'TBD');
  const cls = !final ? '' : g.result.winner === side ? ' won' : ' lost';
  return el('span', { class: `team-name${cls}` }, final && g.result.winner === side ? `🏆 ${name}` : name);
}

function gameRow(g, ctx) {
  const final = g.status === 'final' && g.result;
  const chit = g.round.kind === 'chit';
  const score = final && !chit
    ? el('span', { class: 'score-display' },
      el('span', { class: g.result.winner === 'home' ? 'w' : '' }, String(g.homeScore)),
      ' – ',
      el('span', { class: g.result.winner === 'away' ? 'w' : '' }, String(g.awayScore)))
    : el('span', { class: 'score-display', style: 'color:var(--gray)' }, '—');
  const tag = chit ? el('span', { class: 'result-tag tag-sched' }, g.status === 'final' ? 'Chit drawn' : 'Chit draw')
    : g.status === 'invalid' ? el('span', { class: 'result-tag tag-check', title: g.error }, 'Checking')
      : final ? el('span', { class: 'result-tag tag-final' }, g.forfeit ? 'Forfeit' : 'Final')
        : el('span', { class: 'result-tag tag-sched' }, 'Scheduled');
  return el('tr', { class: `game-row${ctx.flash.has(g.id) ? ' flash' : ''}` },
    el('td', { 'data-label': 'Time' }, el('div', { class: 'game-time' }, g.time || 'TBA'), el('div', { class: 'game-court' }, g.court)),
    el('td', { 'data-label': 'Round' }, el('span', { class: 'round-tag' }, g.round.label)),
    el('td', { 'data-label': 'Home' }, teamCell(g, 'home')),
    el('td', { class: 'vs-cell' }, el('span', { class: 'vs-badge' }, 'VS')),
    el('td', { 'data-label': 'Away' }, teamCell(g, 'away')),
    el('td', { 'data-label': 'Score' }, score),
    el('td', { 'data-label': 'Status' }, tag));
}

function exportCsv(division, games) {
  const cell = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [['Date', 'Time', 'Court', 'Round', 'Home', 'Away', 'Home Score', 'Away Score', 'Status']]
    .concat(games.map((g) => [g.date, g.time, g.court, g.round.label, g.homeName || g.homeLabel, g.awayName || g.awayLabel,
      g.status === 'final' ? g.homeScore : '', g.status === 'final' ? g.awayScore : '', g.status]));
  const blob = new Blob([lines.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `DCVL-${division.replace(/\W+/g, '-')}-schedule.csv` });
  document.body.append(a);
  a.click();
  a.remove();
}

// ---------- Standings ----------

export function standingsView(ctx) {
  const d = ctx.current;
  const { standings } = d.table;
  const cuts = d.settings.cutLines;
  const open = ctx.ui.openWhy;
  const rows = [];
  standings.forEach((s, i) => {
    const pos = s.rank ?? s.tiedPositions?.[0];
    const id = `${d.name}|${s.team.name}`;
    const rankText = s.rank != null ? String(s.rank) : `T${s.tiedPositions[0]}`;
    const inZone = cuts.length ? pos <= cuts[0] : true;
    const badge = s.status === 'ELIMINATOR_REQUIRED' ? el('span', { class: 'action-badge' }, 'TIE-BREAK GAME')
      : s.status === 'CHIT_REQUIRED' ? el('span', { class: 'action-badge' }, 'CHIT DRAW')
        : inZone && d.leagueDone ? el('span', { class: 'playoff-badge' }, 'PLAYOFFS') : null;
    const toggle = () => { if (open.has(id)) open.delete(id); else open.add(id); ctx.rerender(); };
    const pd = s.row.pd;
    rows.push(el('tr', { class: inZone && cuts.length ? 'top-zone' : '' },
      el('td', {}, el('span', { class: `rank-num${s.rank && s.rank <= 3 ? ` r${s.rank}` : ''}` }, rankText)),
      el('td', {}, el('button', { class: 'team-btn', type: 'button', 'aria-expanded': String(open.has(id)), title: 'Why this position?', onclick: toggle }, s.team.name), badge),
      el('td', {}, el('span', { class: 'stat-n' }, String(s.row.played))),
      el('td', {}, el('span', { class: 'stat-n' }, String(s.row.wins))),
      el('td', {}, el('span', { class: 'stat-n' }, String(s.row.losses))),
      el('td', {}, el('span', { class: 'stat-n pts-n' }, String(s.row.wp))),
      el('td', { class: 'hide-sm' }, el('span', { class: 'stat-n' }, String(s.row.pf))),
      el('td', { class: 'hide-sm' }, el('span', { class: 'stat-n' }, String(s.row.pa))),
      el('td', {}, el('span', { class: `stat-n ${pd > 0 ? 'diff-pos' : pd < 0 ? 'diff-neg' : ''}` }, pd > 0 ? `+${pd}` : String(pd)))));
    if (open.has(id)) {
      rows.push(el('tr', { class: 'why-row' }, el('td', { colspan: '9' },
        el('strong', {}, `Why ${s.rank != null ? `#${s.rank}` : 'tied'}: ${RULE_LABEL[s.decidedBy.rule] ?? s.decidedBy.rule}`),
        el('ul', {}, s.decidedBy.detail.split('; ').map((p) => el('li', {}, p))))));
    }
    const next = standings[i + 1];
    const nextPos = next && (next.rank ?? next.tiedPositions?.[0]);
    for (const c of cuts) {
      if (pos <= c && nextPos > c) rows.push(el('tr', { class: 'cut-row' }, el('td', { colspan: '9' }, `▲ Top ${c} advance to the playoffs`)));
    }
  });

  const order = ['Win Points', ...d.settings.tieBreakers.map((x) => RULE_LABEL[x])].join(' → ');
  return el('div', {},
    card(`${d.name} Standings`, el('div', { class: 'card-sub' }, progressText(d)),
      el('div', { style: 'overflow-x:auto' }, el('table', { class: 'standings-table' },
        el('thead', {}, el('tr', {},
          el('th', {}, '#'), el('th', {}, 'Team'),
          el('th', { title: 'Games played' }, 'GP'), el('th', { title: 'Wins' }, 'W'), el('th', { title: 'Losses' }, 'L'),
          el('th', { title: `Win Points (${ctx.config.winPoints} per win)` }, 'PTS'),
          el('th', { class: 'hide-sm', title: 'Points for' }, 'PF'), el('th', { class: 'hide-sm', title: 'Points against' }, 'PA'),
          el('th', { title: 'Point difference' }, 'DIFF'))),
        el('tbody', {}, rows)))),
    el('div', { class: 'card note-card' },
      el('div', { class: 'note-title' }, '⚠ Tiebreaker Note'),
      el('div', { class: 'note-text' },
        `Ranked by ${order}. Head-to-head only counts when exactly two teams are tied. Still tied: chit draw, or a tie-break game to 15 if the tie crosses the playoff cut line. Tap a team name to see exactly why it is in that position. `,
        el('a', { href: 'rules.html' }, 'More examples'))));
}

// ---------- Playoffs ----------

const ROUND_COLUMNS = { QF: 'Quarter-finals', SF: 'Semi-finals', ELIM: 'Eliminator', F: 'Final' };

export function playoffsView(ctx) {
  const d = ctx.current;
  const b = d.bracket;
  if (!b.format) return card(`${d.name} Playoffs`, null, empty('The playoff format for this division will be posted soon.'));

  const columns = [];
  for (const m of b.matches) {
    const col = m.key.replace(/\d$/, '');
    const last = columns[columns.length - 1];
    if (last && last.col === col) last.matches.push(m);
    else columns.push({ col, matches: [m] });
  }
  const cut = d.settings.cutLines[0];
  const sub = d.leagueDone ? 'Seeds are final' : `Seeds fill in when the league is complete · ${progressText(d)}`;

  return el('div', {},
    b.champion ? el('div', { class: 'champ-banner' }, el('div', { class: 'lbl' }, `🏆 ${d.name} Champion`), el('div', { class: 'name' }, b.champion)) : null,
    card(`${d.name} Playoffs`, el('div', { class: 'card-sub' }, cut ? `Top ${cut} qualify · ${sub}` : `All teams qualify · ${sub}`),
      el('div', { class: `bracket cols-${columns.length}` }, columns.map((c) => el('section', { class: 'round' },
        el('div', { class: 'round-title' }, ROUND_COLUMNS[c.col] ?? c.col),
        el('div', { class: 'round-matches' }, c.matches.map((m) => matchCard(m, ctx))))))));
}

function matchCard(m, ctx) {
  const scores = m.rows.filter((g) => g.status === 'final' && g.result);
  const flipped = (g) => g.homeName && m.away.name && same(g.homeName, m.away.name);
  const sideRow = (side) => {
    const s = m[side];
    const mine = scores.map((g) => String((side === 'home') !== flipped(g) ? g.homeScore : g.awayScore));
    return el('div', { class: `match-side${m.winner === side ? ' won' : ''}` },
      el('span', { class: 'seed' }, s.label.replace(' seed', '').replace('Winner ', 'W ')),
      s.name ? el('span', { class: 'team-name' }, m.winner === side ? `🏆 ${s.name}` : s.name)
        : el('span', { class: 'team-name tbd' }, s.projected ? `${s.label} (now ${s.projected})` : s.label),
      el('span', { class: 'sc' }, mine.join(' · ')));
  };
  const first = m.rows[0];
  const meta = first ? [first.time, first.court].filter(Boolean).join(' · ') : '';
  return el('article', { class: `match${m.rows.some((g) => ctx.flash.has(g.id)) ? ' flash' : ''}` },
    el('div', { class: 'match-head' }, el('span', {}, m.label, m.bestOf === 3 ? ' · Best of 3' : ''), el('span', { class: 'meta' }, meta)),
    sideRow('home'),
    sideRow('away'),
    m.rows.some((g) => g.status === 'invalid') ? el('div', { class: 'match-foot' }, el('span', { class: 'result-tag tag-check' }, 'Score being checked')) : null);
}

// ---------- Rosters ----------

function teamSponsors(ctx, division, team) {
  return ctx.sheet.sponsors.filter((s) => s.team && same(s.team, team) && (!s.division || same(s.division, division)));
}

export function rostersView(ctx) {
  const d = ctx.current;
  const players = ctx.sheet.players;
  const standing = (team) => d.table.standings.find((s) => s.team.name === team);
  const total = players.filter((p) => same(p.division, d.name)).length;

  return card(`${d.name} Rosters`, el('div', { class: 'card-sub' }, `${d.teams.length} teams · ${total} players`),
    d.teams.length === 0 ? empty('Teams will be announced soon.') : el('div', { class: 'roster-grid' }, d.teams.map((team) => {
      const s = standing(team);
      const roster = players.filter((p) => same(p.team, team) && (!p.division || same(p.division, d.name)));
      const sponsors = teamSponsors(ctx, d.name, team).map((x) => x.company || x.names);
      return el('div', { class: 'roster-card' },
        el('div', { class: 'roster-head' },
          el('div', { class: 'roster-team' }, team),
          el('div', { class: 'roster-div' }, [d.name, s ? `${s.row.wins}–${s.row.losses}` : null, s?.rank ? `#${s.rank}` : null].filter(Boolean).join(' · ')),
          sponsors.length ? el('div', { class: 'roster-sponsor' }, `🤝 ${sponsors.join(' · ')}`) : null),
        roster.length
          ? roster.map((p) => el('div', { class: 'player-row' }, el('span', { class: 'player-num' }, p.jersey ? `#${p.jersey}` : ''), el('span', { class: 'player-name' }, p.name)))
          : el('div', { class: 'empty-roster' }, 'Roster coming soon'));
    })));
}

// ---------- Sponsors ----------

function sponsorRow(s) {
  return el('div', { class: 'sponsor-row' },
    el('span', { class: 'icon' }, '🤝'),
    el('div', {},
      s.company ? el('div', { class: 'sponsor-company' }, s.company) : null,
      s.names ? el('div', { class: s.company ? 'sponsor-people' : 'sponsor-company' }, s.names) : null));
}

export function sponsorsView(ctx) {
  const d = ctx.current;
  const hero = ctx.sheet.sponsors.filter((s) => !s.team);
  const teams = d.teams.map((team) => ({ team, list: teamSponsors(ctx, d.name, team) })).filter((t) => t.list.length);

  return el('div', {},
    hero.length ? el('div', { class: 'card' },
      el('div', { class: 'card-header' }, el('div', { class: 'card-title' }, 'Tournament Sponsors')),
      hero.map((s) => el('div', { class: 'hero-sponsors' },
        el('div', { class: 'hero-tag' }, '⭐ Tournament Sponsor'),
        s.company ? el('div', { class: 'hero-name' }, s.company) : null,
        s.names ? el('div', { class: s.company ? 'sponsor-people' : 'hero-name' }, s.names) : null))) : null,
    card(`${d.name} Team Sponsors`, el('div', { class: 'card-sub' }, 'Thank you for supporting our teams'),
      teams.length === 0 ? empty('Team sponsors will be announced soon.') : el('div', { class: 'sponsor-grid' }, teams.map((t) =>
        el('div', { class: 'roster-card' },
          el('div', { class: 'roster-head' }, el('div', { class: 'roster-team' }, t.team), el('div', { class: 'roster-div' }, d.name)),
          t.list.map(sponsorRow))))));
}

// ---------- Rules ----------

export function rulesView(ctx) {
  const docs = ctx.sheet.rules;
  const groups = [];
  for (const r of docs) {
    const name = r.division || '';
    let g = groups.find((x) => x.name === name);
    if (!g) groups.push(g = { name, docs: [] });
    g.docs.push(r);
  }
  return card('Tournament Rules & Playing Format', null,
    el('div', { class: 'rules-content' },
      docs.length === 0 ? el('p', { class: 'rules-intro' }, 'The rules document will be posted here soon.')
        : [el('p', { class: 'rules-intro' }, 'Tap a link below to open the complete rules and playing format:'),
          groups.map((g) => el('div', { class: 'rules-group' },
            g.name ? el('h4', {}, g.name) : null,
            g.docs.map((r) => extLink(r.link, `📄 ${r.title}`)).map((a) => { a.className = 'doc-btn'; return a; })))],
      el('p', { class: 'rules-foot' }, 'Links open Google Docs in a new tab · ',
        el('a', { href: 'rules.html' }, 'How standings and tie-breakers are calculated'))));
}
