/**
 * dominantTextScaleContract.test.ts — ratchet for the 2026-12-16 dynamic-type
 * sweep of the commit and conversation surfaces.
 *
 * The gap this closes: the repo publishes four dynamic-type ceiling tiers
 * (`MAX_FONT_SCALE` in theme/typography.v2.ts) but only five files were
 * locked to them. The three auction commit sheets — the surfaces where the
 * user is about to spend money — carried the dominant bid/price amount at
 * `display.size + 4` with `numberOfLines={1}` and no ceiling: at large OS
 * text the exact number being committed ellipsised on one line. The chat
 * body, the co-own position card's money rows and the look-comment body
 * were uncapped in the same wave.
 *
 * What is checked (contract locks in the accessibilityStateContract style —
 * source-read, scoped, and named after a defect that existed):
 *
 *   1. The published tiers have not drifted (utility 1.3 / heading 1.5 /
 *      content 2 / financial 2).
 *   2. Every swept file imports the tier table rather than restating values,
 *      and every ceiling it carries names a tier instead of a literal.
 *   3. The DOMINANT_CAPS register: every JSX <Text> that references a
 *      registered style key carries the registered tier's ceiling. Removing
 *      a ceiling from a registered dominant element — or adding a new usage
 *      of one of these keys without a ceiling — fails here.
 *   4. The reflow register: the dominant commit amounts must not return
 *      `numberOfLines={1}`. The financial tier's own documentation ("these
 *      surfaces MUST reflow (minHeight + wrap) instead of capping the
 *      user's text") is what this enforces — a ceiling alone still
 *      ellipsises a 2x amount on one line.
 *
 * Scope limit, stated honestly: this is a register lock, not a census. It
 * fails when a registered element loses its ceiling or a new usage of a
 * registered key arrives uncapped — it cannot detect a brand-new dominant
 * element under a brand-new style key. The repo-wide population (653 files
 * still carrying no ceiling) is deliberately out of scope; extending the
 * register is how the next wave joins.
 *
 * One element is intentionally absent: the lot title (`styles.itemTitle`)
 * in all three sheets renders through the `Headline` primitive
 * (components/ui/Text.tsx), which already applies the heading ceiling
 * internally. Its `numberOfLines={1}` stays — a truncated *context* title
 * with ellipsis is the platform pattern; the value being committed is what
 * must reflow.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { MAX_FONT_SCALE } from '../theme/typography.v2';

const src = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

const BID_SHEET = 'components/ui/BidSheet.tsx';
const PRE_BID_SHEET = 'components/ui/PreBidSheet.tsx';
const BUY_NOW_SHEET = 'components/ui/BuyNowSheet.tsx';
const MESSAGE_BUBBLE = 'components/chat/MessageBubble.tsx';
const CO_OWN_POSITION_CARD = 'components/coown/CoOwnPositionCard.tsx';
const LOOK_COMMENTS_SHEET = 'components/look/LookCommentsSheet.tsx';

const SWEPT_FILES = [
  BID_SHEET,
  PRE_BID_SHEET,
  BUY_NOW_SHEET,
  MESSAGE_BUBBLE,
  CO_OWN_POSITION_CARD,
  LOOK_COMMENTS_SHEET,
];

type Tier = keyof typeof MAX_FONT_SCALE;

interface CapLock {
  file: string;
  /** Style key reference as it appears in JSX, e.g. `styles.heroValue`. */
  styleRef: string;
  tier: Tier;
  /** True when the element's value must not ellipsis on one line at large
   *  text — the reflow half of the financial/content grammar. */
  mustReflow?: boolean;
}

