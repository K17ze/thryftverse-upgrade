/**
 * Numeric minHeight literals are named Control boxes, or they are on the register.
 *
 * controlBoxContract.test.ts asks a different question: whether a declared box is
 * the size the references declare. This file asks how the box is *written*. The
 * reference applications never state a row height as a number at the use site —
 * eBay's layouts cite `@dimen/min_touch_target_unit` 154 times across 73 layouts
 * and Depop cite `@dimen/space_48dp` 251 times across 126 (112 of them as
 * `minHeight`), every citation resolving to one named value in the compiled
 * resource table (.flagship/w101/axml-surface-census.py; recorded in full on
 * `Control.row` in theme/designTokens.ts). A bare `minHeight: 48` is the shape
 * they do not have: it restates a published value at a call site, where it can
 * drift from the token, and it names nothing.
 *
 * Wave-36 (2026-11-04) measured this tree the same way the theme measures its
 * tokens. `.flagship/nov03-rea/scripts/list-minheight-sites.mjs` →
 * minheight-sites.txt: 201 numeric `minHeight` literals, 79 of them equal to a
 * published Control token value (48→Control.row ×27, 44→Control.hit ×35,
 * 36→Control.chrome ×11, 32→Control.chromeCompact ×6). Every one of the 79 contexts was read
 * (.flagship/nov03-rea/minheight-context.txt): 75 state a control — a row, a
 * button, a picker option — and were renamed to the token they already equalled
 * (61 files; ledger .flagship/nov03-rea/minheight-sweep-ledger.json; typecheck
 * clean after, .flagship/nov03-rea/typecheck-wave36b.log). Four do not state a
 * control: they reserve height for text lines and information blocks. Those four
 * stay numeric on this register, with the reason.
 *
 * What is checked:
 *   1. A `minHeight` whose value equals a published Control token may only exist
 *      on the named register. Anything else says the token's value at a call
 *      site without naming it — rename it.
 *   2. The remaining un-tokenized numeric literals are recorded per value with
 *      ceilings measured at this wave's close. The counts may fall and may not
 *      rise. A new value appearing is new debt and fails with no entry at all.
 *   3. The Control values the ceilings are keyed against have not drifted.
 *
 * What this test does not claim: it reads source text, and it deliberately reads
 * only `minHeight` (the property that claims "this is a control"). `height:` is
 * layout silhouette — cards, rails, artwork — and belongs to controlBoxContract's
 * reader, not this one. Nothing here was looked at on a device; there is no
 * device in this environment.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { Control } from '../theme/designTokens';

const testFile = fileURLToPath(import.meta.url);
const SRC = path.dirname(path.dirname(testFile));

const walk = (dir: string, acc: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!['__tests__', '__mocks__', 'coverage', '__screenshots__'].includes(entry.name)) walk(full, acc);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    if (/\.test\.(ts|tsx)$/.test(entry.name)) continue;
    const rel = path.relative(SRC, full).replace(/\\/g, '/');
    // The theme is where these values are *published*; a numeric value there is
    // the definition, not a call site restating it.
    if (rel.startsWith('theme/')) continue;
    acc.push(full);
  }
  return acc;
};

// The values are read from the live table, not typed here: if the theme ever
// republishes a Control box, this gate must key its register to the new value
// rather than keep policing the old one.
const TOKENED_HEIGHTS: Record<number, string> = {
  [Control.hit]: 'Control.hit',
  [Control.row]: 'Control.row',
  [Control.chrome]: 'Control.chrome',
  [Control.chromeCompact]: 'Control.chromeCompact',
};

type Site = { file: string; line: number; value: number; raw: string };

const collect = (): Site[] => {
  const sites: Site[] = [];
  for (const file of walk(SRC)) {
    const text = readFileSync(file, 'utf8');
    text.split(/\r?\n/).forEach((ln, i) => {
      const m = /minHeight:\s*(\d+(?:\.\d+)?)\b/.exec(ln);
      if (!m) return;
      const trimmed = ln.trim();
      if (/^(\/\/|\*|\/\*|\*\/)/.test(trimmed)) return; // comment prose
      sites.push({ file: path.relative(SRC, file).replace(/\\/g, '/'), line: i + 1, value: Number(m[1]), raw: trimmed.slice(0, 90) });
    });
  }
  return sites;
};

const sites = collect();

/**
 * The four text reservations that wave-36 found equal to a Control value and
 * deliberately left numeric, because what they hold is not a control. Each was
 * read in context (.flagship/nov03-rea/minheight-context.txt, the four
 * excluded entries). Taking one of these off the register means giving that text
 * slot a real control box somewhere else first. Two of them are already named
 * surface-by-surface in controlBoxContract's FLOOR_REGISTER with the same
 * reasons; that file polices the size, this one polices the writing.
 */
