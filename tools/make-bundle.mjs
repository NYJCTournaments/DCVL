// Builds export/DCVL-bundle.md: every project file in one Markdown document,
// HANDOFF.md and CLAUDE.md first, for uploading to a claude.ai Project.
// Plain Node, no packages. Re-run whenever the code changes.
//
// Usage: node tools/make-bundle.mjs

import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT_DIR = join(ROOT, 'export');
const OUT = join(OUT_DIR, 'DCVL-bundle.md');

// Same exclusions as .gitignore, plus git internals.
const SKIP_DIRS = new Set(['.git', 'export', 'node_modules', '.vscode']);
const SKIP_PATHS = new Set(['tools/my-rules', 'tools/my-games.csv']);
const SKIP_FILES = /^(\.env.*|.*credentials.*|.*\.key|Thumbs\.db|desktop\.ini|\.DS_Store)$/i;
const FIRST = ['HANDOFF.md', 'CLAUDE.md'];
const LANG = { '.js': 'js', '.mjs': 'js', '.json': 'json', '.html': 'html', '.css': 'css', '.md': 'markdown', '.csv': 'csv' };

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = relative(ROOT, full).split(sep).join('/');
    if (SKIP_PATHS.has(rel)) continue;
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(name)) files.push(...walk(full));
    } else if (!SKIP_FILES.test(name)) {
      files.push(rel);
    }
  }
  return files;
}

const all = walk(ROOT).sort();
const files = [...FIRST.filter((f) => all.includes(f)), ...all.filter((f) => !FIRST.includes(f))];

// A fence longer than any backtick run in the file, so nested code blocks survive.
function fence(text) {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((m) => m.length));
  return '`'.repeat(Math.max(3, longest + 1));
}

const parts = [
  '# DCVL Tournament App — full project bundle',
  '',
  `Generated ${new Date().toISOString().slice(0, 10)} by \`node tools/make-bundle.mjs\`. ` +
    `${files.length} files. Start with HANDOFF.md, then CLAUDE.md.`,
  '',
  '## Files',
  '',
  ...files.map((f) => `- ${f}`),
  '',
];
for (const f of files) {
  const text = readFileSync(join(ROOT, f), 'utf8');
  const ticks = fence(text);
  parts.push(`## File: ${f}`, '', `${ticks}${LANG[extname(f)] ?? ''}`, text.replace(/\s+$/, ''), ticks, '');
}

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT, parts.join('\n'));
console.log(`Wrote ${relative(ROOT, OUT)} (${files.length} files, ${Math.round(statSync(OUT).size / 1024)} KB)`);
