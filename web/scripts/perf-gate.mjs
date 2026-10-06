// perf-gate.mjs — the web's answer to the mobile bundle-size gate.
//
//   node scripts/perf-gate.mjs --record                 # write the baseline
//   node scripts/perf-gate.mjs                          # compare against it
//   node scripts/perf-gate.mjs --surfaces=home-1440     # one surface
//   node scripts/perf-gate.mjs --growth-limit=0.05      # drift rule, as a ratio
//
// Same server contract as the visual gates: build once, serve with
// `npx next start -p 3017`, override with BASE_URL. A dev server measures the
// dev server, not the product.
//
// What is measured, and why these numbers and not others:
//   jsBytes / cssBytes / jsRaw / cssRaw
//                         The price a visitor pays before anything works, taken
//                         from Resource Timing: the wire bytes and the
//                         uncompressed bytes of every chunk the page actually
//                         pulled, including route chunks it fetched after load.
//                         This is the direct web equivalent of the mobile bundle
//                         gate that already fails a >5% growth here.
//   ttfbMs / fcpMs / lcpMs / cls / inpMs / blockingMs
//                         Core Web Vitals in the lab, plus total blocking time.
//                         Lab numbers on a fixed machine are a drift instrument,
//                         not a field claim; the field claim belongs to the
//                         beacon in lib/vitals.ts and to CrUX.
//   nodes / scriptCount  — how much tree and how many files a UI change added.
//                         These are what a reviewer cannot guess by reading the
//                         diff, and they are the numbers a design change moves.
//   shiftSources         — not gated: each counted layout shift is reported with
//                         its magnitude, the time it happened, what the browser
//                         attributed it to, and what was on screen at that
//                         moment. A score that says "0.46" without a cause is a
//                         number; a score that says which block moved is a fix.
//
// Why these are read in the page and not from Chrome DevTools Protocol:
// `Performance.getMetrics` in this browser returns ScriptDuration,
// LayoutDuration and RecalcStyleDuration as 0 and no per-document node count,
// and `content-length` is absent for most chunk responses. Measuring through a
// source that returns nothing produces a green gate that means nothing. Long
// tasks, event timing and Resource Timing are the same quantities read where
// they are defined, so the gate measures or it reports null.
//
// The drift rule is copied from the rule that already works on mobile: fail if
// cost grows more than 5%. Absolute CWV thresholds are the Google "good"
// boundaries and exist so a slow surface cannot hide inside a favourable delta.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BASE_URL, launchBrowser, openSurface, settle } from './_chrome.mjs';
import { parseSurfaceArg } from './_visual-surfaces.mjs';

const HARNESS_VERSION = '2';
const BASELINE_FILE = path.resolve('../research/audit-views/perf-baseline.json');

// Google's published "good" boundaries for lab measurement.
const ABSOLUTE = {
  ttfbMs: 800,
  fcpMs: 1800,
  lcpMs: 2500,
  cls: 0.1,
  inpMs: 200,
  blockingMs: 200,
};

const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const record = argv.includes('--record');
const GROWTH_LIMIT = Number(flag('growth-limit', 0.05));
const COMPARED_KEYS = ['jsBytes', 'cssBytes', 'jsRawKb', 'cssRawKb', 'nodes', 'scriptCount', 'blockingMs'];

let surfaces;
try {
  surfaces = parseSurfaceArg(flag('surfaces', ''));
} catch (error) {
  console.error(String(error?.message ?? error));
  process.exit(2);
}

const baseline = existsSync(BASELINE_FILE) ? JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) : null;
if (!record && !baseline) {
  console.error(`no baseline at ${BASELINE_FILE} — run: node scripts/perf-gate.mjs --record`);
  process.exit(1);
}

const browser = await launchBrowser();
const rows = [];

