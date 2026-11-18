#!/usr/bin/env node
/**
 * One permission list for the visual gate's hardcoded-colour rule.
 *
 * Two scripts enforce that rule — `check-visual-release-gates.mjs` (the gate) and
 * `dump-all-violations.mjs` (the same colour check, written out as data for batch work). Until 2026-11-13
 * each carried its own copy of the exemption list. Copies of a list drift, and these had: five entries
 * existed only in the gate's copy, and the diagnostic script therefore reported 15 colour findings in three
 * files — `src/platform/share/instagramStory.ts`, `src/platform/share/useShareListing.ts`,
 * `src/utils/color.ts` — every one of which the gate it claims to dump considers exempt. The batch file was
 * made of false positives, and nothing compared the two lists to notice.
 *
 * The list was also never re-measured. Measured on 2026-11-13 by `.flagship/scripts/colour-gate-exemption-audit.mjs`
 * (artifact `.flagship/metrics/colour-gate-exemptions-wave32.txt` — the same instrument re-runs on any tree)
 * against the 2 595 files both scripts walked that day: the gate's 75 entries matched 749 files, of which
 * **30 matched nothing at all** — permissions left behind by files that had been deleted — 23 matched files that
 * had no colour value to permit, and 9 were covered entirely by another entry in the same list. The 31 entries
 * here are the survivors of that measurement: the reduced list covers **exactly the same file set**, verified
 * file-for-file, so removing 44 entries changed no finding and takes no protection from any file that exists.
 * Those figures describe the tree that was measured, not a constant; the instrument re-checks the coverage claim
 * whenever it is run.
 *
 * How an entry earns its place here: name the surface, and say what it permits. What does not earn a place
 * is a name for a surface that is gone — the gate prints "permissions that match no file" on every run
 * (reported, not fatal: a stale permission is a bookkeeping defect, and failing a merge over one would
 * block unrelated work) — and the audit above re-measures the whole list in one run.
 */

import { readdirSync, statSync } from 'fs';
import { basename, extname, join, resolve } from 'path';

const FRONTEND = resolve(import.meta.dirname, '..');
const SRC = join(FRONTEND, 'src');

/**
 * Files that own colour definitions rather than borrowing them. Measured: `src/utils/color.ts` resolves
 * contrast against the absolute anchors `'#000000'` / `'#ffffff'` at its own lines 283–285, so it belongs
 * here. `src/utils/avatarColor.ts` was removed from this list on 2026-11-13 — it is a colour-math utility
 * with **zero** colour literals in 49 lines, and the comment that justified it described anchors that live
 * in `color.ts`. A permission for a value that is not in the file permits nothing.
 */
export const TOKEN_SOURCE_FILES = new Set([
  join(SRC, 'theme', 'designTokens.ts'),
  join(SRC, 'theme', 'ThemeContext.tsx'),
  join(SRC, 'theme', 'gradients.ts'),
  join(SRC, 'constants', 'colors.ts'),
  join(SRC, 'utils', 'color.ts'),
]);

/**
 * Surfaces allowed to carry a raw colour value, and the measured reason each one is here.
 * The order is the order of the regions, not of severity; nothing here is exempt because it is convenient.
 */
