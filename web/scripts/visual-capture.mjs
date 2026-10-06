// visual-capture.mjs — records the visual baseline for each surface.
//
//   node scripts/visual-capture.mjs                       # all surfaces, dark
//   node scripts/visual-capture.mjs --theme=light         # second theme pass
//   node scripts/visual-capture.mjs --theme=both          # both passes, one browser
//   node scripts/visual-capture.mjs --surfaces=browse-1440,item-390
//   node scripts/visual-capture.mjs --set=components --theme=both   # component tier
//   node scripts/visual-capture.mjs --out=../research/audit-views/visual-candidate
//
// Needs a running production server in fixture mode:
//   npm run build && npx next start -p 3017
// Override the address with BASE_URL.
//
// A baseline is not a photograph of the moment. It is the rendering of a pinned
// surface under pinned conditions (see _chrome.mjs), and it is only meaningful
// together with the manifest this script writes: same viewport, same theme, same
// frozen clock, same harness version.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchBrowser, openSurface, shoot, BASE_URL, FROZEN_NOW_ISO } from './_chrome.mjs';
import {
  THEMES,
  HARNESS_VERSION,
  parseSurfaceArg,
  baselinePath,
  resolveSurfaceSet,
  manifestFileName,
} from './_visual-surfaces.mjs';
import { settleForVisual } from './_visual-settle.mjs';

const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

const themeArg = flag('theme', 'dark');
const themes = themeArg === 'both' ? [...THEMES] : [themeArg];
const outDir = path.resolve(flag('out', '../research/audit-views/visual-baseline'));
const setName = flag('set', 'pages');

let surfaceSet;
try {
  surfaceSet = resolveSurfaceSet(setName);
} catch (error) {
  console.error(String(error?.message ?? error));
  process.exit(2);
}
let only;
try {
  only = parseSurfaceArg(flag('surfaces', ''), surfaceSet);
} catch (error) {
  console.error(String(error?.message ?? error));
  process.exit(2);
}

const badTheme = themes.find((t) => !THEMES.includes(t));
if (badTheme) {
  console.error(`theme must be one of dark, light, both (got "${badTheme}")`);
  process.exit(2);
}

mkdirSync(outDir, { recursive: true });
const browser = await launchBrowser();
const totals = { captured: 0, failed: 0 };

for (const theme of themes) {
const entries = [];
const failures = [];

for (const surface of only) {
  const file = baselinePath(surface.id, theme);
  const target = path.join(outDir, file);
  let handle = null;
  try {
    handle = await openSurface(browser, surface, { theme });
    const status = handle.response?.status() ?? 'NAV-FAIL';
    if (status !== 200) {
      failures.push({ id: surface.id, reason: `http ${status}` });
      console.log(`FAIL  ${surface.id.padEnd(16)} http ${status}`);
      continue;
    }
    await settleForVisual(handle.page);
    await shoot(handle.page, target);
    const bytes = readFileSync(target);
    if (bytes.length < 1024) {
      // A screenshot under 1 KB is a blank page, not a surface. Treat it as a
      // failure so a baseline can never be an empty frame.
      throw new Error(`capture too small (${bytes.length}B) — blank frame`);
    }
    entries.push({
      id: surface.id,
      route: surface.route,
      viewport: `${surface.width}x${surface.height}@1x`,
      theme,
      file,
      // Store the size, not the Buffer — serialising the raw buffer turned a
      // manifest into a second copy of the pixels (78 MB for 16 surfaces).
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      consoleErrors: handle.errors.slice(0, 3),
    });
    const note = handle.errors.length ? ` (${handle.errors.length} console err)` : '';
    console.log(`CAP   ${surface.id.padEnd(16)} ${String(bytes.length).padStart(7)}B${note}`);
  } catch (error) {
    failures.push({ id: surface.id, reason: String(error?.message ?? error).slice(0, 160) });
    console.log(`ERROR ${surface.id.padEnd(16)} ${String(error?.message ?? error).slice(0, 120)}`);
  } finally {
    await handle?.context?.close().catch(() => {});
  }
}

writeFileSync(
  path.join(outDir, manifestFileName(setName, theme)),
  `${JSON.stringify(
    {
      harnessVersion: HARNESS_VERSION,
      surfaceSet: setName,
      theme,
      frozenClock: FROZEN_NOW_ISO,
      base: BASE_URL,
      capturedAt: new Date().toISOString(),
      surfaces: entries,
      failures,
    },
    null,
    2,
  )}\n`,
);

console.log(
  `[${theme}] ${entries.length}/${only.length} surfaces captured · ${failures.length} failed → ${outDir}`,
);
totals.captured += entries.length;
totals.failed += failures.length;
}
await browser.close();

if (totals.captured === 0) {
  console.log('nothing captured — is the server up? (BASE_URL=%s)', BASE_URL);
  process.exit(1);
}
if (totals.failed > 0) {
  console.log(`${totals.failed} surface capture(s) failed — the baseline set is incomplete`);
  process.exit(1);
}
