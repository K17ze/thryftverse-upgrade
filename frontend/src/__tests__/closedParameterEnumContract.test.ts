/**
 * Closed parameter enums: elevation and aspect are built from published rungs,
 * not hand-rolled per surface.
 *
 * What the 2026-11-01 Vinted pass measured (VNT-012, VNT-037):
 *   - `com.vinted.views.params.Shadow` is a closed enum of token references —
 *     NONE/SMALL/MEDIUM/LIFTED resolving to 0/1/2/4dp dimens; no layout
 *     invents its own shadow composite.
 *   - `VintedAspectRatioLayout` reads its aspect attr into an `AspectRatio`
 *     enum; across 27 layout uses only three integer values ever appear.
 *     Aspect is never a free ratio string.
 *
 * This app has the same enums — `Elevation` (none/subtle/card/floating/dock/
 * modal) and `AspectRatio` (square/portrait/marketplace/portraitTall/landscape/
 * wide). The contract is that surfaces *name the rung* rather than writing
 * the numbers from memory: a drifted 8dp radius or a remembered `1.45` is the
 * seed of the drift DEP-059 catalogs when every surface shades its own.
 *
 * Deliberately out of scope, each for a stated reason:
 *   - textShadow* properties — a glyph-legibility grammar on arbitrary media
 *     (AGENTS.md), already its own token family (`GlyphShadow`);
 *   - shadows whose color is a semantic ink (brand glow on a selected poster
 *     thumb, brand halo on the refresh FAB, a halo behind the big heart glyph)
 *     — these carry brand/text colour, which no material elevation rung should;
 *   - `elevation` paired with the same `zIndex` — Android's stacking mechanism,
 *     not a drop shadow at all;
 *   - explicit zeros (`shadowOpacity: 0` in a reduced-motion fallback): no
 *     shadow is being declared, so there is no rung to name;
 *   - animated composites whose values are sums of motion values (the poster
 *     sticker grab shadow) — the number is not a constant to name.
 *
 * Wave-34 (2026-11-04, item 10): the drifted sites this found were adopted
 * onto published rungs — the auction runway card onto `Elevation.subtle`
 * (its Android elevation was already the subtle rung's), the create-auction
 * bottom dock onto the new named `dock` rung (floating's light aimed upward,
 * re-deciding its hand-rolled 8/8 pair), and 17 aspect literals that were
 * already exact published values onto their enum members. Five ad-hoc aspect
 * values remain, each registered below; they may only leave by being
 * re-decided onto a published rung or by publishing a named one.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { Elevation, AspectRatio } from '../theme/designTokens';

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const stripComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

const walk = (dir: string, out: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { walk(full, out); continue; }
    if (!/\.tsx$/.test(entry.name)) continue;
    out.push(full);
  }
  return out;
};

const surfaces: { file: string; source: string }[] = [];
for (const sub of ['components', 'screens']) {
  for (const full of walk(path.join(SRC, sub))) {
    surfaces.push({ file: path.relative(SRC, full).split(path.sep).join('/'), source: stripComments(readFileSync(full, 'utf8')) });
  }
}

describe('the elevation enum is the only source of drop-shadow geometry', () => {
  /** Sites the gate accepts, each with the reason it is accepted. */
  const REGISTER: { file: string; matches: number; reason: string }[] = [
    {
      file: 'components/commerce/CommerceMediaStage.tsx',
      matches: 3,
      reason: 'bigHeartIcon halo: a textPrimary-coloured halo behind a glyph on arbitrary media — a legibility device, not a material elevation composite (no neutral shadow colour, no Android counterpart).',
    },
    {
      file: 'components/RefreshIndicator.tsx',
      matches: 4,
      reason: 'refresh FAB glow: brand-coloured at 0.5 opacity — the brand glow is the affordance; no published neutral rung carries it.',
    },
    {
      file: 'screens/CreatePosterHighlightScreen.tsx',
      matches: 4,
      reason: 'selected poster-thumb glow: brand-coloured selection affordance (0.2 opacity), same category as the FAB glow.',
    },
    {
      file: 'components/poster/PosterStickerLayer.tsx',
      matches: 2,
      reason: 'sticker grab shadow: the composite is a sum of animated motion values (spawn + grab), re-computed per frame — there is no constant to name.',
    },
  ];

  const shadowLiteralPatterns = [
    /(?<!text)shadowOffset:\s*\{[^}]*-?\d/g,
    /(?<!text)shadowOpacity:\s*(?!0(?![.\d]))\d+(?:\.\d+)?/g,
    /(?<!text)shadowRadius:\s*\d/g,
  ];

  const countShadowLiterals = (source: string): number => {
    let count = 0;
    for (const pattern of shadowLiteralPatterns) {
      for (const match of source.matchAll(pattern)) void match, count += 1;
    }
    return count;
  };

  const countUnpairedElevations = (source: string): number => {
    const lines = source.split('\n');
    let count = 0;
    for (let i = 0; i < lines.length; i += 1) {
      const match = /(?<!text)elevation:\s*\d+/.exec(lines[i]);
      if (!match) continue;
      // `elevation` beside a `zIndex` in the same style entry is Android's
      // stacking mechanism (search ±3 lines), not a shadow. Wave-34 note:
      // the zIndex may now name its rung (ZIndex.*) — the mechanism is
      // positional, so the detector recognises both literal and named form.
      let paired = false;
      for (let j = Math.max(0, i - 3); j <= Math.min(lines.length - 1, i + 3); j += 1) {
        if (/zIndex:\s*(?:\d+|ZIndex\.[a-z][A-Za-z0-9]*)/.test(lines[j])) { paired = true; break; }
      }
      if (!paired) count += 1;
    }
    return count;
  };

  it('leaves no hand-rolled neutral shadow composite outside the register', () => {
    const offenders: string[] = [];
    for (const surface of surfaces) {
      const measured = countShadowLiterals(surface.source) + countUnpairedElevations(surface.source);
      const entry = REGISTER.find((candidate) => candidate.file === surface.file);
      if (entry) {
        expect(measured, `${surface.file}: expected ${entry.matches} registered shadow literal(s) (${entry.reason}), measured ${measured}`).toBe(entry.matches);
      } else if (measured > 0) {
        offenders.push(`${surface.file} writes ${measured} shadow literal(s) with no registered reason`);
      }
    }
    expect(offenders, `shadow composites must name an Elevation rung. Offenders: ${offenders.join('; ')}`).toEqual([]);
  });

  it('the wave-34 adoptions hold and the dock rung is floating aimed upward', () => {
    const runway = surfaces.find((s) => s.file === 'components/auction/AuctionRunwayCard.tsx');
    expect(runway, 'AuctionRunwayCard.tsx missing').toBeDefined();
    expect(runway!.source).toContain('...Elevation.subtle');
    expect(runway!.source).not.toContain('CARD_SHADOW_OFFSET');
    const create = surfaces.find((s) => s.file === 'screens/CreateAuctionScreen.tsx');
    expect(create, 'CreateAuctionScreen.tsx missing').toBeDefined();
    expect(create!.source).toContain('...Elevation.dock');
    // The rung exists and reuses floating's published light exactly — only the
    // offset direction differs, which is the point of the rung.
    expect(Elevation.dock.shadowOpacity).toBe(Elevation.floating.shadowOpacity);
    expect(Elevation.dock.shadowRadius).toBe(Elevation.floating.shadowRadius);
    expect(Elevation.dock.elevation).toBe(Elevation.floating.elevation);
    expect(Elevation.dock.shadowOffset.height).toBe(-Elevation.floating.shadowOffset.height);
  });
});