for (const surface of surfaces) {
  let handle = null;
  try {
    handle = await openSurface(browser, surface, { perf: true });
    const status = handle.response?.status() ?? 'NAV-FAIL';
    if (status !== 200) {
      rows.push({ id: surface.id, verdict: 'FAIL', note: `http ${status}` });
      console.log(`FAIL  ${surface.id.padEnd(16)} http ${status}`);
      continue;
    }

    // A keyboard interaction through the primary nav, so the INP proxy includes
    // the cost of the app responding, not just of the browser painting. It also
    // flushes the LCP and event buffers, which is when those entries are
    // delivered.
    await handle.page.keyboard.press('Tab');
    await handle.page.keyboard.press('Enter');
    await handle.page.waitForTimeout(700);

    const measured = await measureSurface(handle.page);
    const assets = measured.assets;
    const perf = measured.perf ?? {};

    const row = {
      id: surface.id,
      route: surface.route,
      viewport: `${surface.width}x${surface.height}@1x`,
      ...assets,
      ttfbMs: measured.ttfb,
      fcpMs: perf.fcp ?? measured.fcp,
      lcpMs: perf.lcp ?? null,
      cls: perf.cls ?? null,
      inpMs: perf.interactions > 0 ? (perf.inpMs ?? 0) : null,
      interactions: perf.interactions ?? 0,
      blockingMs: perf.blockingMs ?? null,
      longTasks: perf.longTasks ?? null,
      longTaskMs: perf.longTaskMs ?? null,
      domMs: measured.domContentLoaded,
      nodes: measured.nodes,
      shiftSources: perf.shiftSources ?? [],
      consoleErrors: handle.errors.slice(0, 3),
    };

    rows.push(row);
    console.log(
      `MEAS  ${surface.id.padEnd(16)} js ${String(row.jsBytes).padStart(5)}KB  css ${String(row.cssBytes).padStart(4)}KB  LCP ${String(row.lcpMs ?? '-').padStart(5)}ms  INP ${String(row.inpMs ?? '-').padStart(4)}ms  TBT ${String(row.blockingMs ?? '-').padStart(3)}ms  CLS ${row.cls ?? '-'}  nodes ${row.nodes}`,
    );
  } catch (error) {
    rows.push({ id: surface.id, verdict: 'FAIL', note: String(error?.message ?? error).slice(0, 200) });
    console.log(`ERROR ${surface.id.padEnd(16)} ${String(error?.message ?? error).slice(0, 120)}`);
  } finally {
    await handle?.context?.close().catch(() => {});
  }
}
await browser.close();

const doc = {
  harnessVersion: HARNESS_VERSION,
  generatedAt: new Date().toISOString(),
  base: BASE_URL,
  note: 'Lab measurement on a pinned local browser. Use for drift between builds, not as a field CWV claim.',
  absolute: ABSOLUTE,
  growthLimit: GROWTH_LIMIT,
  comparedKeys: COMPARED_KEYS,
  surfaces: rows,
};

if (record) {
  // A baseline of zeros passes every future comparison, which is worse than no
  // baseline: it looks like a green gate. A recording is only accepted when the
  // numbers it stores were actually measured.
  const hollow = rows.filter(
    (row) =>
      row.verdict === 'FAIL' ||
      !Number.isFinite(row.jsBytes) ||
      row.jsBytes === 0 ||
      !Number.isFinite(row.nodes) ||
      row.nodes === 0 ||
      !Number.isFinite(row.blockingMs),
  );
  if (hollow.length > 0) {
    console.log(`\nNOT RECORDED — ${hollow.length}/${rows.length} surfaces produced no usable measurement:`);
    for (const row of hollow) {
      console.log(`  ${row.id.padEnd(16)} jsBytes=${row.jsBytes} nodes=${row.nodes} blockingMs=${row.blockingMs}`);
    }
    console.log('nothing was written; fix the measurement before recording a baseline.');
    process.exit(1);
  }
  mkdirSync(path.dirname(BASELINE_FILE), { recursive: true });
  writeFileSync(BASELINE_FILE, `${JSON.stringify(doc, null, 2)}\n`);
  console.log(`\nbaseline recorded → ${path.relative(process.cwd(), BASELINE_FILE)}`);
  process.exit(0);
}