const DOMINANT_CAPS: CapLock[] = [
  // ── BidSheet — the bid commit path ──
  { file: BID_SHEET, styleRef: 'styles.reviewAmountValue', tier: 'financial', mustReflow: true },
  { file: BID_SHEET, styleRef: 'styles.reviewAmountIze', tier: 'financial' },
  { file: BID_SHEET, styleRef: 'styles.reviewGbpEquivalent', tier: 'financial' },
  { file: BID_SHEET, styleRef: 'styles.amountIzeEquivalent', tier: 'financial' },
  { file: BID_SHEET, styleRef: 'styles.bidContextValue', tier: 'financial' },
  { file: BID_SHEET, styleRef: 'styles.reviewReceiptValue', tier: 'financial' },
  { file: BID_SHEET, styleRef: 'styles.entryHeading', tier: 'heading' },
  { file: BID_SHEET, styleRef: 'styles.reviewHeading', tier: 'heading' },
  { file: BID_SHEET, styleRef: 'styles.successTitle', tier: 'heading' },
  { file: BID_SHEET, styleRef: 'styles.conflictHeading', tier: 'heading' },

  // ── PreBidSheet — the pre-bid commit path ──
  { file: PRE_BID_SHEET, styleRef: 'styles.reviewAmountValue', tier: 'financial', mustReflow: true },
  { file: PRE_BID_SHEET, styleRef: 'styles.reviewAmountIze', tier: 'financial' },
  { file: PRE_BID_SHEET, styleRef: 'styles.reviewGbpEquivalent', tier: 'financial' },
  { file: PRE_BID_SHEET, styleRef: 'styles.amountIzeEquivalent', tier: 'financial' },
  { file: PRE_BID_SHEET, styleRef: 'styles.bidContextValue', tier: 'financial' },
  { file: PRE_BID_SHEET, styleRef: 'styles.reviewReceiptValue', tier: 'financial' },
  { file: PRE_BID_SHEET, styleRef: 'styles.ownPreBidTitle', tier: 'financial' },
  { file: PRE_BID_SHEET, styleRef: 'styles.entryHeading', tier: 'heading' },
  { file: PRE_BID_SHEET, styleRef: 'styles.reviewHeading', tier: 'heading' },
  { file: PRE_BID_SHEET, styleRef: 'styles.successTitle', tier: 'heading' },
  { file: PRE_BID_SHEET, styleRef: 'styles.errorTitle', tier: 'heading' },

  // ── BuyNowSheet — the fixed-price commit path ──
  { file: BUY_NOW_SHEET, styleRef: 'styles.fixedPriceValue', tier: 'financial', mustReflow: true },
  { file: BUY_NOW_SHEET, styleRef: 'styles.fixedPriceIze', tier: 'financial' },
  { file: BUY_NOW_SHEET, styleRef: 'styles.fixedPriceEquivalent', tier: 'financial' },
  { file: BUY_NOW_SHEET, styleRef: 'styles.fixedPriceLabel', tier: 'heading' },
  { file: BUY_NOW_SHEET, styleRef: 'styles.fixedPriceContext', tier: 'content' },
  { file: BUY_NOW_SHEET, styleRef: 'styles.successTitle', tier: 'heading' },
  { file: BUY_NOW_SHEET, styleRef: 'styles.errorTitle', tier: 'heading' },

  // ── MessageBubble — the highest-traffic conversation surface ──
  { file: MESSAGE_BUBBLE, styleRef: 'styles.messageText', tier: 'content' },
  { file: MESSAGE_BUBBLE, styleRef: 'styles.translatedText', tier: 'content' },
  { file: MESSAGE_BUBBLE, styleRef: 'styles.documentName', tier: 'heading', mustReflow: true },
  { file: MESSAGE_BUBBLE, styleRef: 'styles.documentMime', tier: 'utility' },

  // ── CoOwnPositionCard — the money/trust card ──
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.title', tier: 'heading' },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.heroValue', tier: 'financial' },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.heroLabel', tier: 'utility' },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.contextLabel', tier: 'utility' },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.contextValue', tier: 'financial', mustReflow: true },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.markValue', tier: 'financial', mustReflow: true },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.localFiat', tier: 'financial', mustReflow: true },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.navLabel', tier: 'financial', mustReflow: true },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.premiumValue', tier: 'financial' },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.buyBtnText', tier: 'financial' },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.sellBtnText', tier: 'financial' },

  // ── LookCommentsSheet — the comment body surface ──
  { file: LOOK_COMMENTS_SHEET, styleRef: 'rowStyles.text', tier: 'content' },
  { file: LOOK_COMMENTS_SHEET, styleRef: 'rowStyles.author', tier: 'utility' },
  { file: LOOK_COMMENTS_SHEET, styleRef: 'styles.headerTitle', tier: 'heading' },
  { file: LOOK_COMMENTS_SHEET, styleRef: 'styles.sortText', tier: 'utility' },
  { file: LOOK_COMMENTS_SHEET, styleRef: 'styles.menuTitle', tier: 'utility' },
];

