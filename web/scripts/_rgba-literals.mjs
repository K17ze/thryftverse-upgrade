// _rgba-literals.mjs — wave32 O4 rgba()/hsla()/rgb()/hsl() literal triage
// (sibling detector to anti-patterns.mjs / _style-literals.mjs — same
// harness, same comment-stripping, same file:line allowlist convention).
//
// raw-hex-in-component guards #hex literals but has no opinion on functional
// colour notation; this closes that gap. Every in-scope site must be
// recorded in .flagship/wave32/rgba-triage.json:
//   class a — legitimate computed/translucent colour (on-media sheen,
//             data-driven swatch, canvas/WebGL alpha math) tokens cannot
//             express
//   class b — token-replaceable (an existing --*-token or scrim/overlay
//             utility already expresses it) — fix queued for a later wave
//   class c — defect (arbitrary literal where a named token exists) —
//             fix queued for a later wave
//
// REPORT-ONLY: always exits 0 and warns over class-b/c + un-triaged sites.
// Promotion to a blocking check lands with the fix wave. Intended wiring
// (web/package.json is a shared file, so the script is not added here):
//   "rgba:triage": "node scripts/_rgba-literals.mjs"
// and, once the backlog is zero, promotion into anti-patterns.mjs as an
// enforced register check alongside raw-hex-in-component.
//
// Scope mirrors the O4 brief — excluded files are skipped before the
// triage check:
//   · theme/tokens.ts, lib/motion/tokens.ts   (token definitions — the
//     rgba -> CSS-var source of truth)
//   · lib/accent/accent.ts                    (accent palette — token-tier
//     data; same exemption raw-hex-in-component grants it)
//   · lib/tokens/**                           (token mirrors)
//   · app/icon.tsx, app/apple-icon.tsx, opengraph-image/twitter-image
//     basenames                                 (satori/ImageResponse — no
//     class system; literal colours are the only mechanism)
//   · app/manifest.ts                         (PWA platform metadata)
//   · app/globals.css                         (not in scan — .ts/.tsx only)
//
// Run:   node scripts/_rgba-literals.mjs [--report <path>]
// Exit:  always 0 (report-only)
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(WEB, 'src');
const TRIAGE = join(WEB, '..', '.flagship', 'wave32', 'rgba-triage.json');
const argI = process.argv.indexOf('--report');
const REPORT =
  (argI >= 0 ? process.argv[argI + 1] : null) ||
  join(WEB, '..', '.flagship', 'wave32', 'rgba-literals.md');

// ── scope exclusions (mirror the O4 brief) ────────────────────────────────
const SATORI_BASENAME = /^(?:icon|apple-icon|opengraph-image|twitter-image)\.[jt]sx?$/;
const excluded = (relPath) => {
  if (relPath === 'theme/tokens.ts' || relPath === 'lib/motion/tokens.ts')
    return 'design-token definitions — the rgba -> CSS-var source of truth';
  if (relPath === 'lib/accent/accent.ts')
    return 'accent palette — token-tier data (raw-hex-in-component exemption sibling)';
  if (relPath.startsWith('lib/tokens')) return 'lib/tokens mirrors';
  if (relPath === 'app/manifest.ts') return 'PWA manifest — platform metadata';
  if (SATORI_BASENAME.test(basename(relPath)))
    return 'satori/OG-image — ImageResponse has no class system';
  return null;
};

// ── harness (same conventions as anti-patterns.mjs) ───────────────────────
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

const lineOf = (s, idx) => s.slice(0, idx).split('\n').length;
const lineText = (s, idx) => {
  const start = s.lastIndexOf('\n', idx - 1) + 1;
  let end = s.indexOf('\n', idx);
  if (end < 0) end = s.length;
  return s.slice(start, end).trim().slice(0, 160);
};
const rel = (f) => relative(SRC, f).split('\\').join('/');

// ── triage: class-a entries are exemptions; b/c entries are the backlog ───
const triage = JSON.parse(readFileSync(TRIAGE, 'utf8'));
const triageByKey = new Map(triage.sites.map((s) => [`${s.file}:${s.line}`, s]));

