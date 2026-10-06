// _chrome-budget.mjs — pinned-chrome budget gate, anti-pattern-register style.
//
// Measures how much of the viewport pinned chrome occupies on each declared
// surface and fails when it exceeds the ceiling. The declaration of record is
// CHROME_BUDGET in src/lib/chrome/budget.ts — every piece of chrome lists the
// source file that renders it, the height evidence (a utility the detector
// resolves, or a measured px guarded by utility fragments), the pin class, and
// whether it collapses on scroll (CollapsibleChrome) or merely rides in flow
// (the department rail row). Geometry edits that don't revisit the declaration
// surface as `chrome-declaration-drift`; surfaces over budget surface as
// `chrome-over-budget`.
//
// Occupied-chrome accounting, per breakpoint:
//   rest     = first-viewport chrome — pinned bars (collapsible ones sit
//              expanded at scrollY=0) + in-flow chrome + bottom-dock union;
//   scrolled = persistent pinned chrome — collapsible and in-flow excluded.
//
// Run:   node scripts/_chrome-budget.mjs [--report <path>]
// Exit:  0 clean · 1 violations (report-only checks never fail the run)
import { readdirSync, readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(WEB, 'src');
const BUDGET_FILE = join(SRC, 'lib', 'chrome', 'budget.ts');
const GLOBALS = join(SRC, 'app', 'globals.css');
const argI = process.argv.indexOf('--report');
const REPORT =
  (argI >= 0 ? process.argv[argI + 1] : null) ||
  join(WEB, '..', '.flagship', 'wave31', 'chrome-budget.md');

// ── harness ────────────────────────────────────────────────────────────────
const files = [];
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(tsx?|jsx?)$/.test(e.name)) files.push(p);
  }
})(SRC);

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

const checks = new Map(); // id -> { title, reportOnly, hits: [] }
const check = (id, title, reportOnly = false) => checks.set(id, { title, reportOnly, hits: [] });
const hit = (id, f, s, idx, snippet, note = '') =>
  checks.get(id).hits.push({ file: rel(f), line: lineOf(s, idx), snippet: snippet || lineText(s, idx), note });

const srcCache = new Map();
const readSrc = (file) => {
  const abs = join(SRC, file);
  if (!srcCache.has(abs)) srcCache.set(abs, existsSync(abs) ? readFileSync(abs, 'utf8') : null);
  return srcCache.get(abs);
};

// ── load the budget declaration ────────────────────────────────────────────
// budget.ts is authored as a pure literal so the gate can read it without a
// TS toolchain: locate `export const CHROME_BUDGET`, brace-match the object,
// and evaluate it. Comments inside the literal are legal JS and survive.
check('chrome-declaration-load', 'CHROME_BUDGET in src/lib/chrome/budget.ts parses as a pure literal');
let budget = null;
let budgetSrc = '';
const measurements = []; // {surface, bp, rest, scrolled} — report table
if (!existsSync(BUDGET_FILE)) {
  budgetSrc = '';
  checks.get('chrome-declaration-load').hits.push({ file: 'lib/chrome/budget.ts', line: 1, snippet: 'file missing', note: 'declaration of record was deleted or moved' });
} else {
  budgetSrc = readFileSync(BUDGET_FILE, 'utf8');
  // The declaration may carry a type annotation (`: {…} = {…}`) — the
  // value literal is the first `{` AFTER the assignment `=`.
  const decl = /export\s+const\s+CHROME_BUDGET[^=]*=/.exec(budgetSrc);
  const open = decl ? budgetSrc.indexOf('{', decl.index + decl[0].length) : -1;
  if (open < 0) {
    hit('chrome-declaration-load', BUDGET_FILE, budgetSrc, Math.max(anchor, 0), 'CHROME_BUDGET', 'declaration not found');
  } else {
    let depth = 0;
    let end = -1;
    for (let i = open; i < budgetSrc.length; i += 1) {
      if (budgetSrc[i] === '{') depth += 1;
      else if (budgetSrc[i] === '}') {
        depth -= 1;
        if (depth === 0) { end = i; break; }
      }
    }
    try {
      budget = new Function(`return (${budgetSrc.slice(open, end + 1)})`)();
    } catch (err) {
      hit('chrome-declaration-load', BUDGET_FILE, budgetSrc, open, 'CHROME_BUDGET {…}', `literal did not evaluate: ${String(err?.message ?? err).slice(0, 120)}`);
    }
  }
}
if (!budget) {
  // No declaration means nothing else can be measured — report and bail.
  finish();
}