/**
 * Extract the `<Text ...>` opening tag that encloses the usage at
 * `usageIndex`. Anchored at the usage (not a whole-file scan): a registered
 * usage always sits inside a Text opening tag, and everything between the
 * tag start and the usage is attribute syntax — so the depth scanner only
 * ever walks strings and expressions, never JSX text nodes with apostrophes.
 * `>` inside expressions (the premiumValue style compares
 * `premiumLastNavPct > 0`) is skipped because the scanner tracks (), [], {}.
 */
function enclosingTag(source: string, usageIndex: number): string {
  const tagStart = source.lastIndexOf('<Text', usageIndex);
  if (tagStart < 0) return '';
  let depth = 0;
  let quote: string | null = null;
  for (let i = tagStart + 1; i < source.length; i++) {
    const c = source[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '/' && source[i + 1] === '*') {
      const close = source.indexOf('*/', i + 2);
      if (close < 0) break;
      i = close + 1;
      continue;
    }
    if (c === '{' || c === '(' || c === '[') { depth++; continue; }
    if (c === '}' || c === ')' || c === ']') { depth--; continue; }
    if (c === '>' && depth === 0) return source.slice(tagStart, i + 1);
  }
  return '';
}

describe('dynamic-type ceiling — the published tiers', () => {
  it('carry the published values the sweep applied by role', () => {
    expect(MAX_FONT_SCALE.utility).toBe(1.3);
    expect(MAX_FONT_SCALE.heading).toBe(1.5);
    expect(MAX_FONT_SCALE.content).toBe(2);
    expect(MAX_FONT_SCALE.financial).toBe(2);
  });
});

describe('dynamic-type ceiling — swept files read the tier table', () => {
  it.each(SWEPT_FILES)('%s imports MAX_FONT_SCALE and names tiers, never literals', (rel) => {
    const source = src(rel);
    expect(source).toMatch(/import\s*\{[^}]*\bMAX_FONT_SCALE\b[^}]*\}\s*from\s*'\.\.\/\.\.\/theme\/typography\.v2'/);
    const caps = [...source.matchAll(/maxFontSizeMultiplier=\{([^}]*)\}/g)];
    // The sweep landed caps, so the register is non-empty by construction.
    expect(caps.length).toBeGreaterThan(0);
    for (const [, value] of caps) {
      expect(value.trim(), `maxFontSizeMultiplier={${value}} in ${rel}`).toMatch(/^MAX_FONT_SCALE\./);
    }
  });
});

describe('dynamic-type ceiling — dominant elements keep their tier', () => {
  for (const file of SWEPT_FILES) {
    it(`${file} — every registered dominant element carries its tier`, () => {
      const source = src(file);
      const locks = DOMINANT_CAPS.filter((lock) => lock.file === file);
      expect(locks.length).toBeGreaterThan(0);
      for (const lock of locks) {
        // Boundary guard: `styles.bidContextValue` must not swallow
        // `styles.bidContextValueSecondary`, `styles.markValue` not
        // `styles.markValueLabel`.
        const boundary = new RegExp(
          `${lock.styleRef.replace(/\./g, '\\.')}(?![A-Za-z0-9])`,
          'g',
        );
        let usages = 0;
        let match: RegExpExecArray | null;
        while ((match = boundary.exec(source)) !== null) {
          usages += 1;
          const tag = enclosingTag(source, match.index);
          expect(
            tag,
            `${lock.styleRef} in ${lock.file} could not be located in a <Text> tag`,
          ).not.toBe('');
          expect(
            tag,
            `${lock.styleRef} in ${lock.file} lost its ${lock.tier} ceiling`,
          ).toContain(`maxFontSizeMultiplier={MAX_FONT_SCALE.${lock.tier}}`);
          if (lock.mustReflow) {
            expect(
              tag,
              `${lock.styleRef} in ${lock.file} must reflow — no one-line truncation of the dominant value`,
            ).not.toMatch(/numberOfLines=\{1\}/);
          }
        }
        // The element must still exist — a deleted key would vacuously pass.
        expect(usages, `${lock.styleRef} usage in ${lock.file}`).toBeGreaterThan(0);
      }
    });
  }
});