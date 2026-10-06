// visual-gate.mjs — compares the live rendering of each surface to its baseline.
//
//   node scripts/visual-gate.mjs                      # all surfaces, dark theme
//   node scripts/visual-gate.mjs --theme=light
//   node scripts/visual-gate.mjs --surfaces=browse-1440,item-390
//   node scripts/visual-gate.mjs --fail-on-drift      # stricter: any drift is a failure
//
// Needs a running production server in fixture mode (same command as
// visual-capture.mjs: npx next start -p 3017). Override with BASE_URL.
//
// Verdicts, and why each exists:
//   PASS        identical bytes, or below --pass-ratio (0.05%) — sub-threshold
//               noise that no reviewer should be asked to sign off on
//   DRIFT       changed between --pass-ratio and --drift-ratio (2%) — reported,
//               not blocking, because UI work legitimately moves pixels and a
//               gate that blocks every intentional change gets disabled
//   FAIL        above --drift-ratio, or the image size changed — a surface
//               reorganised itself; a human must look
//   NO-BASELINE no baseline committed for that surface yet — counted, never
//               hidden
//
// Exit codes: 0 clean or drift-only, 1 on FAIL or unfixable setup, 2 on bad
// arguments. A harness that only ever returns 0 and 1 teaches people to distrust
// it; the difference between "the run was broken" and "the UI changed" matters.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { decodePng, encodePng } from './_png.mjs';
import { BASE_URL, launchBrowser, openSurface, shoot } from './_chrome.mjs';
import { baselinePath, parseSurfaceArg } from './_visual-surfaces.mjs';

const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const num = (name, fallback) => Number(flag(name, fallback));

const theme = flag('theme', 'dark');
const baselineDir = path.resolve(flag('baseline', '../research/audit-views/visual-baseline'));
const outDir = path.resolve(flag('out', '../research/audit-views/visual-current'));
const PASS_RATIO = num('pass-ratio', 0.0005);
const DRIFT_RATIO = num('drift-ratio', 0.02);
// Per-sample tolerance: font rasterisation differs slightly across kernels and
// GPU paths. 8/255 absorbs that without hiding a real colour change.
const TOLERANCE = num('tolerance', 8);
const FAIL_ON_DRIFT = argv.includes('--fail-on-drift');

if (!['dark', 'light'].includes(theme)) {
  console.error(`theme must be one of dark, light (got "${theme}")`);
  process.exit(2);
}
if (!(PASS_RATIO >= 0 && PASS_RATIO <= DRIFT_RATIO && DRIFT_RATIO <= 1)) {
  console.error(`thresholds must satisfy 0 <= pass-ratio <= drift-ratio <= 1`);
  process.exit(2);
}

let surfaces;
try {
  surfaces = parseSurfaceArg(flag('surfaces', ''));
} catch (error) {
  console.error(String(error?.message ?? error));
  process.exit(2);
}

mkdirSync(outDir, { recursive: true });
const browser = await launchBrowser();
const results = [];

for (const surface of surfaces) {
  const name = baselinePath(surface.id, theme);
  const baselineFile = path.join(baselineDir, name);
  const currentFile = path.join(outDir, name);
  const record = { id: surface.id, route: surface.route, viewport: `${surface.width}x${surface.height}@1x`, theme };

  if (!existsSync(baselineFile)) {
    record.verdict = 'NO-BASELINE';
    record.note = `no baseline at ${path.relative(process.cwd(), baselineFile)} — run visual-capture.mjs`;
    results.push(record);
    console.log(`SKIP  ${surface.id.padEnd(16)} no baseline`);
    continue;
  }

  let handle = null;
  try {
    handle = await openSurface(browser, surface, { theme });
    const status = handle.response?.status() ?? 'NAV-FAIL';
    if (status !== 200) {
      record.verdict = 'FAIL';
      record.note = `http ${status}`;
      results.push(record);
      console.log(`FAIL  ${surface.id.padEnd(16)} http ${status}`);
      continue;
    }
    await shoot(handle.page, currentFile);
    record.consoleErrors = handle.errors.slice(0, 3);

    const baselineBytes = readFileSync(baselineFile);
    const currentBytes = readFileSync(currentFile);
    record.baselineSha = shortHash(baselineBytes);
    record.currentSha = shortHash(currentBytes);

    if (record.baselineSha === record.currentSha) {
      record.verdict = 'PASS';
      record.pixels = 0;
      record.diffRatio = 0;
      results.push(record);
      console.log(`PASS  ${surface.id.padEnd(16)} identical`);
      continue;
    }

    const baseline = decodePng(baselineBytes);
    const current = decodePng(currentBytes);
    if (baseline.width !== current.width || baseline.height !== current.height) {
      record.verdict = 'FAIL';
      record.note = `viewport render changed size: baseline ${baseline.width}x${baseline.height} → current ${current.width}x${current.height}`;
      results.push(record);
      console.log(`FAIL  ${surface.id.padEnd(16)} size ${baseline.width}x${baseline.height} -> ${current.width}x${current.height}`);
      continue;
    }

    const diff = diffImages(baseline, current, TOLERANCE);
    record.pixels = diff.changed;
    record.diffRatio = Number((diff.changed / (baseline.width * baseline.height)).toFixed(6));
    record.boundingBox = diff.box;
    record.hotspots = topCells(diff, baseline.width, baseline.height);
    const diffFile = name.replace(/\.png$/, '.diff.png');
    writeFileSync(path.join(outDir, diffFile), encodePng(diff.image));
    record.diffFile = `research/audit-views/visual-current/${diffFile}`;

    if (record.diffRatio <= PASS_RATIO) record.verdict = 'PASS';
    else if (record.diffRatio <= DRIFT_RATIO) record.verdict = FAIL_ON_DRIFT ? 'FAIL' : 'DRIFT';
    else record.verdict = 'FAIL';

    results.push(record);
    const pct = (record.diffRatio * 100).toFixed(3);
    const where = record.boundingBox ? ` box ${record.boundingBox.join(',')}` : '';
    console.log(`${record.verdict.padEnd(5)}  ${surface.id.padEnd(16)} ${String(record.pixels).padStart(7)}px ${pct.padStart(6)}%${where}`);
  } catch (error) {
    record.verdict = 'FAIL';
    record.note = String(error?.message ?? error).slice(0, 200);
    results.push(record);
    console.log(`ERROR ${surface.id.padEnd(16)} ${record.note}`);
  } finally {
    await handle?.context?.close().catch(() => {});
  }
}
await browser.close();