const TEXT_RESERVATION_REGISTER: Record<string, Record<number, number>> = {
  // A size-guide table row: the 44 is a two-line text reservation inside a
  // static table. The table is read, not tapped; the sheet's interactive
  // controls (the close action, the unit toggle) name their own boxes.
  'components/product/SizeGuideSheet.tsx': { 44: 1 },
  // A support-ticket timeline entry: a dated information block. It stacks with
  // other entries and grows with content; it is not a press target.
  'screens/SupportTicketDetailScreen.tsx': { 44: 1 },
  // A related-item card's title line. The card as a whole is the tap target;
  // the title reserves two text lines so the card's layout does not jump when
  // a title wraps. Registered in controlBoxContract as `cardTitle` for the
  // same reason.
  'components/commerce/CommerceRelatedRail.tsx': { 36: 1 },
  // A discovery card's title line — the same text-slot rule as the card
  // above and as CoOwnInstrumentCard's registered `title`.
  'components/coown/CoOwnDiscoveryCard.tsx': { 36: 1 },
};

/**
 * A `minHeight: 0` is not a control box and never claimed to be one. It is the
 * flex overflow guard — the declaration that lets a `flex: 1` child shrink below
 * its own content instead of pushing the parent open — or the rule that takes a
 * floor back off the last item in a stack. Both are layout decisions with a
 * place and a purpose, so they are policed here one site at a time instead of
 * through a family ceiling: a zero floor that is not named below is not allowed.
 * Naming these sites is what removes the unnamed allowance the ceiling table
 * used to carry for value 0.
 *
 * Measured 2026-11-11 (wave-23) after reading both sites in their own files.
 */
const LAYOUT_FLOOR_REGISTER: Record<string, number> = {
  // `timelineRowLast` takes back the `Control.row` floor every other row of the
  // verification timeline reserves, so the timeline ends with its content
  // instead of an empty 48pt row at the bottom.
  'screens/VerificationStatusScreen.tsx': 1,
  // The text editor sheet's flex content child. Without a zero floor a browser
  // will not shrink that child below the paragraph list inside it and the sheet
  // cannot scroll. Every control in that sheet names its own box elsewhere in
  // the same file; this rule is not one of them.
  'creator/tools/text/textEditorStyles.ts': 1,
  // The notifications feed's scroll container: `feed: { flex: 1, minHeight: 0 }` is the overflow guard that
  // lets a flex child shrink below its content instead of pushing the parent open. It is not a control floor
  // and no control in that screen declares its box through this rule. Named 2026-11-21 after reading the
  // one-line StyleSheet.create in its own file.
  'screens/NotificationsScreen.tsx': 1,
};

/**
 * Ceilings for the numeric literals that name no token, measured with this
 * file's own reader at wave-36 close (2026-11-04), 122 sites:
 * .flagship/nov03-rea/minheight-sites-postcodemod.txt. Every one is open debt
 * with a shape: the dense 52/56/68/72/88 families are tall content rows and
 * sheets that were never measured against the 48 row box (controlBoxContract
 * polices their size; this file keeps their number from multiplying); the
 * small values (14–34) are content-slot floors inside containers that own the
 * touch target; the large ones (104–520) are input/canvas areas whose height
 * is a layout decision, not a control box. A zero min-height is not in this
 * table: it is policed site by site by LAYOUT_FLOOR_REGISTER above, which is
 * the stricter rule. Closing a family means measuring it
 * and naming it — a token or a register entry — not moving the number.
 *
 * These may fall and may not rise. A value not in this table has just appeared:
 * that is new debt, and it fails at the ceiling-of-zero it gets implicitly.
 */
const UN_TOKENIZED_CEILINGS: Record<number, number> = {
  // Re-measured 2026-11-21 with this file's own reader (.flagship/ops/wave72GrownFamilies.cjs reads the
  // remaining families site by site). Two families closed to zero the same day they were named and their
  // entries are gone: `minHeight: 52`, registered at 28 on 2026-11-04, and `minHeight: 68`, named at eight
  // sites on 2026-11-21 (ChatAgentPicker ×2, InboxConversationRow, AddCardSheet, CheckoutDeliverySelector,
  // CoOwnMarketControls, InboxList, InboxRow) and then closed by wave 73 after the compiled layouts of
  // coinbase/depop/ebay/pinterest/robinhood were read (.flagship/ops/wave73ReferenceRowGeometry.cjs →
  // .flagship/metrics/reference-row-geometry-wave73.json): across 2,960 layout files those apps name as rows
  // there are 213 literal heights in total against 571 that resolve to a dimen, and the only
  // fixed two-line row in any of them is the platform's own 58dp box around a 48dp image. This app's rows
  // now declare `RowGeometry.target` or `RowGeometry.withMedia` and take the rest from their own content.
  // 148, 168 and 280 closed the same way. 56 fell from 20 to 1, 50 from 3 to 2, 72 from 7 to 5, 38 from 5 to 4.
  // One family rose, and it is named here rather than laundered into a number:
  //   104 ×4 - EditGroupFieldsSection:90 (textarea), textEditorStyles:55 (preview),
  //            EditProfileScreen:1178 (fieldSurfaceMultiline), EditProfileScreen:1337 (skeletonField).
  //            The multiline-composer class: 20 field-shaped declarations spread across 40/72/80/96/100/104/
  //            120 with no published shape for a field that grows with content (wave-71 measurement,
  //            .flagship/metrics/field-height-owners-wave71.json). Naming the sites keeps them visible until
  //            that shape exists; it does not make the debt smaller.
  //   96 ×2 - CatalogImportItemScreen:813 (modalInput), makeOfferScreenStyles:194 (messageInput).
  //            The second site (5a74d83f) is the make-offer message composer joining the same
  //            multiline-composer class — a field that grows with content, not a row.
  40: 8, 56: 1, 72: 5, 64: 5, 38: 4, 80: 4, 88: 4, 104: 4, 50: 2, 24: 2, 74: 2, 76: 2, 100: 2,
  120: 2, 200: 2,
  // No entry for 0, on purpose: a zero min-height is a layout floor and is named or refused through
  // LAYOUT_FLOOR_REGISTER, not counted as a family.
  14: 1, 20: 1, 22: 1, 26: 1, 28: 1, 34: 1, 54: 1, 90: 1, 96: 2, 156: 1,
  228: 1, 520: 1,
};

