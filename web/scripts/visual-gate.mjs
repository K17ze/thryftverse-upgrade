// visual-gate.mjs — compares the live rendering of each surface to its baseline.
//
//   node scripts/visual-gate.mjs                      # all surfaces, dark theme
//   node scripts/visual-gate.mjs --theme=light
//   node scripts/visual-gate.mjs --theme=both         # one run, both reports
//   node scripts/visual-gate.mjs --surfaces=browse-1440,item-390
//   node scripts/visual-gate.mjs --set=components --theme=both   # component tier
//   node scripts/visual-gate.mjs --fail-on-drift      # stricter: any drift is a failure
//   node scripts/visual-gate.mjs --theme=both --approve   # re-baseline what moved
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
//   NO-BASELINE a declared surface with no committed baseline — blocking.
//               Coverage you don't have is a failure, not a warning; the only
//               way out is an explicit dated entry in opt-out.json (below)
//   OPT-OUT     no baseline, but opt-out.json grants a dated exemption — kept
//               loud in the report so a temporary gap cannot quietly expire
//   APPROVED    current render was promoted to baseline by --approve /
//               VISUAL_APPROVE=1 — the human decision, recorded
//
// Missing-baseline opt-out: a file named opt-out.json next to the baselines.
// Entries are dated on purpose — an exemption without an expiry is how
// coverage silently dies:
//   { "entries": [
//     { "id": "sell-1440", "theme": "light", "expires": "2026-11-15",
//       "reason": "composer mid-redesign", "by": "@owner" } ] }
// id must be a declared surface id; theme is dark|light|both; expires is a
// UTC date — past expiry the surface is NO-BASELINE again.
//
// Approve path: `--approve` (or VISUAL_APPROVE=1) copies the current capture
// over the baseline for every surface that moved (FAIL, DRIFT, NO-BASELINE)
// and refreshes manifest-<theme>.json to match. Commit the baseline dir to
// land the change. Http failures and run errors are never approvable.
//
// Exit codes: 0 clean or drift-only, 1 on FAIL/NO-BASELINE or unfixable setup,
// 2 on bad arguments. A harness that only ever returns 0 and 1 teaches people
// to distrust it; the difference between "the run was broken" and "the UI
// changed" matters.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { decodePng, encodePng } from './_png.mjs';
import { BASE_URL, FROZEN_NOW_ISO, launchBrowser, openSurface, shoot } from './_chrome.mjs';
import {
  THEMES,
  HARNESS_VERSION,
  baselinePath,
  parseSurfaceArg,
  resolveSurfaceSet,
  manifestFileName,
  allDeclaredSurfaceIds,
} from './_visual-surfaces.mjs';
import { settleForVisual } from './_visual-settle.mjs';

const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const num = (name, fallback) => Number(flag(name, fallback));

const themeArg = flag('theme', 'dark');
const themes = themeArg === 'both' ? [...THEMES] : [themeArg];
const baselineDir = path.resolve(flag('baseline', '../research/audit-views/visual-baseline'));
const outDir = path.resolve(flag('out', '../research/audit-views/visual-current'));
const PASS_RATIO = num('pass-ratio', 0.0005);
const DRIFT_RATIO = num('drift-ratio', 0.02);
// Per-sample tolerance: font rasterisation differs slightly across kernels and
// GPU paths. 8/255 absorbs that without hiding a real colour change.
const TOLERANCE = num('tolerance', 8);
const FAIL_ON_DRIFT = argv.includes('--fail-on-drift');
const APPROVE = argv.includes('--approve') || process.env.VISUAL_APPROVE === '1';

const badTheme = themes.find((t) => !THEMES.includes(t));
if (badTheme) {
  console.error(`theme must be one of dark, light, both (got "${badTheme}")`);
  process.exit(2);
}
if (!(PASS_RATIO >= 0 && PASS_RATIO <= DRIFT_RATIO && DRIFT_RATIO <= 1)) {
  console.error(`thresholds must satisfy 0 <= pass-ratio <= drift-ratio <= 1`);
  process.exit(2);
}

const setName = flag('set', 'pages');
let surfaceSet;
try {
  surfaceSet = resolveSurfaceSet(setName);
} catch (error) {
  console.error(String(error?.message ?? error));
  process.exit(2);
}

let surfaces;
try {
  surfaces = parseSurfaceArg(flag('surfaces', ''), surfaceSet);
} catch (error) {
  console.error(String(error?.message ?? error));
  process.exit(2);
}

