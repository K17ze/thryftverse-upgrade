#!/usr/bin/env node
/**
 * icon-artwork-gate.mjs — GAP-ICO-01's cross-tree half.
 *
 * The frontend icon contract (glyphGeometryContract + check-icon-grammar)
 * is scoped to frontend/src. Web and ops-console draw SVGs too, and until
 * now nothing stopped a hand-drawn icon set growing next to the declared
 * families (react-icons/io5 via components/ui/Icon.tsx on web,
 * ops-console/src/components/Icon.tsx in the console).
 *
 * The rule this gate enforces: every file that writes an <svg> element in
 * web/src or ops-console/src must be registered below with the reason its
 * artwork is not an icon. Icons are not artwork — an icon reaches the
 * screen through the Icon primitive (one family, one optical band); an
 * <svg> in source is a chart, a functional mark, or a registered
 * illustration, and each of those says so here.
 *
 * The register only shrinks for NEW entries: a file that stops drawing
 * svg must leave the register, and a new svg file fails the gate until a
 * reviewer names what it is. Same ratchet shape as frontend's
 * KNOWN_DRIFT / AD_HOC registers.
 *
 * usage: node scripts/icon-artwork-gate.mjs [--json]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(HERE, '..', '..');
const JSON_OUT = process.argv.includes('--json');

/**
 * Declared svg artwork. key = path relative to repo root, posix separators.
 * value = why this file's svg is artwork/functional, not an icon.
 */
const SVG_ARTWORK_REGISTER = {
  // ── web/src — data visualisation (coordinate space is data, not a grid) ──
  'web/src/components/charts/CandleChart.tsx': 'candlestick data-viz — viewBox tracks price range',
  'web/src/components/charts/ColumnChart.tsx': 'column data-viz — viewBox tracks value range',
  'web/src/components/charts/DepthChart.tsx': 'order-book depth data-viz',
  'web/src/components/charts/LineChart.tsx': 'line data-viz — viewBox tracks value range',
  'web/src/components/charts/PriceChart.tsx': 'price history data-viz',
  'web/src/components/coown/Sparkline.tsx': 'co-own sparkline data-viz',
  // ── web/src — functional marks ──
  'web/src/components/media/UploadProgressRing.tsx': 'upload progress ring — functional indicator',
  'web/src/components/ui/QrCode.tsx': 'QR code rendering — functional mark, not an icon',
  'web/src/components/poster/composition/PosterCompositionCanvas.tsx': 'poster gradient/artwork layer composited into exports',
  // ── web/src — registered illustrations ──
  'web/src/components/ui/AnimatedCheck.tsx': 'success celebration illustration (draw-in + ring burst) — GAP-ICO-06 artwork, not a glyph',
  'web/src/components/create/CanonicalDrawingControls.tsx': 'drawing canvas preview artwork (300x160 coordinate space)',
  // ── web/src — the icon layer itself ──
  'web/src/components/ui/HouseGlyphs.tsx': 'house glyph registry — svg path data IS the icon vocabulary',
  // ops-console: none — wave 69 moved every glyph to react-icons/io5 via
  // src/components/Icon.tsx; any new <svg> there fails this gate.
};

const ROOTS = ['web/src', 'ops-console/src'];
const EXCLUDE = new Set(['node_modules', 'dist', 'build', '.next']);

function* walk(dir) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (EXCLUDE.has(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (/\.tsx?$/.test(e.name)) yield p;
  }
}

const svgFiles = [];
for (const root of ROOTS) {
  const abs = join(REPO, root);
  try { statSync(abs); } catch { continue; }
  for (const file of walk(abs)) {
    const src = readFileSync(file, 'utf8');
    // Strip comments so prose mentioning <svg> (e.g. Icon.tsx's a11y note)
    // does not count as drawing one.
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
    if (/<svg[\s>]/.test(code)) {
      svgFiles.push(relative(REPO, file).replace(/\\/g, '/'));
    }
  }
}

const measured = new Set(svgFiles);
const registered = new Set(Object.keys(SVG_ARTWORK_REGISTER));

const unregistered = [...measured].filter((f) => !registered.has(f)).sort();
const stale = [...registered].filter((f) => !measured.has(f)).sort();

const report = {
  roots: ROOTS,
  svg_files: svgFiles.sort(),
  unregistered,
  stale_register_entries: stale,
  registered_count: registered.size,
};

if (JSON_OUT) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`icon-artwork-gate: ${svgFiles.length} svg-bearing files across ${ROOTS.join(' + ')}`);
  for (const f of svgFiles.sort()) {
    const why = SVG_ARTWORK_REGISTER[f];
    console.log(`  ${registered.has(f) ? 'registered' : 'UNREGISTERED'}  ${f}${why ? ` — ${why}` : ''}`);
  }
}

const failures = [];
if (unregistered.length) {
  failures.push(
    `${unregistered.length} file(s) draw <svg> without a register entry — ` +
    `route icons through the Icon primitive (web: components/ui/Icon.tsx, ops-console: src/components/Icon.tsx); ` +
    `register genuine artwork with its reason:\n    ${unregistered.join('\n    ')}`,
  );
}
if (stale.length) {
  failures.push(
    `${stale.length} register entr(ies) no longer draw <svg> — remove them so the register only shrinks:\n    ${stale.join('\n    ')}`,
  );
}

if (failures.length) {
  console.error('\n' + failures.join('\n\n'));
  process.exit(1);
}
console.log('icon-artwork-gate: PASS — every svg file is registered artwork');
