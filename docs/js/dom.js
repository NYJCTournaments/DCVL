// Tiny DOM helper. Strings always become text nodes, never HTML, so nothing typed
// into the Google Sheet can inject markup or scripts (CLAUDE.md: sanitize sheet data).

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, '');
    else if (v !== false && v != null) node.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false || c === '') continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export const $ = (id) => document.getElementById(id);

// Word joiners keep "25–24" on one line.
export const scoreText = (a, b) => `${a}⁠–⁠${b}`;

// External link (only ever called with https URLs from safeUrl).
export function extLink(href, ...children) {
  return el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, ...children);
}

// "2027-02-07" → "Sun, Feb 7"; anything else unchanged.
export function dateLabel(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text ?? '');
  if (!m) return text ?? '';
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    .toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