mkdirSync(outDir, { recursive: true });
const optOuts = loadOptOuts(path.join(baselineDir, 'opt-out.json'), baselineDir);
for (const warning of optOuts.warnings) console.log(`opt-out: ${warning}`);
if (APPROVE) console.log('approve mode: surfaces that moved are promoted to baseline');

const browser = await launchBrowser();
const totals = { pass: 0, drift: 0, fail: 0, noBaseline: 0, optOut: 0, approved: 0 };
let wroteReport = false;

for (const theme of themes) {
  const results = [];

  for (const surface of surfaces) {
    const name = baselinePath(surface.id, theme);
    const baselineFile = path.join(baselineDir, name);
    const currentFile = path.join(outDir, name);
    const record = { id: surface.id, route: surface.route, viewport: `${surface.width}x${surface.height}@1x`, theme };
    const hasBaseline = existsSync(baselineFile);

    // The surface is opened and shot even without a baseline: the current
    // frame is the evidence a reviewer needs, and --approve needs a capture
    // to promote.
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
      await settleForVisual(handle.page);
      await shoot(handle.page, currentFile);
      record.consoleErrors = handle.errors.slice(0, 3);
      record.approvable = true;

      if (!hasBaseline) {
        const optOut = findOptOut(optOuts.entries, surface.id, theme);
        record.verdict = optOut?.active ? 'OPT-OUT' : 'NO-BASELINE';
        record.note = optOut?.active
          ? `opt-out until ${optOut.active.expires} — ${optOut.active.reason}${optOut.active.by ? ` (${optOut.active.by})` : ''}`
          : optOut?.expired
            ? `opt-out expired ${optOut.expired.expires} — declared surface without baseline blocks again`
            : `no baseline at ${path.relative(process.cwd(), baselineFile)} — run visual-capture.mjs`;
        results.push(record);
        console.log(`${record.verdict === 'OPT-OUT' ? 'OPT-OUT' : 'NOBASE'} ${surface.id.padEnd(16)} ${record.note}`);
        continue;
      }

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

  if (APPROVE) {
    const promoted = results.filter(
      (r) => r.approvable && ['FAIL', 'DRIFT', 'NO-BASELINE', 'OPT-OUT'].includes(r.verdict),
    );
    for (const r of promoted) {
      copyFileSync(path.join(outDir, baselinePath(r.id, theme)), path.join(baselineDir, baselinePath(r.id, theme)));
      r.approved = true;
      r.verdict = 'APPROVED';
      console.log(`APPROVED ${r.id.padEnd(16)} current render is the new ${theme} baseline`);
    }
    if (promoted.length) updateManifest(path.join(baselineDir, manifestFileName(setName, theme)), theme, promoted);
  }

  const counts = count(results);
  totals.pass += counts.pass;
  totals.drift += counts.drift;
  totals.fail += counts.fail;
  totals.noBaseline += counts.noBaseline;
  totals.optOut += counts.optOut;
  totals.approved += counts.approved;

  const report = {
    generatedAt: new Date().toISOString(),
    base: BASE_URL,
    surfaceSet: setName,
    theme,
    approve: APPROVE,
    thresholds: { passRatio: PASS_RATIO, driftRatio: DRIFT_RATIO, tolerance: TOLERANCE, failOnDrift: FAIL_ON_DRIFT },
    summary: counts,
    results,
  };
  writeFileSync(path.join(outDir, `visual-report-${theme}.json`), `${JSON.stringify(report, null, 2)}\n`);
  wroteReport = true;

  console.log(
    `\n[${theme}] ${counts.pass}/${surfaces.length} clean · ${counts.drift} drift · ${counts.fail} fail · ${counts.noBaseline} no baseline` +
      `${counts.optOut ? ` · ${counts.optOut} opted out` : ''}${counts.approved ? ` · ${counts.approved} approved` : ''}`,
  );
}
await browser.close();

console.log(`report(s): research/audit-views/visual-current/visual-report-<theme>.json`);
const blocking = totals.fail + totals.noBaseline;
if (totals.noBaseline) {
  console.log('no-baseline surfaces are not coverage — run visual-capture.mjs, add a dated opt-out.json entry, or remove them from the list');
}
if (totals.optOut) console.log(`${totals.optOut} surface(s) covered by opt-out.json — the expiry dates are the promise`);
if (APPROVE && totals.approved) console.log(`${totals.approved} baseline(s) rewritten — commit research/audit-views/visual-baseline to land the change`);
if (!wroteReport) console.log('no report written');
process.exit(blocking ? 1 : 0);

function shortHash(bytes) {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 12);
}

