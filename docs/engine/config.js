// Tournament rules from the Sheet's Rules, GameTypes and Divisions tabs.
// Input is the CSV text of each tab (fetching is the site's job, not the engine's).
// Every value is checked before use; any problem means no config at all, so the
// site never ranks teams on half-valid rules.

import { parseCsv } from './csv.js';
import { validateScore } from './scoring.js';
import { TIE_BREAKERS } from './tiebreak.js';

const RULE_SETTINGS = [
  { label: 'WP per win', key: 'winPoints', parse: positiveInt },
  { label: 'Restart on partial', key: 'restartOnPartial', parse: bool },
  { label: 'Rules locked', key: 'rulesLocked', parse: bool },
];

// Game types every config must define: standings use 'league', tie-break eliminators use 'eliminator'.
const REQUIRED_GAME_TYPES = ['league', 'eliminator'];

const FORMATS = {
  partial: 'partial',
  single: 'single', singlerr: 'single', singleroundrobin: 'single',
  double: 'double', doublerr: 'double', doubleroundrobin: 'double',
};

const TIE_BREAKER_NAMES = {
  h2h: 'H2H', headtohead: 'H2H',
  pd: 'PD', pointdifference: 'PD', pointsdifference: 'PD',
  pf: 'PF', pointsfor: 'PF', pointsscored: 'PF',
  ratio: 'RATIO', pointsratio: 'RATIO', pointratio: 'RATIO',
};

// tabs: { rules, gameTypes, divisions } — CSV text of each tab.
// Returns { config, errors }. config is null if there are any errors.
// Each error: { tab, row, message }; row is the Sheet row number (header is row 1).
export function parseConfig(tabs) {
  const errors = [];
  const rules = parseRules(tabs.rules, errors);
  const { gameTypes, forfeitScores } = parseGameTypes(tabs.gameTypes, errors);
  const divisions = parseDivisions(tabs.divisions, errors);
  if (errors.length) return { config: null, errors };
  return { config: { ...rules, gameTypes, forfeitScores, divisions }, errors };
}

// Engine options for one division, ready for rankStandings / validateScore.
export function divisionOptions(config, divisionName) {
  const division = config.divisions.find((d) => norm(d.name) === norm(divisionName));
  if (!division) throw new Error(`Unknown division "${divisionName}".`);
  return {
    gameTypes: config.gameTypes,
    forfeitScores: config.forfeitScores,
    winPoints: config.winPoints,
    restartOnPartial: config.restartOnPartial,
    cutLines: division.cutLines,
    tieBreakers: division.tieBreakers,
    eliminatorType: 'eliminator',
  };
}

export function formatError(e) {
  return `${e.tab}${e.row ? ` row ${e.row}` : ''}: ${e.message}`;
}

function parseRules(text, errors) {
  const tab = 'Rules';
  const out = {};
  const seen = new Set();
  for (const rec of readTab(tab, text, { setting: 'Setting', value: 'Value' }, errors)) {
    const name = rec.cell('setting');
    const setting = RULE_SETTINGS.find((s) => norm(s.label) === norm(name));
    if (!setting) {
      errors.push(error(tab, rec.row, `Unknown setting "${name}".`));
      continue;
    }
    if (seen.has(setting.key)) {
      errors.push(error(tab, rec.row, `"${setting.label}" is listed more than once.`));
      continue;
    }
    seen.add(setting.key);
    const v = setting.parse(rec.cell('value'));
    if (v.error) errors.push(error(tab, rec.row, `${setting.label} ${v.error}`));
    else out[setting.key] = v.value;
  }
  for (const s of RULE_SETTINGS) {
    if (!seen.has(s.key)) errors.push(error(tab, null, `Missing setting "${s.label}".`));
  }
  return out;
}

function parseGameTypes(text, errors) {
  const tab = 'GameTypes';
  const gameTypes = {};
  const forfeitScores = {};
  const columns = { type: 'Type', target: 'Points to win', cap: 'Hard cap', winBy2: 'Win by 2', forfeit: 'Forfeit score' };

  for (const rec of readTab(tab, text, columns, errors)) {
    const label = rec.cell('type');
    const key = label.toLowerCase();
    const fail = (message) => errors.push(error(tab, rec.row, `${label || 'Type'}: ${message}`));
    if (!key) { fail('Type is blank.'); continue; }
    if (key in gameTypes) { fail('listed more than once.'); continue; }

    const target = positiveInt(rec.cell('target'));
    const winBy2 = bool(rec.cell('winBy2'));
    if (target.error) fail(`Points to win ${target.error}`);
    if (winBy2.error) fail(`Win by 2 ${winBy2.error}`);
    if (target.error || winBy2.error) continue;

    const rules = { label, winBy2: winBy2.value, target: target.value };
    const capText = rec.cell('cap');
    if (rules.winBy2) {
      const cap = positiveInt(capText);
      if (cap.error) { fail(`Hard cap ${cap.error}`); continue; }
      if (cap.value <= rules.target) { fail(`Hard cap (${cap.value}) must be higher than points to win (${rules.target}).`); continue; }
      rules.cap = cap.value;
    } else if (!isBlank(capText)) {
      fail('Hard cap only applies to win-by-2 games; leave it blank or "-".');
      continue;
    }

    const forfeit = scorePair(rec.cell('forfeit'));
    if (forfeit.error) { fail(`Forfeit score ${forfeit.error}`); continue; }
    const check = validateScore(
      { type: key, homeScore: forfeit.value[0], awayScore: forfeit.value[1] },
      { gameTypes: { [key]: rules } },
    );
    if (!check.ok) { fail(`Forfeit score is not a valid win under these rules. ${check.errors[0]}`); continue; }

    gameTypes[key] = rules;
    forfeitScores[key] = forfeit.value;
  }

  if (!errors.some((e) => e.tab === tab && e.row === 1)) {
    for (const required of REQUIRED_GAME_TYPES) {
      const listed = !!gameTypes[required] || errors.some((e) => e.tab === tab && e.message.toLowerCase().startsWith(`${required}:`));
      if (!listed) errors.push(error(tab, null, `Missing required game type "${required}".`));
    }
  }
  return { gameTypes, forfeitScores };
}

