// Reads the six tabs of the DCVL Google Sheet (CSV text from gviz, or the demo CSVs).
// Pure functions: no DOM, no network.
//
// Only the columns named below are ever read (a whitelist), so a stray private
// column added to the Sheet never reaches the website. Columns are found by
// header name (case, spaces and punctuation ignored), so their order doesn't matter.

import { parseCsv } from './csv.js';

export const TABS = ['Teams', 'Players', 'Schedule', 'Sponsors', 'Event', 'Rules'];

const COLUMNS = {
  Teams: { required: { division: 'Division', team: 'Team' } },
  Players: { required: { division: 'Division', team: 'Team', player: 'Player' }, optional: { jersey: 'Jersey' } },
  Schedule: {
    required: { division: 'Division', round: 'Round', home: 'Home', away: 'Away', homeScore: 'Home Score', awayScore: 'Away Score' },
    optional: { id: 'Game ID', date: 'Date', time: 'Time', court: 'Court', forfeit: 'Forfeit' },
  },
  Sponsors: { required: { team: 'Team', company: 'Company', names: 'Names' }, optional: { division: 'Division' } },
  Event: { required: { setting: 'Setting', value: 'Value' } },
  Rules: { required: { title: 'Title', link: 'Google Doc URL' }, optional: { division: 'Division' } },
};

// Event settings the site uses; anything else in the Event tab is ignored.
const EVENT_KEYS = {
  name: 'name', tournament: 'name', subtitle: 'subtitle', tagline: 'subtitle', date: 'date', raindate: 'rainDate',
  venue: 'venue', address: 'address', announcement: 'announcement',
};

// tabs: { Teams: csvText | null, Players: …, … }
// Returns { teams, players, schedule, sponsors, event, rules, problems }.
// problems: [{ tab, row, message }] — shown to the organizer, never fatal.
export function parseSheet(tabs) {
  const problems = [];
  const read = (tab) => readTab(tab, tabs[tab], problems);

  const teams = [];
  for (const r of read('Teams')) {
    if (!r.division || !r.team) { problems.push(problem('Teams', r.row, 'Division and Team are both needed.')); continue; }
    if (teams.some((t) => same(t.division, r.division) && same(t.name, r.team))) {
      problems.push(problem('Teams', r.row, `"${r.team}" is listed twice in ${r.division}.`));
      continue;
    }
    teams.push({ division: r.division, name: r.team });
  }

  const players = read('Players')
    .filter((r) => r.player && r.team)
    .map((r) => ({ division: r.division, team: r.team, name: r.player, jersey: r.jersey ?? '' }));

  const schedule = [];
  for (const r of read('Schedule')) {
    const round = parseRound(r.round);
    if (!round) { problems.push(problem('Schedule', r.row, `Round "${r.round}" isn't recognised (use League, QF1–QF4, SF1, SF2, Final G1–G3, Eliminator, Tie-break or Chit).`)); continue; }
    const homeScore = score(r.homeScore);
    const awayScore = score(r.awayScore);
    schedule.push({
      row: r.row,
      id: r.id || `row ${r.row}`,
      division: r.division,
      round,
      date: normDate(r.date ?? ''),
      time: normTime(r.time ?? ''),
      court: r.court ?? '',
      home: r.home,
      away: r.away,
      homeScore,
      awayScore,
      forfeit: /^(true|yes|y|x)$/i.test(r.forfeit ?? ''),
      played: homeScore !== undefined || awayScore !== undefined,
    });
  }

  // One row per sponsor; a team can have several. A blank Team = tournament-wide sponsor.
  const sponsors = read('Sponsors')
    .filter((r) => r.company || r.names)
    .map((r) => ({ division: r.division ?? '', team: r.team, company: r.company, names: r.names }));

  const event = {};
  for (const r of read('Event')) {
    const key = EVENT_KEYS[norm(r.setting)];
    if (key && r.value) event[key] = r.value;
  }

  // Rules and playing format are Google Docs: one row per document.
  const rules = [];
  for (const r of read('Rules')) {
    if (!r.title && !r.link) continue;
    const link = safeUrl(r.link);
    if (!link) { problems.push(problem('Rules', r.row, `"${r.title || r.link}": the Google Doc URL must start with https://`)); continue; }
    rules.push({ division: r.division ?? '', title: r.title || 'Rules', link });
  }

  return { teams, players, schedule, sponsors, event, rules, problems };
}