// Compare, surface by surface.
let breaches = 0;
let growths = 0;
for (const row of rows) {
  const before = baseline.surfaces.find((s) => s.id === row.id);
  if (!before) {
    console.log(`NEW   ${row.id.padEnd(16)} not in baseline — record a new baseline when a surface is added intentionally`);
    continue;
  }
  const deltas = [];
  for (const key of COMPARED_KEYS) {
    const a = Number(before[key]);
    const b = Number(row[key]);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0) continue;
    const delta = (b - a) / a;
    if (delta > GROWTH_LIMIT) {
      deltas.push(`${key} ${a} -> ${b} (+${(delta * 100).toFixed(1)}%)`);
      growths += 1;
    }
  }
  const absolutes = [];
  for (const [key, limit] of Object.entries(ABSOLUTE)) {
    const value = row[key];
    if (value === null || value === undefined) continue;
    if (value > limit) {
      absolutes.push(`${key} ${value} > ${limit}`);
      breaches += 1;
    }
  }
  const verdict = deltas.length || absolutes.length ? 'FAIL' : 'PASS';
  row.verdict = verdict;
  row.growth = deltas;
  row.absolute = absolutes;
  const line = verdict === 'PASS' ? 'PASS' : 'FAIL';
  console.log(`${line}  ${row.id.padEnd(16)} ${[...absolutes, ...deltas].join(' | ') || 'within budget'}`);
}

const outDir = path.resolve('../research/audit-views/perf-current');
mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, 'perf-report.json'), `${JSON.stringify(doc, null, 2)}\n`);

console.log(`\n${rows.length} surfaces measured · ${growths} growth breaches (>${(GROWTH_LIMIT * 100).toFixed(0)}%) · ${breaches} absolute breaches`);
console.log('report: research/audit-views/perf-current/perf-report.json');
process.exit(growths || breaches ? 1 : 0);

function round2(value) {
  return Math.round(Number(value) * 100) / 100;
}

/**
 * Everything the gate knows about one surface, read inside the page. Asset cost
 * comes from Resource Timing — a chunk revalidated by the cache is counted once,
 * and only assets the page really fetched are counted, including route chunks
 * that arrive after first paint. Sizes are reported twice on purpose: the bytes
 * on the wire, which is what a visitor waits for, and the bytes after
 * decompression, which is what the browser has to parse.
 */
async function measureSurface(page) {
  return page.evaluate(() => {
    const kb = (bytes) => Math.round(bytes / 1024);
    const nav = performance.getEntriesByType('navigation')[0] ?? null;
    const paint = performance.getEntriesByType('paint').find((e) => e.name === 'first-contentful-paint');

    const fetched = new Map();
    for (const entry of performance.getEntriesByType('resource')) {
      const url = entry.name;
      if (!url.includes('/_next/static/')) continue;
      const wire = entry.transferSize || entry.encodedBodySize || 0;
      const raw = entry.decodedBodySize || 0;
      const previous = fetched.get(url);
      if (previous) {
        previous.wire = Math.max(previous.wire, wire);
        previous.raw = Math.max(previous.raw, raw);
        continue;
      }
      const kind = url.endsWith('.css') ? 'css' : url.endsWith('.js') ? 'js' : 'other';
      fetched.set(url, { kind, wire, raw });
    }

    const sums = { jsWire: 0, jsRaw: 0, cssWire: 0, cssRaw: 0, otherWire: 0, jsCount: 0, cssCount: 0 };
    for (const item of fetched.values()) {
      if (item.kind === 'js') {
        sums.jsWire += item.wire;
        sums.jsRaw += item.raw;
        sums.jsCount += 1;
      } else if (item.kind === 'css') {
        sums.cssWire += item.wire;
        sums.cssRaw += item.raw;
        sums.cssCount += 1;
      } else {
        sums.otherWire += item.wire;
      }
    }

    return {
      ttfb: nav ? Math.round(nav.responseStart - nav.requestStart) : null,
      domContentLoaded: nav ? Math.round(nav.domContentLoadedEventEnd - nav.startTime) : null,
      fcp: paint ? Math.round(paint.startTime) : null,
      nodes: document.getElementsByTagName('*').length,
      assets: {
        jsBytes: kb(sums.jsWire),
        jsRawKb: kb(sums.jsRaw),
        cssBytes: kb(sums.cssWire),
        cssRawKb: kb(sums.cssRaw),
        scriptCount: sums.jsCount,
        cssCount: sums.cssCount,
        otherStaticBytes: sums.otherWire,
        measuredAssetCount: fetched.size,
      },
      perf: window.__perf ?? null,
    };
  });
}