describe('aspect ratios name the published enum', () => {
  const published = new Set(Object.values(AspectRatio));

  /** Ad-hoc tile shapes that exist today, each awaiting a rung decision.
   *  This list only ever shrinks: a new ad-hoc ratio fails the contract. */
  const AD_HOC = [
    { file: 'components/chat/MarketplaceChatCard.tsx', value: '1.2' },
    { file: 'components/closet/CollectionSaveTile.tsx', value: '1.45' },
    { file: 'components/coown/CoOwnInstrumentCard.tsx', value: '1.04' },
    { file: 'components/profile/LookPreviewCard.tsx', value: '0.85' },
    { file: 'screens/GalleriaEditorialScreen.tsx', value: '16 / 10' },
  ];

  it('no style writes a value the aspect enum publishes as a bare number', () => {
    const offenders: string[] = [];
    const adHocFound: { file: string; value: string }[] = [];
    for (const surface of surfaces) {
      for (const match of surface.source.matchAll(/aspectRatio:\s*(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?)/g)) {
        const raw = match[1];
        const numeric = raw.includes('/')
          ? Number(raw.split('/')[0]) / Number(raw.split('/')[1])
          : Number(raw);
        if (published.has(numeric)) {
          offenders.push(`${surface.file} writes the published value ${raw} as a number instead of its AspectRatio member`);
        } else {
          adHocFound.push({ file: surface.file, value: raw.replace(/\s+/g, ' ') });
        }
      }
    }
    expect(offenders, `aspect enum values must be named: ${offenders.join('; ')}`).toEqual([]);
    // Compare by file basename + value so the register survives moves.
    const measuredSet = new Set(adHocFound.map((entry) => `${entry.file.split(/[\\/]/).pop()}=${entry.value}`));
    const expectedSet = new Set(AD_HOC.map((entry) => `${entry.file.split('/').pop()}=${entry.value}`));
    expect(
      [...measuredSet].sort(),
      `ad-hoc aspect values are registered and only shrink: measured ${[...measuredSet].sort().join('; ')}`,
    ).toEqual([...expectedSet].sort());
  });

  it('the enum carries the two ratios the listing cards render', () => {
    // The listing-card grammar is 4:5 editorial and 1:1 square; the enum is
    // what keeps every other surface from inventing neighbours (VNT-037).
    expect(AspectRatio.marketplace).toBe(4 / 5);
    expect(AspectRatio.square).toBe(1);
  });
});