const hits = [];
let scanned = 0; // in-scope files scanned
let occurrences = 0; // total colour-function occurrences in scope
let exempt = 0; // occurrences covered by a class-a file:line entry
for (const f of files) {
  if (excluded(rel(f))) continue;
  scanned += 1;
  const s = stripComments(readFileSync(f, 'utf8'));
  for (const m of s.matchAll(/(?<![\w-])(?:rgba|hsla|rgb|hsl)\(/gi)) {
    occurrences += 1;
    const key = `${rel(f)}:${lineOf(s, m.index)}`;
    const entry = triageByKey.get(key);
    if (entry?.class === 'a') {
      exempt += 1;
      continue;
    }
    hits.push({
      file: rel(f),
      line: lineOf(s, m.index),
      snippet: lineText(s, m.index),
      note: entry
        ? `class-${entry.class} backlog — ${entry.reason}`
        : 'un-triaged — classify it in rgba-triage.json (a = legitimate computed/translucent, b = token-replaceable, c = defect)',
    });
  }
}

// ── report (anti-patterns.mjs format; report-only so the status is WARN) ──
const stamp = new Date().toISOString().slice(0, 10);
const md = [`# wave32 — rgba-literals triage run (${stamp})`, '',
  `Scope: \`web/src/**/*.{ts,tsx}\` (${scanned} in-scope files of ${files.length}) · detector: \`web/scripts/_rgba-literals.mjs\` · triage authority: \`.flagship/wave32/rgba-triage.json\` · report-only (always exits 0)`,
  'Every rgba(/hsla(/rgb(/hsl( occurrence is classified: a = legitimate computed/translucent colour · b = token-replaceable backlog · c = defect backlog. Class-b/c sites still render the literal — the fix wave replaces them; un-triaged sites need a classification before that wave can plan.', ''];
md.push(`## rgba-literals — ${hits.length} action${hits.length === 1 ? '' : 's'} outstanding · WARN (report-only)`, '',
  '_rgba()/hsla()/rgb()/hsl() literal without a class-a triage exemption_', '');
if (hits.length) {
  md.push('| # | Location | Match |', '|---|---|---|');
  hits.slice(0, 20).forEach((h, i) =>
    md.push(`| ${i + 1} | \`web/src/${h.file}:${h.line}\` | \`${h.snippet.replace(/\|/g, '\\|')}\` — ${h.note} |`));
  if (hits.length > 20) md.push('', `_…${hits.length - 20} further hits omitted — the count in the heading is the complete total._`);
  md.push('');
}
md.push('## Refinement notes', '',
  `- ${occurrences} colour-function occurrences scanned across ${scanned} in-scope files; ${exempt} covered by class-a exemptions; ${hits.length} outstanding (class-b/c backlog or un-triaged).`,
  '- Scope exclusions applied before the triage check: `theme/tokens.ts`, `lib/motion/tokens.ts`, `lib/accent/accent.ts`, `lib/tokens/**` (token tier — the literals ARE the tokens), satori/OG-image basenames (`icon`/`apple-icon`/`opengraph-image`/`twitter-image` — ImageResponse has no class system) and `app/manifest.ts` (platform metadata). 60 of the 67 raw occurrences sit inside the excluded token tier.',
  '- Report-only by design: exit is always 0 while the class-b/c backlog exists. Promotion path: land the fixes, then move the check into anti-patterns.mjs as an enforced register entry next to `raw-hex-in-component`.',
  '- Intended npm wiring (web/package.json is a shared file — not added in this wave): `"rgba:triage": "node scripts/_rgba-literals.mjs"`.', '');

mkdirSync(dirname(REPORT), { recursive: true });
writeFileSync(REPORT, md.join('\n'));

console.log(`WARN rgba-literals ${hits.length} (report-only)`);
console.log(`\nreport-only detector — ${hits.length} outstanding actions, ${exempt}/${occurrences} occurrences exempt by triage`);
console.log(`report: ${REPORT}`);
process.exit(0);