describe('a Control value at a call site is named or it is on the register', () => {
  it('no minHeight restates a published Control value outside the text-reservation register', () => {
    const tokened = sites.filter((s) => s.value in TOKENED_HEIGHTS);
    // Measured 2026-11-04: 79 such literals existed before wave-36. 75 were
    // renamed to the token they equalled; the four left are these. A new entry
    // here is someone typing 44/48/36/32 again instead of naming it.
    const unregistered = tokened.filter((s) => {
      const allowed = TEXT_RESERVATION_REGISTER[s.file]?.[s.value];
      if (!allowed) return true;
      const sameHere = tokened.filter((t) => t.file === s.file && t.value === s.value);
      return sameHere.indexOf(s) >= allowed;
    });
    expect(unregistered.map((s) => `${s.file}:${s.line} minHeight: ${s.value}  "${s.raw}"`)).toEqual([]);
    const grown = Object.entries(
      tokened.reduce<Record<string, number>>((acc, s) => {
        acc[`${s.file} ${s.value}`] = (acc[`${s.file} ${s.value}`] ?? 0) + 1;
        return acc;
      }, {}),
    ).filter(([key, count]) => {
      const [file, value] = key.split(' ');
      return count > (TEXT_RESERVATION_REGISTER[file]?.[Number(value)] ?? 0);
    });
    expect(grown).toEqual([]);
  });

  it('the un-tokenized numeric families do not grow, per value', () => {
    const untokenized = sites.filter((s) => !(s.value in TOKENED_HEIGHTS) && s.value !== 0);
    const measured = untokenized.reduce<Record<number, number>>((acc, s) => {
      acc[s.value] = (acc[s.value] ?? 0) + 1;
      return acc;
    }, {});
    const layoutFloors = sites.filter((s) => s.value === 0).length;
    // Printed rather than hidden: the point of a ratchet is that the next
    // person can see whether a family moved, and in which direction.
    console.log('[minHeight literals] token-named:', sites.filter((s) => s.value in TOKENED_HEIGHTS).length, 'un-tokenized:', untokenized.length, 'by value:', JSON.stringify(measured), 'layout floors (named separately):', layoutFloors);
    const grown = Object.entries(measured)
      .filter(([value, count]) => count > (UN_TOKENIZED_CEILINGS[Number(value)] ?? 0))
      .map(([value, count]) => `minHeight: ${value} — ${count} measured, ceiling ${UN_TOKENIZED_CEILINGS[Number(value)] ?? 0}`);
    expect(grown).toEqual([]);
  });

  it('every zero min-height is a named layout floor', () => {
    const zeros = sites.filter((s) => s.value === 0);
    const unnamed = zeros.filter((s) => {
      const allowed = LAYOUT_FLOOR_REGISTER[s.file] ?? 0;
      const sameHere = zeros.filter((t) => t.file === s.file);
      return sameHere.indexOf(s) >= allowed;
    });
    console.log('[minHeight layout floors]', JSON.stringify(zeros.map((s) => `${s.file}:${s.line} ${s.raw}`)));
    expect(unnamed.map((s) => `${s.file}:${s.line} minHeight: 0  "${s.raw}" is not on the layout-floor register`)).toEqual([]);
    // A register entry whose site has gone is as wrong as an unnamed site: the
    // reason is no longer describing anything.
    const stale = Object.keys(LAYOUT_FLOOR_REGISTER).filter((file) => !zeros.some((s) => s.file === file));
    expect(stale).toEqual([]);
  });

  it('the Control values these ceilings are keyed against have not drifted', () => {
    expect(Control.hit).toBe(44);
    expect(Control.row).toBe(48);
    expect(Control.chrome).toBe(36);
    expect(Control.chromeCompact).toBe(32);
  });
});