export const EXEMPT_SURFACE_PATTERNS = [
  // ── Regions, not components. These are the entries that own a whole tree. ──────────────────────
  // The creator/camera workspace and the poster tooling inside it: colours are the material being edited
  // (filter presets, sticker and layer palettes, text colour pickers, canvas drawing).
  /creator[\\/]/,
  /poster[\\/]/,

  // ── Live shopping. Video with overlays; the scrim is the surface the text sits on. ──────────────
  /LiveStreamViewer/,
  /LiveStreamSeller/,
  /LiveShoppingHome/,

  // ── Poster surfaces that render the composition itself. ────────────────────────────────────────
  /PosterViewer/,
  /PosterHighlight/,
  /PosterArchive/,
  /PosterStoryActivity/,

  // ── Media stages, rails and carousers: the exempted values are scrim gradients over imagery. ───
  // Measured in four of them (`CommerceMediaStage`, `LookMediaCarousel`, `LookPreviewCard`,
  // `FlagshipProfileMedia`): every exempted value is a `rgba(0,0,0,α)` / `rgba(255,255,255,α)` ramp over
  // a photo, not a theme colour re-declared locally. That is the distinction this list exists to allow,
  // and it is the one worth re-checking before adding anything here.
  /MediaStage/,
  /MediaRail/,
  /MediaMosaic/,
  /MediaPreview/,
  /ListingMedia/,
  /LookMedia/,
  /FullscreenMediaViewer/,
  /LookPreviewCard/,
  /EditProfilePreview/,
  /FlagshipProfileMedia/,

  // ── Camera capture surfaces: a live camera preview is media, and its overlays are drawn on it. ──
  /VisualSearchCamera/,
  /VisualSearchScreen/,
  /ListingCameraSheet/,

  // ── Empty-state artwork. Here the colour IS the drawing. ───────────────────────────────────────
  /ImageEmptyGraphic/,
  /BoardEmptyGraphic/,

  // ── Outfit builder: colour is the content of the surface (14 files, no colour value in any of them
  //    today — kept because those files exist and the region is a colour-authoring one). ──────────
  /OutfitBuilder/,

  // ── Context menus over media and messages. ─────────────────────────────────────────────────────
  /ContextMenu/,

  // ── Creator performance instrumentation: overlay hues for frame timings, outside the creator tree too
  //    (which is why this entry survived a coverage test that removed the identical one under /creator/). ─
  /performance/,

  // ── Data and platform layers, where a colour value is data rather than a style. ────────────────
  // `platform/share` composes exported social images on a Skia canvas; it is not a themeable UI surface.
  /data[\\/]posters/,
  /services[\\/]moodboardApi/,
  /services[\\/]postersApi/,
  /platform[\\/]share/,
];

/**
 * ── Scope: which files the rule looks at at all ──────────────────────────────────────────────
 *
 * Both scripts walked the tree with their own copy of this walker and these two sets. They had not drifted
 * (they produce the same 2 609-file list today) — but a copy that has not drifted yet is not the same thing
 * as a copy that cannot drift, and the drift in the *permissions* above is what this file exists to stop.
 * `walkSourceFiles` is exported so both scripts see one file list.
 */
export const SCAN_EXTENSIONS = new Set(['.tsx', '.ts']);
export const EXCLUDE_DIRS = new Set(['__tests__', 'node_modules', '__mocks__', 'theme', 'constants']);

export function walkSourceFiles(dir) {
  const results = [];
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return results;
  }
  for (const entry of entries) {
    if (EXCLUDE_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      results.push(...walkSourceFiles(full));
    } else if (SCAN_EXTENSIONS.has(extname(full))) {
      results.push(full);
    }
  }
  return results;
}

/**
 * A test harness is not a product surface, and the colour rule does not apply to one.
 *
 * The rule used to skip every file under `__tests__/` and to flag every `*.test.tsx` sitting next to the
 * component it tests — two halves of the same thing treated as different categories. That produced two P0s
 * today (`CoOwnDepthChart.test.tsx:7`, `ManageCollectionItemsScreen.test.tsx:29`), both of them the same
 * line in a different file:
 *
 *     vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }) }));
 *
 * The gate's advice for them was "use useAppTheme().colors or verified theme exports", in a file whose
 * entire job is to replace `useAppTheme` with a stand-in so a component can render without a theme. A stub
 * colour is not a colour choice about the product; and following that advice would pin a test to a token
 * value, which is the constant test AGENTS.md §20 already says not to write.
 *
 * Whether the gate's other rules (accessibility, hit area, motion, card-on-card) should also stop scanning
 * test files is a separate question and is left open; they still do.
 */
export function isTestHarness(filePath) {
  const name = basename(filePath);
  return /\.(test|spec)\.[cm]?[jt]sx?$/.test(name);
}
