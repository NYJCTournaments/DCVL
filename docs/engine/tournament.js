// Puts it all together: rule settings + the six Sheet tabs → everything the site
// shows. Pure: no DOM, no network, so the whole tournament can be tested in Node.

import { validateScore } from './scoring.js';
import { rankStandings } from './tiebreak.js';
import { divisionOptions } from './config.js';
import { buildBracket } from './bracket.js';
import { same, timeValue } from './sheet.js';

// config: parseConfig() result. sheet: parseSheet() result.
// Returns {
//   divisions: [{ name, settings, teams: [name], table, leagueDone, leaguePlayed, leagueTotal, bracket }],
//   games: schedule rows, sorted, each with { status, result, error, homeName, awayName, homeLabel, awayLabel },
//   problems: [{ tab, row, message }]  — for the organizer
// }
export function buildTournament(config, sheet) {
  const problems = [...sheet.problems];
  const known = config.divisions;
  const divisionOf = (name) => known.find((d) => same(d.name, name));

  // Teams per division, in Teams-tab order.
  const teamsBy = new Map(known.map((d) => [d.name, []]));
  for (const t of sheet.teams) {
    const d = divisionOf(t.division);
    if (!d) { problems.push({ tab: 'Teams', row: null, message: `Division "${t.division}" (team ${t.name}) isn't one of: ${known.map((k) => k.name).join(', ')}.` }); continue; }
    teamsBy.get(d.name).push(t.name);
  }

  // Validate every played game and resolve team names to the Teams tab spelling.
  const games = sheet.schedule.map((g) => {
    const d = divisionOf(g.division);
    const teams = d ? teamsBy.get(d.name) : [];
    const canon = (n) => (n ? teams.find((t) => same(t, n)) ?? n : '');
    const out = { ...g, division: d ? d.name : g.division, home: canon(g.home), away: canon(g.away), status: 'upcoming', result: null, error: null };
    if (!d) {
      out.status = 'invalid';
      out.error = `Division "${g.division}" isn't one of: ${known.map((k) => k.name).join(', ')}.`;
    } else if (g.round.kind === 'chit') {
      out.status = g.home && g.away ? 'final' : 'upcoming';
    } else if (g.played) {
      const check = validateScore(
        { type: g.round.gameType, homeScore: g.homeScore, awayScore: g.awayScore, forfeit: g.forfeit },
        { gameTypes: config.gameTypes, forfeitScores: config.forfeitScores },
      );
      if (check.ok) { out.status = 'final'; out.result = { winner: check.winner }; } else { out.status = 'invalid'; out.error = check.errors.join(' '); }
    }
    if (d && g.round.kind === 'league' && (g.home || g.away)) {
      for (const n of [out.home, out.away]) {
        if (!teams.includes(n)) {
          out.status = 'invalid';
          out.error = `"${n || '(blank)'}" isn't a ${d.name} team in the Teams tab.`;
          out.result = null;
        }
      }
      if (out.home && same(out.home, out.away)) { out.status = 'invalid'; out.error = 'A team can\'t play itself.'; out.result = null; }
    }
    if (out.status === 'invalid') problems.push({ tab: 'Schedule', row: g.row, message: `${g.id}: ${out.error}` });
    return out;
  });

  const divisions = known.map((settings) => {
    const teams = teamsBy.get(settings.name);
    const mine = games.filter((g) => g.division === settings.name);
    const league = mine.filter((g) => g.round.kind === 'league');
    const leagueDone = league.length > 0 && league.every((g) => g.status === 'final');

    const resolutions = [];
    for (const g of mine) {
      if (g.round.kind === 'tiebreak' && g.status === 'final') {
        resolutions.push({ type: 'eliminator', teams: [g.home, g.away], game: { home: g.home, away: g.away, homeScore: g.homeScore, awayScore: g.awayScore, forfeit: g.forfeit } });
      }
      if (g.round.kind === 'chit' && g.status === 'final') {
        resolutions.push({ type: 'chit', teams: [g.home, g.away], order: [g.home, g.away], note: 'Chit row in Schedule' });
      }
    }

    const table = rankStandings(
      teams.map((name) => ({ id: name, name })),
      league.filter((g) => g.status === 'final').map((g) => ({ type: 'league', home: g.home, away: g.away, homeScore: g.homeScore, awayScore: g.awayScore, forfeit: g.forfeit })),
      { ...divisionOptions(config, settings.name), resolutions },
    );
    for (const w of table.warnings) problems.push({ tab: 'Schedule', row: null, message: `${settings.name}: ${w}` });

    const playoffRows = mine.filter((g) => ['qf', 'sf', 'final', 'elim'].includes(g.round.kind));
    const bracket = buildBracket({ teams: teams.length, cutLines: settings.cutLines }, { leagueDone, ranked: table.standings }, playoffRows);

    // Label playoff rows that don't have teams typed yet ("#1 seed", "Winner QF1").
    for (const m of bracket.matches) {
      for (const g of m.rows) {
        g.homeName = g.home || m.home.name || '';
        g.awayName = g.away || m.away.name || '';
        g.homeLabel = m.home.label;
        g.awayLabel = m.away.label;
      }
    }

    return {
      name: settings.name,
      settings,
      teams,
      table,
      leagueDone,
      leaguePlayed: league.filter((g) => g.status === 'final').length,
      leagueTotal: league.length,
      bracket,
    };
  });

  for (const g of games) {
    if (g.homeName === undefined) { g.homeName = g.home; g.awayName = g.away; }
  }
  games.sort(compareGames);
  return { divisions, games, problems };
}

export function compareGames(a, b) {
  return (a.date || '9999').localeCompare(b.date || '9999')
    || timeValue(a.time) - timeValue(b.time)
    || String(a.court).localeCompare(String(b.court), undefined, { numeric: true })
    || a.row - b.row;
}