function count(rows) {
  const out = { pass: 0, drift: 0, fail: 0, noBaseline: 0, optOut: 0, approved: 0 };
  for (const r of rows) {
    if (r.verdict === 'PASS') out.pass += 1;
    else if (r.verdict === 'DRIFT') out.drift += 1;
    else if (r.verdict === 'NO-BASELINE') out.noBaseline += 1;
    else if (r.verdict === 'OPT-OUT') out.optOut += 1;
    else if (r.verdict === 'APPROVED') out.approved += 1;
    else out.fail += 1;
  }
  return out;
}

/**
 * opt-out.json is the only legal way for a declared surface to lack a
 * baseline. Every entry must name a declared surface, carry an expiry date,
 * and say why — an exemption with no expiry is just a missing baseline that
 * nobody is watching. Returns { entries, warnings }; malformed or unknown
 * entries are ignored loudly.
 */
function loadOptOuts(file, baselineDir) {
  const warnings = [];
  if (!existsSync(file)) return { entries: [], warnings };
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    return { entries: [], warnings: [`${file} is not valid JSON — opt-outs ignored (${String(error?.message ?? error).slice(0, 120)})`] };
  }
  const raw = Array.isArray(parsed?.entries) ? parsed.entries : [];
  const today = new Date().toISOString().slice(0, 10);
  // opt-out.json is shared across surface sets — a component-tier entry is
  // valid debt even when the pages gate is the one validating the file.
  const declared = new Set(allDeclaredSurfaceIds());
  const entries = [];
  for (const e of raw) {
    const id = String(e?.id ?? '');
    const theme = String(e?.theme ?? '');
    const expires = String(e?.expires ?? '');
    const reason = String(e?.reason ?? '').trim();
    if (!declared.has(id)) {
      warnings.push(`entry "${id || '(missing id)'}" is not a declared surface — ignored`);
      continue;
    }
    if (!['dark', 'light', 'both'].includes(theme)) {
      warnings.push(`entry ${id} has theme "${theme || '(missing)'}" — expected dark, light or both; ignored`);
      continue;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expires)) {
      warnings.push(`entry ${id}/${theme} has no dated "expires" (YYYY-MM-DD) — ignored; undated exemptions are how coverage dies`);
      continue;
    }
    if (!reason) {
      warnings.push(`entry ${id}/${theme} has no "reason" — ignored; the next person has to know why`);
      continue;
    }
    entries.push({ id, theme, expires, reason, by: e?.by ? String(e.by) : undefined });
    if (expires < today) warnings.push(`entry ${id}/${theme} expired ${expires} — surface is NO-BASELINE again`);
  }
  for (const e of entries) {
    const covered = e.theme === 'both' ? THEMES : [e.theme];
    const missing = covered.filter((t) => !existsSync(path.join(baselineDir, baselinePath(e.id, t))));
    if (missing.length === 0) {
      warnings.push(`entry ${e.id}/${e.theme} is stale — the baseline exists, delete the opt-out`);
    }
  }
  return { entries, warnings };
}

function findOptOut(entries, id, theme) {
  const today = new Date().toISOString().slice(0, 10);
  const match = entries.find((e) => e.id === id && (e.theme === 'both' || e.theme === theme));
  if (!match) return null;
  return match.expires >= today ? { active: match } : { expired: match };
}

/**
 * --approve promotes captures to baselines; the manifest must move with them
 * or it stops meaning anything (the manifest is what makes a PNG a baseline:
 * same viewport, same theme, same frozen clock).
 */
function updateManifest(file, theme, records) {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    manifest = { harnessVersion: HARNESS_VERSION, theme, frozenClock: FROZEN_NOW_ISO, base: BASE_URL, surfaces: [], failures: [] };
  }
  const byId = new Map((Array.isArray(manifest.surfaces) ? manifest.surfaces : []).map((s) => [s.id, s]));
  for (const r of records) {
    const spec = surfaceSet.find((s) => s.id === r.id);
    const fileName = baselinePath(r.id, theme);
    const bytes = readFileSync(path.join(baselineDir, fileName));
    byId.set(r.id, {
      id: r.id,
      route: spec?.route ?? r.route,
      viewport: spec ? `${spec.width}x${spec.height}@1x` : r.viewport,
      theme,
      file: fileName,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      consoleErrors: r.consoleErrors ?? [],
      approvedAt: new Date().toISOString(),
    });
  }
  manifest.surfaces = [...byId.values()];
  manifest.capturedAt = new Date().toISOString();
  writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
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
