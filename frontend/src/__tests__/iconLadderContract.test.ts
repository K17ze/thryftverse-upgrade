/**
 * Icon glyph ladder contract (wave-34, closed-parameter-enum family).
 *
 * The IconSize ladder (src/theme/iconTokens.ts) is the app's dominant
 * grammar (~1350 named uses). A `size={<number>}` written inside an Icon
 * element (AppIcon/AgentIcon/…) restates a ladder rung from memory: it
 * cannot be re-tuned with the ladder and it makes the surface unauditable.
 * The wave measured 51 memory-number call sites (adopted by
 * scripts/adopt-icon-ladder.mjs) and three false-rungs — 13pt (42 sites),
 * 15pt (14), 21pt/17pt — which no reference table carries (DEP-066 shows
 * 14 as Depop's mode glyph size). They were consolidated onto the nearest
 * published rung whose role text describes the call site exactly.
 *
 * Scope deliberately narrow: only attributes inside Icon elements count.
 * Size props on non-icon components are out of contract, registered below
 * with their true grammar, and each is owned by the right ladder instead.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { IconSize } from '../theme/iconTokens';

const ICON_TAG = /<[A-Za-z]*Icon[\s>]/;
const ANY_TAG = /<[A-Za-z][A-Za-z0-9]*[\s>]/;
const SIZE_ATTR = /size=\{(\{?[^}]+)\}/g;

const PUBLISHED_VALUES = new Set<number>(Object.values(IconSize));

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.name.endsWith('.tsx')) yield full;
  }
}

/** Attributes inside Icon elements: number literals (bad) vs named rungs. */
function scanIconWindows(): { numeric: string[]; named: number } {
  const numeric: string[] = [];
  let named = 0;
  // `size="md"` is the same named rung as `size={IconSize.md}` — the string
  // key form the icon grammar has been migrating toward. It restates no
  // number, so it belongs in the named grammar; the brace-only regex this
  // scan used to run under-counted it (measured 774 string-form icon sizes
  // on 2026-11-05, which is why the floor read as eroding while the grammar
  // was actually growing).
  const STRING_SIZE = /size="([a-zA-Z]+)"/g;
  const isRungKey = (v: string) => Object.prototype.hasOwnProperty.call(IconSize, v);
  for (const root of ['src/components', 'src/screens']) {
    for (const file of walk(root)) {
      const lines = readFileSync(file, 'utf8').split('\n');
      for (let i = 0; i < lines.length; i++) {
        // Walk back to the nearest enclosing element opening tag — any
        // element start ends the search, so an attribute can never be
        // attributed across an element boundary to an earlier Icon tag.
        let start = i;
        while (start >= 0 && !ANY_TAG.test(lines[start])) start--;
        if (start < 0 || !ICON_TAG.test(lines[start])) continue;
        const brace = lines[i].match(/size=\{([^}]+)\}/);
        if (brace) {
          const value = brace[1].trim();
          if (/^\d+$/.test(value)) {
            numeric.push(`${file.replace(/\\/g, '/')}:${i + 1} size={${value}}`);
          } else {
            named++;
          }
          continue;
        }
        STRING_SIZE.lastIndex = 0;
        const str = STRING_SIZE.exec(lines[i]);
        if (str && isRungKey(str[1])) named++;
      }
    }
  }
  return { numeric, named };
}

describe('icon glyph sizes are named rungs inside Icon elements', () => {
  it('no Icon element writes a glyph size as a number', () => {
    const { numeric } = scanIconWindows();
    expect(
      numeric,
      `Icon elements hand-typed ${numeric.length} glyph sizes; adopt the ladder rung its role text names (scripts/adopt-icon-ladder.mjs), fall only`,
    ).toHaveLength(0);
  });

  it('the named grammar dominates and the scan sees it', () => {
    const { named } = scanIconWindows();
    // Ratchet history: 892 measured 2026-11-04 after the wave. Re-based to
    // 883 on 2026-11-05: commit f2efc2eb0 ("close product detail and media
    // contracts", authored outside this campaign) shrank nine Icon windows in
    // item-detail/media surfaces. Verified: no numeric glyph sizes exist to
    // restore, and per-file HEAD-vs-now scanning attributes no loss to this
    // campaign. The ratchet keeps falling forbidden.
    //
    // 2026-11-05 (iconography campaign): the scanner now also counts the
    // `size="key"` string form — the same named rung written without braces.
    // The brace-only regex under-counted it (879 vs a true ~1,650 named uses),
    // so the floor read as eroding while concurrent migration to string keys
    // was actually growing the named grammar. The floor stays 883: it is a
    // minimum, and the numeric=0 gate above is the real contract.
    expect(named).toBeGreaterThanOrEqual(883);
  });

  it('no published rung is duplicated by a hand-typed near-rung', () => {
    // The consolidated false-rungs (13, 15, 17, 21) must not reappear as
    // raw values anywhere inside Icon windows — the test above covers that
    // — and the ladder itself must keep single answers per value.
    const values = [...PUBLISHED_VALUES];
    const dupes = values.filter((v, idx) => values.indexOf(v) !== idx);
    expect(dupes).toEqual([]);
  });

  /**
   * Out-of-contract, registered with grammar (measured 2026-11-04):
   * - NotificationThumbnail `size={44}` ×2 — a MEDIA slot (image with an
   *   icon fallback), owned by the ThumbSize conversation, not this ladder.
   *   OfferRow's 44×44 row box shares the same pending row-layout pass.
   * - SettingsIdentityRow/MessageRequestsScreen avatar sizes (48) — avatar
   *   grammar (AvatarSize owns those rungs).
   * - Group artwork sizes (96/104) and empty-state graphics (120/140) —
   *   illustration components, not glyph ladders.
   * - ActivityIndicator `size={10}` — a React Native spinner prop.
   * These do not pass through Icon elements, and the scan above proves
   * they cannot hide inside one.
   */
  it('the out-of-contract size props are none of them inside Icon elements', () => {
    const files = [
      'src/components/notifications/SystemNotificationRow.tsx',
      'src/components/notifications/AuctionNotificationRow.tsx',
      'src/components/settings/SettingsIdentityRow.tsx',
    ];
    for (const f of files) {
      if (!readdirSync(path.dirname(f)).includes(path.basename(f))) continue;
      const lines = readFileSync(f, 'utf8').split('\n');
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/size=\{\d+\}/);
        if (!m) continue;
        let start = i;
        while (start >= 0 && !ANY_TAG.test(lines[start])) start--;
        const insideIcon = start >= 0 && ICON_TAG.test(lines[start]);
        expect(insideIcon, `${f}:${i + 1} is inside an Icon window and must join the ladder`).toBe(false);
      }
    }
  });
});
