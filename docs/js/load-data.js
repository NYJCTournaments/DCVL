// Loads Sheet tabs as CSV text. If site.config.json has no sheetId, reads the
// demo CSVs in data/demo/ instead. Follows the CLAUDE.md fetch rules: tabs by
// NAME, cache-busting timestamp, credentials omitted, no AbortController.

export async function loadSiteConfig() {
  const res = await fetch(`site.config.json?t=${Date.now()}`, { credentials: 'omit' });
  if (!res.ok) throw new Error(`Couldn't load site.config.json (HTTP ${res.status}).`);
  return res.json();
}

export function tabUrl(sheetId, tabName, now = Date.now()) {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq` +
    `?tqx=out:csv&sheet=${encodeURIComponent(tabName)}&t=${now}`;
}

// Returns { source: 'demo' | 'sheet', loadedAt, tabs: { [name]: text | null }, failures: [string] }.
// A tab that fails to load is null and listed in failures; the others still load.
export async function loadTabs(names) {
  const site = await loadSiteConfig();
  const sheetId = site.sheetId || null;
  const now = Date.now();
  const tabs = {};
  const failures = [];

  await Promise.all(names.map(async (name) => {
    const url = sheetId ? tabUrl(sheetId, name, now) : `data/demo/${encodeURIComponent(name)}.csv?t=${now}`;
    try {
      const res = await fetch(url, sheetId ? { credentials: 'omit', mode: 'cors' } : { credentials: 'omit' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      tabs[name] = await res.text();
    } catch (e) {
      tabs[name] = null;
      failures.push(`Couldn't load the ${name} tab (${e.message}).`);
    }
  }));

  return { source: sheetId ? 'sheet' : 'demo', loadedAt: new Date(now), tabs, failures };
}
