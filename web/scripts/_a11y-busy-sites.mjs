// _a11y-busy-sites.mjs — list every element tag that carries `aria-busy`
// without also carrying an explicit `role`, so each site gets read before it
// is judged. Read-only helper; run from web/: node scripts/_a11y-busy-sites.mjs
//
// Why this exists: `aria-busy` is only meaningful inside a live region. On a
// generic element it announces nothing; combined with an `aria-label` on a
// subtree of aria-hidden shimmer blocks axe-core reports it as
// `aria-prohibited-attr` [serious]. The fix is a live-region role, or nothing
// at all when the flag is decorative.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

const TAG = /<([a-zA-Z][\w.]*)\b/g;

const stripComments = (s) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, a) => a + m.slice(a.length).replace(/[^\n]/g, ' '));

const files = [];
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.tsx?$/.test(e.name)) files.push(p);
  }
})(SRC);

// Tags whose role is implicit and already a live region or a status surface.
const IMPLICIT_LIVE = new Set(['section', 'nav', 'main', 'output', 'status', 'ol', 'ul', 'table']);

const rows = [];
for (const f of files) {
  const raw = readFileSync(f, 'utf8');
  const s = stripComments(raw);
  for (const m of s.matchAll(TAG)) {
    let depth = 0;
    let end = -1;
    for (let j = m.index + 1; j < s.length; j += 1) {
      const c = s[j];
      if (c === '{' || c === '(' || c === '[') depth += 1;
      else if (c === '}' || c === ')' || c === ']') depth -= 1;
      else if (c === '>' && depth === 0) {
        end = j;
        break;
      }
      if (depth < 0) break;
    }
    if (end < 0) continue;
    const attrs = s.slice(m.index, end);
    if (!/\baria-busy\b/.test(attrs) || /\brole=/.test(attrs)) continue;
    const line = s.slice(0, m.index).split('\n').length;
    rows.push({
      file: f.slice(SRC.length + 1).split('\\').join('/'),
      line,
      tag: m[1],
      implicit: IMPLICIT_LIVE.has(m[1].toLowerCase()) ? 'implicit-live' : 'generic',
      attrs: attrs.replace(/\s+/g, ' ').slice(0, 150),
    });
  }
}

for (const r of rows) console.log(`${r.file}:${r.line}  <${r.tag}>  ${r.implicit}\n    ${r.attrs}`);
console.log(`sites: ${rows.length}`);
const byTag = {};
for (const r of rows) byTag[r.tag] = (byTag[r.tag] ?? 0) + 1;
console.log('by tag:', byTag);