const counts = count(results);
const report = {
  generatedAt: new Date().toISOString(),
  base: BASE_URL,
  theme,
  thresholds: { passRatio: PASS_RATIO, driftRatio: DRIFT_RATIO, tolerance: TOLERANCE, failOnDrift: FAIL_ON_DRIFT },
  summary: counts,
  results,
};
writeFileSync(path.join(outDir, `visual-report-${theme}.json`), `${JSON.stringify(report, null, 2)}\n`);

const blocking = counts.fail + counts.noBaseline;
console.log(
  `\n${counts.pass}/${surfaces.length} clean · ${counts.drift} drift · ${counts.fail} fail · ${counts.noBaseline} no baseline`,
);
console.log(`report: research/audit-views/visual-current/visual-report-${theme}.json`);
if (counts.noBaseline) console.log('no-baseline surfaces are not coverage — run visual-capture.mjs or remove them from the list');
process.exit(counts.fail || counts.noBaseline ? 1 : 0);

function shortHash(bytes) {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 12);
}

function count(rows) {
  const out = { pass: 0, drift: 0, fail: 0, noBaseline: 0 };
  for (const r of rows) {
    if (r.verdict === 'PASS') out.pass += 1;
    else if (r.verdict === 'DRIFT') out.drift += 1;
    else if (r.verdict === 'NO-BASELINE') out.noBaseline += 1;
    else out.fail += 1;
  }
  return out;
}

/**
 * Count changed pixels, their bounding box, and a per-cell tally. The cell tally
 * is what makes a drift actionable: "1.9% changed, concentrated in the top-left
 * band" tells you which component moved without opening a diff image.
 */
function diffImages(a, b, tolerance) {
  const { width, height, channels } = a;
  const out = Buffer.alloc(width * height * channels);
  const box = { minX: width, minY: height, maxX: -1, maxY: -1 };
  const cols = 4;
  const rows = 4;
  const cells = new Array(cols * rows).fill(0);
  const cellTotal = new Array(cols * rows).fill(0);
  let changed = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * channels;
      let differs = false;
      for (let c = 0; c < channels; c += 1) {
        if (Math.abs(a.data[i + c] - b.data[i + c]) > tolerance) {
          differs = true;
          break;
        }
      }
      const o = (y * width + x) * channels;
      if (differs) {
        changed += 1;
        out[o] = 255;
        out[o + 1] = 40;
        out[o + 2] = 40;
        out[o + 3] = 255;
        if (x < box.minX) box.minX = x;
        if (x > box.maxX) box.maxX = x;
        if (y < box.minY) box.minY = y;
        if (y > box.maxY) box.maxY = y;
      } else {
        // Keep the unchanged area visible at reduced contrast so the diff image
        // still reads as the page, not as confetti on black.
        for (let c = 0; c < 3; c += 1) out[o + c] = Math.round(b.data[i + c] * 0.35);
        out[o + 3] = 255;
      }
      const cell = Math.min(rows - 1, Math.floor((y / height) * rows)) * cols + Math.min(cols - 1, Math.floor((x / width) * cols));
      cells[cell] += differs ? 1 : 0;
      cellTotal[cell] += 1;
    }
  }

  const image = { width, height, channels, data: out };
  return {
    changed,
    box: box.maxX < 0 ? null : [box.minX, box.minY, box.maxX - box.minX + 1, box.maxY - box.minY + 1],
    cells: cells.map((value, index) => ({
      cell: `${index % cols},${Math.floor(index / cols)}`,
      changedRatio: Number((value / (cellTotal[index] || 1)).toFixed(4)),
    })),
    image,
  };
}

function topCells(diff, width, height) {
  const cols = 4;
  const rows = 4;
  return diff.cells
    .filter((c) => c.changedRatio > 0.001)
    .sort((a, b) => b.changedRatio - a.changedRatio)
    .slice(0, 4)
    .map((c) => {
      const [cx, cy] = c.cell.split(',').map(Number);
      const x = Math.round((cx * width) / cols);
      const y = Math.round((cy * height) / rows);
      const w = Math.round(width / cols);
      const h = Math.round(height / rows);
      return { cell: c.cell, ratio: c.changedRatio, regionCss: `${x},${y} ${w}x${h}` };
    });
}