describe('media-row dimensions name the ThumbSize ladder', () => {
  /**
   * Wave-34 item 10 (2026-11-04): the inbox commerce thumbnail and the feed
   * explanation sheet wrote the ladder's numbers (40, 64) from memory; both
   * now name the rungs. The remaining count is a measured baseline that may
   * only shrink — each site needs a real look before it is named, because a
   * 40×40 square may be a thumbnail, an avatar, or a control backplate, and
   * naming the wrong ladder would be worse than the number it replaces.
   */
  const THUMB_LITERAL_CEILING = 25;

  const ladderValues = [
    { literal: '40', member: 'dock' },
    { literal: '64', member: 'sm' },
    { literal: '72', member: 'md' },
    { literal: '80', member: 'lg' },
  ] as const;

  it('the two wave-34 adoptions hold', () => {
    const inbox = surfaces.find((s) => s.file === 'components/chat/InboxConversationRow.tsx');
    expect(inbox, 'InboxConversationRow.tsx missing').toBeDefined();
    expect(inbox!.source).toContain('ThumbSize.dock');
    const feed = surfaces.find((s) => s.file === 'components/algorithm/FeedExplanationSheet.tsx');
    expect(feed, 'FeedExplanationSheet.tsx missing').toBeDefined();
    expect(feed!.source).toContain('ThumbSize.sm');
  });

  it('keeps hand-typed ladder-value pairs at or below the measured ceiling', () => {
    let measured = 0;
    for (const surface of surfaces) {
      for (const entry of ladderValues) {
        const pattern = new RegExp(
          `width:\\s*${entry.literal}\\s*,(?:\\s*[\\r\\n]+\\s*)?height:\\s*${entry.literal}(?![\\d.])`,
          'g',
        );
        for (const match of surface.source.matchAll(pattern)) void match, measured += 1;
      }
    }
    expect(
      measured,
      `${measured} width/height pairs re-write a published ThumbSize rung as numbers (ceiling ${THUMB_LITERAL_CEILING}, drop only by naming each site's real role)`,
    ).toBeLessThanOrEqual(THUMB_LITERAL_CEILING);
  });
});
