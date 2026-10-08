// typography-census.mjs — wave-40 type-scale census, the measured half of
// the scale contract. anti-patterns.mjs owns the mechanical rules
// (type-role-orphan / -signature / -cluster); this script counts what the
// tree actually consumes: every text-<role> site in web/src, cross-
// referenced against the roles globals.css @theme declares.
// It is a census, not a gate — it always exits 0.
// Report → .flagship/wave40/typography-census.txt
//
// Run:   node scripts/typography-census.mjs
// Exit:  0 always (report-only by design)
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(WEB, 'src');
const GLOBALS = join(SRC, 'app', 'globals.css');
const REPORT = join(WEB, '..', '.flagship', 'wave40', 'typography-census.txt');

// ── source walk (same harness as anti-patterns.mjs) ───────────────────────
const files = [];
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(tsx?|jsx?)$/.test(e.name)) files.push(p);
  }
})(SRC);

// Length-preserving comment strip so match indexes still map to real lines.
const stripComments = (s) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, a) => a + m.slice(a.length).replace(/[^\n]/g, ' '));
const rel = (f) => relative(SRC, f).split('\\').join('/');
const lineOf = (s, idx) => s.slice(0, idx).split('\n').length;

// ── globals.css tables (identical parse to anti-patterns.mjs §wave-40) ────
const globalsCss = readFileSync(GLOBALS, 'utf8');
const typeRoles = new Map(); // role -> { size, lineHeight, letterSpacing, fontWeight }
for (const block of globalsCss.matchAll(/@theme\b[^{]*\{([\s\S]*?)^\}/gm)) {
  for (const m of block[1].matchAll(/--text-([a-z0-9*-]+)\s*:\s*([^;\n]+);/g)) {
    if (m[1].includes('*')) continue; // `--text-*: initial` — the namespace wipe
    const [role, sub] = m[1].split('--'); // `--` separates the sub-key, never the role
    if (!typeRoles.has(role)) typeRoles.set(role, {});
    const r = typeRoles.get(role);
    const v = m[2].trim();
    if (!sub) r.size = parseFloat(v);
    else if (sub === 'line-height') r.lineHeight = parseFloat(v);
    else if (sub === 'letter-spacing') r.letterSpacing = parseFloat(v);
    else if (sub === 'font-weight') r.fontWeight = Number(v);
  }
}
const SERIF_REGISTER = new Set(); // .text-* rules that set font-family — own register
const UPPER_ROLES = new Set();    // .text-* rules that set text-transform: uppercase
for (const m of globalsCss.matchAll(/((?:\.text-[a-z0-9-]+\s*,?\s*)+)\{([^}]*)\}/g)) {
  const sels = [...m[1].matchAll(/\.text-([a-z0-9-]+)/g)].map((x) => x[1]);
  if (/\bfont-family\s*:/.test(m[2])) for (const r of sels) SERIF_REGISTER.add(r);
  if (/text-transform\s*:\s*uppercase/.test(m[2])) for (const r of sels) UPPER_ROLES.add(r);
}
const COLOR_TOKENS = new Set(
  [...globalsCss.matchAll(/--color-([a-z0-9-]+)\s*:/g)].map((m) => m[1]),
);
// Non-size, non-colour text-* vocabulary: alignment (incl. v4 logical
// start/end), colour keywords needing no token, text-wrap and overflow
// utilities, and the SVG text-anchor attribute spelling.
const TEXT_NONSIZE = new Set([
  'left', 'right', 'center', 'justify', 'start', 'end',
  'inherit', 'current', 'transparent',
  'wrap', 'nowrap', 'balance', 'pretty',
  'ellipsis', 'clip', 'anchor',
]);
const TEXT_TOKEN = /(?<![\w-])text-([a-z0-9][a-z0-9-]*|\[[^\]]+\])/g;
const ARB_SIZE = /^-?[\d.]+(?:px|rem|em|%)$|^(?:length|size)\s*:|^var\(--text-|^(?:calc|clamp|min|max)\(/;

// A capitalized declaration is treated as a component boundary — the honest
// approximation this census ships: region = declaration → next capitalized
// declaration, no JSX parse. It over-counts versus the real render tree
// (helpers, class maps and sibling markup inside the span all count toward
// the component; a component rendered by another component inherits the
// parent's span), so the >4-sizes flag is a prompt to look, not a gate.
const COMPONENT = /(?:^|\n)[ \t]*(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function\s+([A-Z][\w]*)|const\s+([A-Z][\w]*)\s*[=:])/g;

// ── scan ──────────────────────────────────────────────────────────────────
const usage = new Map();       // role -> { sites, files:Set }
const orphans = [];            // { token, file, line }
const arbitrary = [];          // { value, file, line, justified }
const fileSizes = [];          // { file, sizes:Set }
const componentFlags = [];     // { file, name, count, sizes }

for (const f of files) {
  const raw = readFileSync(f, 'utf8');
  const s = stripComments(raw);
  const arbOk = /wave40-arb/.test(raw); // the marker is a comment — read unstripped
  const sizes = new Set();
  const regions = [...s.matchAll(COMPONENT)]
    .map((m) => ({ name: m[1] ?? m[2], start: m.index, sizes: new Set() }));
  if (!regions.length) regions.push({ name: rel(f), start: 0, sizes: new Set(), pseudo: true });
  regions.forEach((r, i) => { r.end = i + 1 < regions.length ? regions[i + 1].start : s.length; });
  const regionAt = (idx) => {
    for (let i = regions.length - 1; i >= 0; i -= 1) if (idx >= regions[i].start) return regions[i];
    return regions[0];
  };
  for (const m of s.matchAll(TEXT_TOKEN)) {
    const tok = m[1];
    if (tok.startsWith('[')) {
      const inner = tok.slice(1, -1).trim();
      if (!ARB_SIZE.test(inner)) continue; // colour-ish arbitrary — not a size
      arbitrary.push({ value: inner, file: rel(f), line: lineOf(s, m.index), justified: arbOk });
      const px = parseFloat(inner);
      if (!Number.isNaN(px)) { sizes.add(px); regionAt(m.index).sizes.add(px); }
      continue;
    }
    if (typeRoles.has(tok)) {
      const u = usage.get(tok) || { sites: 0, files: new Set() };
      u.sites += 1;
      u.files.add(rel(f));
      usage.set(tok, u);
      const px = typeRoles.get(tok).size;
      sizes.add(px);
      regionAt(m.index).sizes.add(px);
    } else if (!COLOR_TOKENS.has(tok) && !TEXT_NONSIZE.has(tok)) {
      orphans.push({ token: tok, file: rel(f), line: lineOf(s, m.index) });
    }
  }
  fileSizes.push({ file: rel(f), sizes });
  // >4 distinct sizes in one component's returned markup is the flag —
  // the wave-40 browse contract is ≤3, so 4 is a warning and 5+ a flag.
  if (f.endsWith('.tsx'))
    for (const r of regions)
      if (!r.pseudo && r.sizes.size > 4)
        componentFlags.push({ file: rel(f), name: r.name, count: r.sizes.size, sizes: [...r.sizes].sort((a, b) => a - b) });
}

// ── report ────────────────────────────────────────────────────────────────
const pad = (v, n) => String(v).padEnd(n);
const stamp = new Date().toISOString().slice(0, 10);
const out = [
  `wave-40 typography census — ${stamp}`,
  `scope: web/src/**/*.{ts,tsx} (${files.length} files) · ${typeRoles.size} roles parsed from src/app/globals.css @theme`,
  '',
  '── declared scale ──────────────────────────────────────────────────────',
  `${pad('role', 18)}${pad('px', 5)}${pad('lead', 6)}${pad('track', 7)}${pad('wght', 5)}${pad('case', 6)}register`,
];
for (const [role, r] of [...typeRoles.entries()].sort((a, b) => a[1].size - b[1].size))
  out.push(`${pad(role, 18)}${pad(r.size, 5)}${pad(r.lineHeight ?? '—', 6)}${pad(r.letterSpacing ?? '—', 7)}${pad(r.fontWeight ?? '—', 5)}${pad(UPPER_ROLES.has(role) ? 'upper' : 'lower', 6)}${SERIF_REGISTER.has(role) ? 'serif — exempt register' : 'sans'}`);

out.push('', '── role usage (sites / files, most-used first) ──────────────────────────');
const used = [...usage.entries()].sort((a, b) => b[1].sites - a[1].sites);
for (const [role, u] of used) out.push(`${pad(role, 18)}${pad(u.sites, 6)}sites · ${u.files.size} files`);
const unused = [...typeRoles.keys()].filter((r) => !usage.has(r));
out.push('', unused.length ? `declared but unused: ${unused.join(', ')}` : 'every declared role is used');

const ranked = fileSizes.filter((x) => x.sizes.size).sort((a, b) => b.sizes.size - a.sizes.size);
const dist = new Map();
for (const x of ranked) dist.set(x.sizes.size, (dist.get(x.sizes.size) || 0) + 1);
out.push('', '── distinct type sizes per file ────────────────────────────────────────',
  `distribution: ${[...dist.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k} sizes → ${v} files`).join(' · ')}`,
  `top 20 of ${ranked.length} files using type:`);
for (const x of ranked.slice(0, 20))
  out.push(`${pad(x.sizes.size, 4)}${x.file}  (${[...x.sizes].sort((a, b) => a - b).join(' ')})`);

out.push('', '── components spanning >4 distinct sizes (heuristic — see method) ──────');
if (componentFlags.length)
  for (const c of componentFlags)
    out.push(`${c.file} :: ${c.name} — ${c.count} sizes (${c.sizes.join(' ')})`);
else out.push('none');

out.push('', '── arbitrary sizes text-[…] (scale bypass — `wave40-arb` comment = justified) ──');
if (arbitrary.length)
  for (const a of arbitrary)
    out.push(`${a.file}:${a.line}  text-[${a.value}]${a.justified ? '  (wave40-arb)' : '  UNJUSTIFIED — fails type-role-orphan'}`);
else out.push('none');

out.push('', '── orphan text-* tokens (not a role, colour or non-size utility — hard-fail list) ──');
if (orphans.length) for (const o of orphans) out.push(`${o.file}:${o.line}  text-${o.token}`);
else out.push('none');

out.push('', '── method ────────────────────────────────────────────────────────────',
  '· sites count every text-<role> occurrence including variant-prefixed (md:text-body); comments are stripped before scanning.',
  '· colour text-* utilities are not listed by hand — text-<name> is a colour when --color-<name> exists in globals.css. Alignment/wrap/overflow keywords are excluded as non-size.',
  '· component regions are approximated by capitalized function/const declarations — JSX is not parsed: helper code and class maps inside a span count toward the component, so a >4 flag means "inspect", not "fail".',
  '· this tool never fails the build; the enforced twins live in anti-patterns.mjs (type-role-orphan / type-role-signature / type-role-cluster).');

const text = out.join('\n');
console.log(text);
mkdirSync(dirname(REPORT), { recursive: true });
writeFileSync(REPORT, text + '\n');
console.log(`\nreport: ${REPORT}`);
process.exit(0);