function parseDivisions(text, errors) {
  const tab = 'Divisions';
  const divisions = [];
  const columns = {
    name: 'Division', teams: 'Teams', format: 'Format', games: 'Games per team', cut: 'Cut line', tieBreakers: 'Tie-breakers',
  };

  for (const rec of readTab(tab, text, columns, errors)) {
    const name = rec.cell('name');
    const before = errors.length;
    const fail = (message) => errors.push(error(tab, rec.row, `${name || 'Division'}: ${message}`));
    if (!name) fail('Division name is blank.');
    else if (divisions.some((d) => norm(d.name) === norm(name))) fail('listed more than once.');

    const teams = positiveInt(rec.cell('teams'));
    if (teams.error) fail(`Teams ${teams.error}`);
    else if (teams.value < 2) fail('Teams must be at least 2.');
    const teamCount = teams.error || teams.value < 2 ? null : teams.value;

    const formatText = rec.cell('format');
    const format = FORMATS[norm(formatText)];
    if (!format) fail(`Format "${formatText}" must be partial, single RR or double RR.`);

    let gamesPerTeam = null;
    const gamesText = rec.cell('games');
    if (format && teamCount) {
      const full = format === 'single' ? teamCount - 1 : format === 'double' ? 2 * (teamCount - 1) : null;
      if (isBlank(gamesText) && full !== null) {
        gamesPerTeam = full;
      } else {
        const g = positiveInt(gamesText);
        if (g.error) fail(`Games per team ${g.error}`);
        else if (full !== null && g.value !== full) fail(`Games per team must be ${full} for ${formatText} with ${teamCount} teams.`);
        else if (full === null && g.value > teamCount - 1) fail(`Games per team (${g.value}) is more than a full round robin (${teamCount - 1}); use single RR or double RR.`);
        else gamesPerTeam = g.value;
      }
    }

    const cutLines = [];
    const cutText = rec.cell('cut');
    if (!isBlank(cutText) && norm(cutText) !== 'none' && cutText !== '0') {
      for (const part of cutText.split(',')) {
        const c = positiveInt(part.trim());
        if (c.error) fail(`Cut line ${c.error}`);
        else if (teamCount && c.value >= teamCount) fail(`Cut line ${c.value} must be less than the number of teams (${teamCount}).`);
        else cutLines.push(c.value);
      }
    }

    const tieBreakers = [];
    const tbText = rec.cell('tieBreakers');
    if (isBlank(tbText)) fail('Tie-breakers is blank; list at least one (e.g. "H2H, PD").');
    for (const part of tbText.split(',').map((p) => p.trim()).filter(Boolean)) {
      const tb = TIE_BREAKER_NAMES[norm(part)];
      if (!tb) fail(`Unknown tie-breaker "${part}". Use: ${Object.keys(TIE_BREAKERS).join(', ')}.`);
      else if (tieBreakers.includes(tb)) fail(`Tie-breaker "${part}" is listed more than once.`);
      else tieBreakers.push(tb);
    }

    if (errors.length === before) {
      divisions.push({ name, teams: teamCount, format, gamesPerTeam, cutLines: cutLines.sort((a, b) => a - b), tieBreakers });
    }
  }
  if (divisions.length === 0 && !errors.some((e) => e.tab === tab)) errors.push(error(tab, null, 'No divisions listed.'));
  return divisions;
}

// Reads a tab's CSV into records keyed by column. Columns are found by header
// name (case, spaces and punctuation ignored), so column order doesn't matter.
function readTab(tab, text, columns, errors) {
  const rows = parseCsv(text ?? '')
    .map((cells, i) => ({ cells, row: i + 1 }))
    .filter((r) => r.cells.some((c) => c.trim() !== ''));
  if (rows.length === 0) {
    errors.push(error(tab, null, 'Tab is empty or missing.'));
    return [];
  }
  const header = rows[0].cells.map(norm);
  const index = {};
  for (const [key, label] of Object.entries(columns)) {
    const i = header.indexOf(norm(label));
    if (i === -1) errors.push(error(tab, rows[0].row, `Missing column "${label}".`));
    else index[key] = i;
  }
  if (Object.keys(index).length !== Object.keys(columns).length) return [];
  return rows.slice(1).map((r) => ({ row: r.row, cell: (key) => (r.cells[index[key]] ?? '').trim() }));
}

function positiveInt(text) {
  if (isBlank(text)) return { error: 'is blank.' };
  if (!/^\d+$/.test(text) || Number(text) === 0) return { error: `"${text}" is not a whole number above 0.` };
  return { value: Number(text) };
}

function bool(text) {
  const t = norm(text);
  if (t === 'true' || t === 'yes') return { value: true };
  if (t === 'false' || t === 'no') return { value: false };
  return { error: isBlank(text) ? 'is blank.' : `"${text}" must be TRUE or FALSE.` };
}

// "21-0" or "21–0" → [21, 0].
function scorePair(text) {
  const m = /^(\d+)\s*[-–]\s*(\d+)$/.exec(text);
  if (!m) return { error: isBlank(text) ? 'is blank.' : `"${text}" must look like 21-0.` };
  return { value: [Number(m[1]), Number(m[2])] };
}

function isBlank(text) {
  return text === '' || text === '-' || text === '–';
}

function norm(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function error(tab, row, message) {
  return { tab, row, message };
}