// "League" | "QF1" | "SF2" | "Final G3" | "Final" | "Eliminator" | "Tie-break" | "Chit"
// → { key, kind, label, gameType } or null. gameType is a key of the GameTypes settings.
export function parseRound(text) {
  const t = norm(text);
  if (t === '' || t === 'league' || t === 'pool' || t === 'leaguegame') return round('League', 'league', 'League', 'league');
  let m = /^(?:qf|quarterfinal|quarter)(\d)$/.exec(t);
  if (m && m[1] >= 1 && m[1] <= 4) return round(`QF${m[1]}`, 'qf', `Quarter-final ${m[1]}`, 'playoff');
  m = /^(?:sf|semifinal|semi)(\d)$/.exec(t);
  if (m && m[1] >= 1 && m[1] <= 2) return round(`SF${m[1]}`, 'sf', `Semi-final ${m[1]}`, 'playoff');
  m = /^(?:final|f)(?:g|game)?(\d)?$/.exec(t);
  if (m) {
    const g = Number(m[1] ?? 1);
    if (g >= 1 && g <= 3) return round(`F${g}`, 'final', `Final game ${g}`, g === 3 ? 'final game 3' : 'playoff');
  }
  if (t === 'eliminator' || t === 'playin' || t === 'elim') return round('ELIM', 'elim', 'Eliminator', 'playoff');
  if (t === 'tiebreak' || t === 'tiebreaker' || t === 'tiebreakeliminator') return round('TB', 'tiebreak', 'Tie-break game', 'eliminator');
  if (t === 'chit' || t === 'chitdraw') return round('CHIT', 'chit', 'Chit draw', null);
  return null;
}

// Google Sheets times arrive as "9:00:00 AM", "9:00 AM", "13:30", "13:30:00" or a
// day fraction like "0.375". Returns "9:00 AM", or the original text if unknown.
export function normTime(text) {
  const s = String(text).trim();
  if (s === '') return '';
  let h; let min;
  const frac = /^0?\.\d+$/.exec(s);
  if (frac) {
    const total = Math.round(Number(s) * 24 * 60);
    h = Math.floor(total / 60) % 24; min = total % 60;
  } else {
    const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?\.?\s*m?\.?$/i.exec(s);
    if (!m) return s;
    h = Number(m[1]); min = Number(m[2]);
    if (m[3]) {
      if (h === 12) h = 0;
      if (/p/i.test(m[3])) h += 12;
    }
  }
  if (h > 23 || min > 59) return s;
  return `${h % 12 || 12}:${String(min).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

// Minutes after midnight for sorting; Infinity if unknown.
export function timeValue(text) {
  const m = /^(\d{1,2}):(\d{2}) (AM|PM)$/.exec(normTime(text));
  if (!m) return Infinity;
  return ((Number(m[1]) % 12) + (m[3] === 'PM' ? 12 : 0)) * 60 + Number(m[2]);
}

// "2/7/2027", "2027-02-07" or gviz "Date(2027,1,7)" → "2027-02-07"; other text unchanged.
export function normDate(text) {
  const s = String(text).trim();
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return iso(Number(m[3]), Number(m[1]), Number(m[2]));
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^Date\((\d{4}),(\d{1,2}),(\d{1,2})\)$/.exec(s);
  if (m) return iso(Number(m[1]), Number(m[2]) + 1, Number(m[3]));
  return s;
}

// Only absolute https links are kept (no javascript:, data: or http:).
export function safeUrl(text) {
  const s = String(text ?? '').trim();
  if (!/^https:\/\/[^\s"'<>]+$/i.test(s)) return '';
  try {
    return new URL(s).protocol === 'https:' ? s : '';
  } catch {
    return '';
  }
}

export function same(a, b) {
  return norm(a) === norm(b);
}

export function norm(s) {
  return String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function readTab(tab, text, problems) {
  if (text == null) return [];
  const rows = parseCsv(text)
    .map((cells, i) => ({ cells, row: i + 1 }))
    .filter((r) => r.cells.some((c) => c.trim() !== ''));
  if (rows.length === 0) return [];
  const { required, optional = {} } = COLUMNS[tab];
  const header = rows[0].cells.map(norm);
  const index = {};
  const missing = [];
  for (const [key, label] of Object.entries({ ...required, ...optional })) {
    const i = header.indexOf(norm(label));
    if (i !== -1) index[key] = i;
    else if (key in required) missing.push(label);
  }
  if (missing.length) {
    // A misspelled tab name makes Google return the FIRST tab instead, which shows up here.
    problems.push(problem(tab, 1, `Missing column${missing.length > 1 ? 's' : ''} ${missing.map((m) => `"${m}"`).join(', ')}. Check the tab is named exactly "${tab}" and its header row.`));
    return [];
  }
  return rows.slice(1).map((r) => {
    const rec = { row: r.row };
    for (const [key, i] of Object.entries(index)) rec[key] = (r.cells[i] ?? '').trim();
    return rec;
  });
}

// Blank → undefined, whole number → number, anything else → NaN (rejected later with a reason).
function score(text) {
  if (!text) return undefined;
  return /^\d+$/.test(text) ? Number(text) : NaN;
}

function round(key, kind, label, gameType) {
  return { key, kind, label, gameType };
}

function iso(y, mo, d) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return `${mo}/${d}/${y}`;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function problem(tab, row, message) {
  return { tab, row, message };
}