const BPS = ['base', 'md', 'lg'];
const pieceAnchor = (pieceId) => {
  const idx = budgetSrc.indexOf(`id: '${pieceId}'`);
  return idx >= 0 ? idx : 0;
};

// ── utility resolution ─────────────────────────────────────────────────────
// A string breakpoint value is a utility that must exist verbatim in the
// piece's file AND resolve to px here; a number is a measured height the
// `evidence` fragments guard instead.
function resolvePx(value) {
  if (typeof value === 'number') return value;
  const bare = String(value).split(':').pop();
  if (bare === 'hidden' || bare === 'h-0') return 0;
  let m = /^(?:min-h|h|top|bottom)-(\d+(?:\.\d+)?)$/.exec(bare);
  if (m) return Number(m[1]) * 4;
  m = /^(?:min-h|h|top|bottom)-\[(\d+(?:\.\d+)?)px\]$/.exec(bare);
  if (m) return Number(m[1]);
  m = /^bottom-\[calc\((\d+(?:\.\d+)?)px/.exec(bare);
  if (m) return Number(m[1]);
  // safe-area-only offsets (env() resolves to 0 where the inset is
  // absent; the inset itself is edge clearance, not occupied chrome)
  if (/^bottom-\[env\(/.test(bare)) return 0;
  return null;
}

// ── 1 · chrome-declaration-drift ───────────────────────────────────────────
// Every piece: file exists, pin/evidence fragments found verbatim, resolvable
// utilities resolve, collapsible pieces ride CollapsibleChrome.
check('chrome-declaration-drift', 'declared chrome no longer matches the component source');
const allPieces = new Map(); // id -> piece
const drift = (piece, msg, evidenceIdx = null) =>
  hit('chrome-declaration-drift', BUDGET_FILE, budgetSrc, evidenceIdx ?? pieceAnchor(piece.id), `id '${piece.id}'`, msg);

function validatePiece(piece) {
  const src = readSrc(piece.file);
  if (src == null) {
    drift(piece, `declared file src/${piece.file} does not exist`);
    return null;
  }
  const resolved = {};
  for (const bp of BPS) {
    const v = piece.px?.[bp];
    if (v == null) { drift(piece, `px.${bp} missing`); return null; }
    if (typeof v === 'string' && !src.includes(v)) {
      drift(piece, `height utility '${v}' not found in src/${piece.file} — geometry drifted; update the declaration deliberately`);
      return null;
    }
    const px = resolvePx(v);
    if (px == null) {
      drift(piece, `cannot resolve '${v}' to px — extend the resolver or declare a measured number`);
      return null;
    }
    resolved[bp] = px;
  }
  if (piece.offset) {
    resolved.offset = {};
    for (const bp of BPS) {
      const v = piece.offset[bp] ?? 0;
      if (typeof v === 'string' && !src.includes(v)) {
        drift(piece, `offset utility '${v}' not found in src/${piece.file}`);
        return null;
      }
      const px = resolvePx(v);
      if (px == null) {
        drift(piece, `cannot resolve offset '${v}' to px`);
        return null;
      }
      resolved.offset[bp] = px;
    }
  }
  if (piece.pin && !src.includes(piece.pin)) {
    drift(piece, `pin fragment '${piece.pin}' not found in src/${piece.file} — is the element still ${piece.edge}-pinned?`);
    return null;
  }
  if (piece.collapses && !/CollapsibleChrome/.test(src)) {
    drift(piece, `marked collapses:true but src/${piece.file} never renders CollapsibleChrome`);
    return null;
  }
  for (const ev of piece.evidence ?? []) {
    if (!src.includes(ev)) {
      drift(piece, `evidence '${ev}' not found in src/${piece.file} — geometry changed; re-measure and update`);
      return null;
    }
  }
  return resolved;
}

// ── 2 · chrome-over-budget ─────────────────────────────────────────────────
check('chrome-over-budget', 'occupied pinned chrome exceeds the declared surface budget');
if (budget) {
  // Validate shared pieces once; surface pieces per surface.
  const sharedResolved = new Map();
  for (const piece of budget.shared ?? []) {
    const r = validatePiece(piece);
    allPieces.set(piece.id, piece);
    sharedResolved.set(piece.id, r);
  }
  for (const [name, surface] of Object.entries(budget.surfaces ?? {})) {
    const dropped = new Set(surface.dropsShared ?? []);
    const pieces = [
      ...(budget.shared ?? []).filter((p) => !dropped.has(p.id)),
      ...(surface.pieces ?? []),
    ];
    const resolvedByPiece = new Map();
    for (const piece of pieces) {
      allPieces.set(piece.id, piece);
      resolvedByPiece.set(
        piece.id,
        sharedResolved.has(piece.id) ? sharedResolved.get(piece.id) : validatePiece(piece),
      );
    }
    // Occupied px per breakpoint. Bottom pieces union as intervals so a dock
    // stacked over the tab bar counts once; a gap (offset with nothing below)
    // is not occupied chrome.
    for (const bp of BPS) {
      let topRest = 0;
      let topScrolled = 0;
      const bottomRest = [];
      const bottomScrolled = [];
      for (const piece of pieces) {
        const r = resolvedByPiece.get(piece.id);
        if (!r) continue;
        const px = r[bp];
        if (piece.edge === 'top') {
          topRest += px;
          if (!piece.collapses && !piece.inFlow) topScrolled += px;
        } else if (px > 0) {
          const off = r.offset?.[bp] ?? 0;
          bottomRest.push([off, off + px]);
          if (!piece.collapses && !piece.inFlow) bottomScrolled.push([off, off + px]);
        }
      }
      const union = (intervals) => {
        const sorted = intervals.slice().sort((a, b) => a[0] - b[0]);
        let total = 0;
        let cur = null;
        for (const [lo, hi] of sorted) {
          if (!cur) { cur = [lo, hi]; continue; }
          if (lo > cur[1]) { total += cur[1] - cur[0]; cur = [lo, hi]; }
          else cur[1] = Math.max(cur[1], hi);
        }
        if (cur) total += cur[1] - cur[0];
        return total;
      };
      const rest = topRest + union(bottomRest);
      const scrolled = topScrolled + union(bottomScrolled);
      measurements.push({ surface: name, bp, rest, scrolled });
      const cap = surface.budget?.[bp];
      if (!cap) {
        hit('chrome-declaration-drift', BUDGET_FILE, budgetSrc, budgetSrc.indexOf(`'${name}'`) >>> 0, `surface '${name}'`, `budget.${bp} missing`);
        continue;
      }
      if (rest > cap.rest || scrolled > cap.scrolled) {
        hit(
          'chrome-over-budget', BUDGET_FILE, budgetSrc,
          budgetSrc.indexOf(`'${name}'`) >>> 0,
          `${name} @ ${bp}`,
          `occupied rest ${rest}px / scrolled ${scrolled}px exceeds budget rest ${cap.rest} / scrolled ${cap.scrolled}`,
        );
      }
    }
  }
}

// ── 3 · sticky-chrome-not-collapsible ──────────────────────────────────────
// A pinned full-width bar (sticky top-* + hairline border-b/border-t + the
// z-elevated chrome tier) that doesn't ride CollapsibleChrome never yields
// the viewport. Content-tier pins (z-sticky section headers, side rails,
// floating pills) are out of grammar — the class-string signature below only
// matches the chrome tier.
check('sticky-chrome-not-collapsible', 'pinned chrome-tier bar outside CollapsibleChrome');
{
  const STRING = /(['"`])([\s\S]*?)\1/g;
  for (const f of files) {
    if (!f.endsWith('.tsx') && !f.endsWith('.ts')) continue;
    const s = readFileSync(f, 'utf8');
    if (/CollapsibleChrome/.test(s)) continue;
    const stripped = stripComments(s);
    for (const m of stripped.matchAll(STRING)) {
      const cls = m[2];
      if (
        /\bsticky\b/.test(cls) &&
        /\btop-\d/.test(cls) &&
        /\bz-elevated\b/.test(cls) &&
        /\bborder-[bt]\b/.test(cls)
      ) {
        hit('sticky-chrome-not-collapsible', f, stripped, m.index, cls.replace(/\s+/g, ' ').trim().slice(0, 120),
          'secondary pinned bar must ride CollapsibleChrome (retreat on scroll-down, return on scroll-up)');
      }
    }
  }
}

// ── 4 · scroll-padding-under-chrome ────────────────────────────────────────
// globals.css html scroll-padding must clear the persistent chrome — WCAG
// 2.4.11: a focused target must not land under the pinned masthead/dock.
check('scroll-padding-under-chrome', 'html scroll-padding smaller than persistent pinned chrome');
check('scroll-padding-bottom-dock-gap', 'scroll-padding-bottom vs surface docks (global CSS cannot split per-route)', true);
{
  const css = existsSync(GLOBALS) ? readFileSync(GLOBALS, 'utf8') : '';
  const padAt = (prop, minWidth) => {
    // Pick the html{} block that carries the property: top-level for base,
    // the `html {}` nested inside the breakpoint's @media otherwise.
    const re =
      minWidth == null
        ? /(?:^|\})\s*html\s*\{([^}]*)\}/g
        : new RegExp(`@media\\s*\\(min-width:\\s*${minWidth}px\\)\\s*\\{[^{]*html\\s*\\{([^}]*)\\}`, 'g');
    for (const block of css.matchAll(re)) {
      const m = new RegExp(`${prop}\\s*:\\s*([^;]+)`).exec(block[1]);
      if (!m) continue;
      const px = /(\d+(?:\.\d+)?)px/.exec(m[1]);
      return { px: px ? Number(px[1]) : null, idx: css.indexOf(m[0], block.index) };
    }
    return { px: null, idx: -1 };
  };
  const BP_MIN = { base: null, md: budget?.breakpoints?.md ?? 768, lg: budget?.breakpoints?.lg ?? 1024 };
  const padTop = {};
  const padBottom = {};
  for (const bp of BPS) {
    padTop[bp] = padAt('scroll-padding-top', BP_MIN[bp]);
    padBottom[bp] = padAt('scroll-padding-bottom', BP_MIN[bp]);
    if (padTop[bp].px == null) {
      hit('scroll-padding-under-chrome', GLOBALS, css, Math.max(padTop[bp].idx, 0), `scroll-padding-top @ ${bp}`, 'declaration not found in globals.css — structure changed; update the parser');
    }
  }
  // Persistent chrome per surface, split by edge (kept separate from the
  // budget pass so this check stays readable): scrolled top = Σ top px
  // where !collapses && !inFlow.
  // stays readable): scrolled top = Σ top px where !collapses && !inFlow.
  const scrolledTopBySurface = {};
  const scrolledBottomBySurface = {};
  for (const [name, surface] of Object.entries(budget?.surfaces ?? {})) {
    const dropped = new Set(surface.dropsShared ?? []);
    const pieces = [
      ...(budget.shared ?? []).filter((p) => !dropped.has(p.id)),
      ...(surface.pieces ?? []),
    ];
    scrolledTopBySurface[name] = {};
    scrolledBottomBySurface[name] = {};
    for (const bp of BPS) {
      let top = 0;
      const bottom = [];
      for (const piece of pieces) {
        if (piece.collapses || piece.inFlow) continue;
        const src = readSrc(piece.file);
        if (!src) continue;
        if (typeof piece.px[bp] === 'string' && !src.includes(piece.px[bp])) continue; // drift already reported
        const px = resolvePx(piece.px[bp]);
        if (px == null) continue;
        if (piece.edge === 'top') top += px;
        else if (px > 0) {
          const offV = piece.offset?.[bp] ?? 0;
          const off = typeof offV === 'string' && !src.includes(offV) ? 0 : resolvePx(offV) ?? 0;
          bottom.push([off, off + px]);
          // A dock that calls useDockScrollPad(N) raises the global
          // pad by N while mounted — subtract its declared raise.
          const raise = src.match(/useDockScrollPad\((\d+)/);
          if (raise) scrolledBottomBySurface[name].raise = Math.max(scrolledBottomBySurface[name].raise ?? 0, Number(raise[1]));
        }
      }
      scrolledTopBySurface[name][bp] = top;
      scrolledBottomBySurface[name][bp] = bottom;
    }
  }
  const unionLen = (intervals) => {
    const sorted = intervals.slice().sort((a, b) => a[0] - b[0]);
    let total = 0;
    let cur = null;
    for (const [lo, hi] of sorted) {
      if (!cur) { cur = [lo, hi]; continue; }
      if (lo > cur[1]) { total += cur[1] - cur[0]; cur = [lo, hi]; }
      else cur[1] = Math.max(cur[1], hi);
    }
    if (cur) total += cur[1] - cur[0];
    return total;
  };
  for (const bp of BPS) {
    const needTop = Math.max(0, ...Object.values(scrolledTopBySurface).map((s) => s[bp]));
    if (padTop[bp].px != null && padTop[bp].px < needTop) {
      hit('scroll-padding-under-chrome', GLOBALS, css, padTop[bp].idx, `scroll-padding-top: ${padTop[bp].px}px @ ${bp}`,
        `persistent pinned top chrome reaches ${needTop}px — a focused target can land under the masthead (WCAG 2.4.11)`);
    }
    const needBottom = Math.max(0, ...Object.values(scrolledBottomBySurface).map((s) => Math.max(0, unionLen(s[bp]) - (s.raise ?? 0))));
    if (padBottom[bp].px != null && padBottom[bp].px < needBottom) {
      hit('scroll-padding-bottom-dock-gap', GLOBALS, css, padBottom[bp].idx, `scroll-padding-bottom: ${padBottom[bp].px}px @ ${bp}`,
        `a surface's bottom dock occupies ${needBottom}px — global padding cannot split per-route; dock surfaces should raise it locally`);
    }
  }
}

// ── report ────────────────────────────────────────────────────────────────
function finish() {
  const stamp = new Date().toISOString().slice(0, 10);
  let failed = 0;
  let total = 0;
  const md = [
    `# Chrome budget — pinned-chrome run (${stamp})`, '',
    `Scope: \`web/src/**/*.{ts,tsx}\` (${files.length} files) · detector: \`web/scripts/_chrome-budget.mjs\` · budgets: \`web/src/lib/chrome/budget.ts\``, '',
  ];
  if (measurements.length) {
    md.push('## Occupied chrome per surface (px)', '',
      '| Surface | Breakpoint | At rest | Scrolled |', '|---|---|---|---|');
    for (const m of measurements) {
      const cap = budget?.surfaces?.[m.surface]?.budget?.[m.bp];
      md.push(`| ${m.surface} | ${m.bp} | ${m.rest} / ${cap?.rest ?? '?'} | ${m.scrolled} / ${cap?.scrolled ?? '?'} |`);
    }
    md.push('', '_occupied / budget — rest counts collapsible + in-flow chrome (first viewport); scrolled counts only what stays pinned._', '');
  }
  for (const [id, v] of checks) {
    const status = v.reportOnly ? 'WARN (report-only)' : v.hits.length ? 'FAIL' : 'PASS';
    total += v.reportOnly ? 0 : v.hits.length;
    if (!v.reportOnly && v.hits.length) failed += 1;
    md.push(`## ${id} — ${v.hits.length} violation${v.hits.length === 1 ? '' : 's'} · ${status}`, '',
      `_${v.title}_`, '');
    if (v.hits.length) {
      md.push('| # | Location | Match |', '|---|---|---|');
      v.hits.slice(0, 20).forEach((h, i) =>
        md.push(`| ${i + 1} | \`web/src/${h.file}:${h.line}\` | \`${h.snippet.replace(/\|/g, '\\|')}\`${h.note ? ` — ${h.note}` : ''} |`));
      if (v.hits.length > 20) md.push('', `_…${v.hits.length - 20} further hits omitted — the count in the heading is the complete total._`);
      md.push('');
    }
  }
  md.push('## Refinement notes', '',
    '- `rest` is the first-viewport claim: collapsible bars (feed bar, profile rail, results toolbar, closet toolbar) sit expanded at scrollY=0, and the in-flow department rail still occupies its row. `scrolled` is the persistent claim once committed scroll-down has run — the collapsible set retreats behind the masthead (CollapsibleChrome translate, no reflow) and the rail has scrolled away.',
    '- Measured numbers (non-utility `px` values) are composed from the declared utilities — padding rungs + token line-heights + the hairline — and are guarded by `evidence` fragments so a geometry edit fails the gate until this file is updated deliberately.',
    '- Bottom pieces union by interval: a dock offset 68px above the viewport edge (over the tab bar) occupies 68+height, while the same offset with the tab bar absent (enclosed checkout) counts only the dock height — the gap is unused, not occupied.',
    '- `scroll-padding-bottom-dock-gap` is report-only: the padding is global CSS and cannot split per-route; docks taller than the pad are a known surface-level trade-off.', '');

  mkdirSync(dirname(REPORT), { recursive: true });
  writeFileSync(REPORT, md.join('\n'));

  for (const [id, v] of checks) {
    const tag = v.reportOnly ? 'WARN' : v.hits.length ? 'FAIL' : 'PASS';
    console.log(`${tag} ${id} ${v.hits.length}${v.reportOnly ? ' (report-only)' : ''}`);
  }
  const clean = [...checks.values()].filter((v) => !v.reportOnly && !v.hits.length).length;
  const enforced = [...checks.values()].filter((v) => !v.reportOnly).length;
  console.log(`\n${clean}/${enforced} enforced detectors clean — ${total} violations`);
  console.log(`report: ${REPORT}`);
  process.exit(failed ? 1 : 0);
}

finish();
