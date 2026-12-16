// Loads CSV text for the site. Two sources:
//   - Rule settings (scoring, divisions, tie-breakers): always the files in data/settings/.
//   - The six Sheet tabs: the Google Sheet in site.config.json, or the fake demo CSVs
//     in data/demo/ while sheetId is null.
// Follows the CLAUDE.md fetch rules: tabs by NAME, cache-busting timestamp,
// credentials omitted, no AbortController.

export async function loadSiteConfig() {
  const res = await fetch(`site.config.json?t=${Date.now()}`, { credentials: 'omit' });
  if (!res.ok) throw new Error(`Couldn't load site.config.json (HTTP ${res.status}).`);
  return res.json();
}

// headers=1 stops Google guessing how many header rows a tab has.
export function tabUrl(sheetId, tabName, now = Date.now()) {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq` +
    `?tqx=out:csv&headers=1&sheet=${encodeURIComponent(tabName)}&t=${now}`;
}

const MAX_BYTES = 2 * 1024 * 1024;

async function getText(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error('response too large');
  // A private Sheet answers with a Google sign-in page instead of CSV.
  if (/^\s*<!doctype html|^\s*<html/i.test(text)) throw new Error('the Sheet is not shared as "Anyone with the link"');
  return text;
}

// Returns { tabs: { [name]: text | null }, failures: [string] }. A failed tab is null.
async function loadMany(names, urlFor, options) {
  const tabs = {};
  const failures = [];
  await Promise.all(names.map(async (name) => {
    try {
      tabs[name] = await getText(urlFor(name), options);
    } catch (e) {
      tabs[name] = null;
      failures.push(`Couldn't load the ${name} tab (${e.message}).`);
    }
  }));
  return { tabs, failures };
}

// Rule settings and sample games from data/settings/ (never from the Sheet).
export async function loadSettings(names) {
  const now = Date.now();
  return loadMany(names, (n) => `data/settings/${encodeURIComponent(n)}.csv?t=${now}`, { credentials: 'omit' });
}

// The six Sheet tabs. site: loadSiteConfig() result.
export async function loadSheetTabs(site, names) {
  const now = Date.now();
  const sheetId = site.sheetId || null;
  const result = sheetId
    ? await loadMany(names, (n) => tabUrl(sheetId, n, now), { credentials: 'omit', mode: 'cors' })
    : await loadMany(names, (n) => `data/demo/${encodeURIComponent(n)}.csv?t=${now}`, { credentials: 'omit' });
  return { source: sheetId ? 'sheet' : 'demo', loadedAt: new Date(now), ...result };
}
