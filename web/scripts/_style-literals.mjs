// _style-literals.mjs — wave31 style={{ triage gate (sibling detector to
// anti-patterns.mjs; the orchestrator wires it into the register run).
//
// Scans web/src/**/*.{ts,tsx} for inline `style={{` object literals and
// fails on any site that is not recorded as a named class-a (computed
// geometry / legitimately dynamic) exemption in
// .flagship/wave31/style-triage.json. Sites already migrated to classes
// disappear from the scan by construction; class-b/c entries document
// fixed sites (their style={{ is gone) and never satisfy the allowlist.
//
// Scope mirrors the wave31 brief — excluded files are owned by another
// agent and are skipped before the allowlist check:
//   · components/layout/**                                  (all)
//   · DepartmentNav / pager / tab / breadcrumb components   (basename)
//   · feed-bar components under components/home/**          (bar/pill files)
//   · app/globals.css                                       (not in scan — no style={{ jsx)
//
// Run:   node scripts/_style-literals.mjs [--report <path>]
// Exit:  0 clean · 1 violations
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(WEB, 'src');
const TRIAGE = join(WEB, '..', '.flagship', 'wave31', 'style-triage.json');
const argI = process.argv.indexOf('--report');
const REPORT =
  (argI >= 0 ? process.argv[argI + 1] : null) ||
  join(WEB, '..', '.flagship', 'wave31', 'style-literals.md');

// ── scope exclusions (mirror the wave31 brief) ────────────────────────────
const HOME_FEED_BAR = /(?:^|[A-Za-z])(?:ControlBar|FeedBar|Pill)\.tsx$/;
const excluded = (relPath) => {
  if (relPath.startsWith('components/layout/')) return 'components/layout/**';
  const base = basename(relPath);
  if (/DepartmentNav/i.test(base)) return 'DepartmentNav components';
  if (/(?:^|[A-Za-z])(?:Pager|Pagination)\.tsx?$/i.test(base)) return 'pager components';
  if (/Breadcrumb\.tsx?$/i.test(base)) return 'breadcrumb components';
  if (/(?:^|[A-Za-z])Tabs?\.tsx$/i.test(base) || /TabRail|ListTabs|rovingTabindex/i.test(base))
    return 'tab components';
  if (relPath.startsWith('components/home/') && HOME_FEED_BAR.test(base))
    return 'feed-bar components under components/home/**';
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

// ── allowlist: class-a entries only ───────────────────────────────────────
const triage = JSON.parse(readFileSync(TRIAGE, 'utf8'));
const allowlist = new Set(
  triage.sites.filter((s) => s.class === 'a').map((s) => `${s.file}:${s.line}`),
);

const hits = [];
let scanned = 0;
let skipped = 0;
for (const f of files) {
  const why = excluded(rel(f));
  if (why) continue;
  const s = stripComments(readFileSync(f, 'utf8'));
  for (const m of s.matchAll(/style\s*=\s*\{\{/g)) {
    scanned += 1;
    const key = `${rel(f)}:${lineOf(s, m.index)}`;
    if (allowlist.has(key)) continue;
    hits.push({ file: rel(f), line: lineOf(s, m.index), snippet: lineText(s, m.index) });
    skipped += 1;
  }
}

// ── report (anti-patterns.mjs format) ─────────────────────────────────────
const stamp = new Date().toISOString().slice(0, 10);
const status = hits.length ? 'FAIL' : 'PASS';
const md = [`# wave31 — style-literals gate run (${stamp})`, '',
  `Scope: \`web/src/**/*.{ts,tsx}\` (${files.length} files) minus wave31 exclusions · detector: \`web/scripts/_style-literals.mjs\` · allowlist: \`.flagship/wave31/style-triage.json\` class-a entries`,
  `Triage authority: \`.flagship/wave31/style-triage.json\` — every style={{ site is classified a (computed geometry, kept) · b (token-replaceable, fixed) · c (defect, fixed).`, ''];
md.push(`## style-literals — ${hits.length} violation${hits.length === 1 ? '' : 's'} · ${status}`, '',
  '_inline style={{ site not recorded as a class-a exemption_', '');
if (hits.length) {
  md.push('| # | Location | Match |', '|---|---|---|');
  hits.slice(0, 20).forEach((h, i) =>
    md.push(`| ${i + 1} | \`web/src/${h.file}:${h.line}\` | \`${h.snippet.replace(/\|/g, '\\|')}\` — triage it in style-triage.json (class-a reason) or convert to a token/class |`));
  if (hits.length > 20) md.push('', `_…${hits.length - 20} further hits omitted — the count in the heading is the complete total._`);
  md.push('');
}
md.push('## Refinement notes', '',
  `- ${scanned} in-scope style={{ sites scanned; ${allowlist.size} class-a exemptions on record; ${skipped} sites lacked an exemption.`,
  '- Scope exclusions applied before the allowlist check: `components/layout/**`, DepartmentNav/pager/tab/breadcrumb component basenames, feed-bar (ControlBar/Pill) files under `components/home/**`. Those files are owned by another agent.',
  '- A site passes only when an exact `file:line` class-a entry exists. Fixed class-b/c sites pass vacuously — the inline style is gone, so nothing is scanned.', '');

mkdirSync(dirname(REPORT), { recursive: true });
writeFileSync(REPORT, md.join('\n'));

console.log(`${status} style-literals ${hits.length}`);
console.log(`\n${hits.length ? 0 : 1}/1 enforced detectors clean — ${hits.length} violations`);
console.log(`report: ${REPORT}`);
process.exit(hits.length ? 1 : 0);
