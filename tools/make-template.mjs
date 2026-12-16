// Builds export/DCVL-Sheet-Template.xlsx: the six Sheet tabs (filled with the FAKE
// demo data from docs/data/demo/) plus a "Read me" tab. Upload it to Google Drive and
// open it with Google Sheets to create the tournament Sheet in one step.
// Plain Node (zlib only), no packages. Run: node tools/make-template.mjs

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateRawSync, crc32 } from 'node:zlib';
import { parseCsv } from '../docs/engine/csv.js';

const TABS = ['Teams', 'Players', 'Schedule', 'Sponsors', 'Event', 'Rules'];
const OUT = 'export/DCVL-Sheet-Template.xlsx';

// Column formats so values typed later keep the same type (Google's CSV export
// blanks out cells whose type differs from most of the column).
const FORMATS = {
  Players: { Jersey: 'text' },
  Schedule: { 'Game ID': 'text', Date: 'date', Time: 'time', 'Home Score': 'number', 'Away Score': 'number', Court: 'text' },
};
const WIDTHS = { Division: 16, Team: 22, Player: 22, Home: 22, Away: 22, Company: 30, Names: 34, Title: 50, 'Google Doc URL': 70, Setting: 16, Value: 50,  Round: 12, Date: 12, Time: 10, Court: 10 };
const STYLE = { header: 1, date: 2, time: 3, text: 4, number: 0 };

const README = [
  ['How to use this Sheet'],
  ['1. Keep the tab names exactly: Teams, Players, Schedule, Sponsors, Event, Rules. Keep the header row (row 1) of each tab.'],
  ['2. Everything in these tabs is PUBLIC on the website. Never add phone numbers, emails, ages or ratings.'],
  ['3. All teams, players and sponsors here are made-up examples. Replace them with the real ones.'],
  ['4. Team names in Schedule must match the Teams tab (capital letters and extra spaces do not matter).'],
  ['5. Round: League, QF1-QF4, SF1, SF2, Final G1, Final G2, Final G3, Eliminator (#2 v #3), Tie-break (game to 15 for a tie across the cut line), Chit (Home = team placed higher).'],
  ['6. Playoff rows can leave Home and Away blank: the website fills them in from the standings. Typing a team name overrides it.'],
  ['7. Scores: type both numbers. Leave both blank until the game is played. Forfeit: TRUE (score 21-0 league, 25-0 playoff).'],
  ['8. The website checks every score against the rules and flags any that are impossible instead of counting them.'],
  ['9. Sponsors: one row per sponsor (Division, Team, Company, Names). A team with two sponsors has two rows. Leave Team blank for a tournament-wide sponsor.'],
  ['9b. Rules: one row per Google Doc (Title, Google Doc URL; Division optional). In the Doc use Share > Anyone with the link > Viewer, and copy the link starting with https://.'],
  ['10. The website refreshes about every 60 seconds. This "Read me" tab is not shown anywhere.'],
];

// ---------- cell values ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i) => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26)));

function dateSerial(text) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (!m) return null;
  return (Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2])) - Date.UTC(1899, 11, 30)) / 86400000;
}
function timeFraction(text) {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(text);
  if (!m) return null;
  const h = (Number(m[1]) % 12) + (/pm/i.test(m[3]) ? 12 : 0);
  return (h * 60 + Number(m[2])) / 1440;
}

function cell(ref, value, kind) {
  const s = kind ? ` s="${STYLE[kind]}"` : '';
  if (value === '') return '';
  if (kind === 'date' && dateSerial(value) !== null) return `<c r="${ref}"${s}><v>${dateSerial(value)}</v></c>`;
  if (kind === 'time' && timeFraction(value) !== null) return `<c r="${ref}"${s}><v>${timeFraction(value)}</v></c>`;
  if (kind === 'number' && /^\d+$/.test(value)) return `<c r="${ref}"><v>${value}</v></c>`;
  return `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${esc(value)}</t></is></c>`;
}

function sheetXml(name, rows) {
  const header = rows[0];
  const kinds = header.map((h) => FORMATS[name]?.[h] ?? null);
  const cols = header.map((h, i) => {
    const style = kinds[i] && kinds[i] !== 'number' ? ` style="${STYLE[kinds[i]]}"` : '';
    return `<col min="${i + 1}" max="${i + 1}" width="${WIDTHS[h] ?? 14}" customWidth="1"${style}/>`;
  }).join('');
  const data = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
    const ref = `${colName(ci)}${ri + 1}`;
    return ri === 0 ? cell(ref, v, 'header') : cell(ref, v, kinds[ci]);
  }).join('')}</row>`).join('');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    + `<cols>${cols}</cols><sheetData>${data}</sheetData></worksheet>`;
}

// ---------- workbook ----------
const sheets = TABS.map((name) => {
  const rows = parseCsv(readFileSync(`docs/data/demo/${name}.csv`, 'utf8')).filter((r) => r.some((c) => c !== ''));
  const width = rows[0].length;
  return { name, rows: rows.map((r) => Array.from({ length: width }, (_, i) => (r[i] ?? '').trim())) };
});
sheets.push({ name: 'Read me', rows: README });
WIDTHS['How to use this Sheet'] = 130;

const files = {
  '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
    + '</Types>',
  '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
    + '</Relationships>',
  'xl/workbook.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
    + sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')
    + '</sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
    + `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
    + '</Relationships>',
  'xl/styles.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts>'
    + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="5">'
    + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
    + '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
    + '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
    + '<xf numFmtId="18" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
    + '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
    + '</cellXfs></styleSheet>',
};
sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(s.name, s.rows); });

// ---------- zip ----------
const locals = [];
const centrals = [];
let offset = 0;
for (const [name, text] of Object.entries(files)) {
  const raw = Buffer.from(text, 'utf8');
  const data = deflateRawSync(raw);
  const nameBuf = Buffer.from(name, 'utf8');
  const crc = crc32(raw);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(0, 10); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0, 8);
  central.writeUInt16LE(8, 10); central.writeUInt32LE(0, 12); central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
  locals.push(local, nameBuf, data);
  centrals.push(central, nameBuf);
  offset += 30 + nameBuf.length + data.length;
}
const centralBuf = Buffer.concat(centrals);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
end.writeUInt32LE(centralBuf.length, 12); end.writeUInt32LE(offset, 16);

mkdirSync('export', { recursive: true });
writeFileSync(OUT, Buffer.concat([...locals, centralBuf, end]));
console.log(`Wrote ${OUT} (${sheets.map((s) => `${s.name} ${s.rows.length - 1}`).join(', ')})`);
