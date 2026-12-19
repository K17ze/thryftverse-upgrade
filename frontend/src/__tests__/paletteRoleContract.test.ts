/**
 * The theme palette is a closed registry of semantic roles.
 *
 * EBAY-008 (2026-11-01 eBay pass) measured a two-layer discipline in
 * `generated/CoreColors.java`: primitive named-hue ladders → an 8-role
 * semantic layer that is the only API components use, with rungs added
 * where UI needs them rather than uniform 100–900 steps.
 *
 * Decision (wave-34, 2026-11-04), stated where the evidence was taken so it
 * can be re-examined, not just inherited:
 *
 *   This app already holds the half of that discipline that binds
 *   components: semantic roles are the only API (ThemeColors), one palette
 *   source (constants/colors.ts) is exempt from the design-lint's `colour`
 *   literal ceiling while every other file is capped, and status colours
 *   already expand non-uniformly per role (fill / subtle wash / readable
 *   text variant / border variant / on-fill ink) exactly the way eBay's
 *   ladders add blue650 or green300 "where UI needs them".
 *
 *   What it does NOT have, and deliberately does not invent here, is a
 *   primitive named-hue ladder: a `blue100…800` layer would have no
 *   consumer (components may not reference primitives — the role layer is
 *   the API), and an unreferenced layer is the seed of the sprawl this
 *   evidence actually warns about. If a future feature needs a true
 *   multi-rung product hue (promotions rails, category art), that ladder
 *   enters with its consumer, not as scaffolding.
 *
 * So the failure mode to gate is role sprawl: a new hex role added to the
 * theme without a family to live in. This file IS the registry — adding a
 * color role means adding it here with a reason, and removing one means
 * the register follows.
 *
 * Domain palettes (MARKET_COLORS, DIRECTION_COLORS, DEPTH_COLORS,
 * CHAT_THEME_CANVAS_COLORS in the palette source) are out of scope by
 * design: they are named after their domain, consumed as named exports,
 * never enter ThemeColors, and each carries its own measured notes.
 *
 * Sealed legacy scope (GAP-STD-02, closed 2026-11-14): three roles —
 * antiqueGold, bronze, bronzeSubtle — were marked `@deprecated` in three
 * places (this file's reason text, the palette source, the ThemeColors
 * interface) while eight live surfaces consumed them. A prohibition that
 * nothing measures is prose, and the prose was being contradicted daily.
 * Design.md `target-premium-tokens` already states the decision this file
 * now enforces: the accent programme is DEFERRED and "existing deprecated
 * antiqueGold/bronze consumers are legacy and must not be extended." So
 * the roles stay — deleting them would restyle every consumer from a
 * comment, which AGENTS.md §8 forbids — but their consumption is a closed,
 * measured set: `LEGACY_ACCENT_CONSUMERS` below names every product file
 * that reaches a sealed role and what the accent carries there, and the
 * walk test fails on a consumer that is not named and on a named consumer
 * that has gone. The register may only shrink; retiring one entry with a
 * render is how the accent actually retires, one surface at a time.
 *
 * The boundary this walk measures is the *role* boundary: reaching
 * `colors.<role>` or a role name as a colour string is consuming the theme.
 * Artwork colour is a different class, out of scope by the same rule as the
 * domain palettes above: a document stores its own hex (`layers.ts` defaults,
 * template payloads), a picker offers swatch values, a demo poster data file
 * paints its own grounds — none of that is a theme consumer, and the canvas
 * finish set is gated on its own terms by `creatorFinishPaletteContract.test.ts`,
 * which keeps these warm accents out of finishes by value. Two limits this
 * scan states rather than hides: a dynamic `colors[key]` lookup is visible
 * only through the type that admits the key (which is why removing an unused
 * member from such a union shrinks the accent's reach), and shorthand
 * destructure of a role out of the `colors` object is a pattern this app does
 * not use — if it ever appears, add the pattern before the use does.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const THEME_SRC = path.join(
  path.dirname(path.dirname(fileURLToPath(import.meta.url))),
  'theme', 'ThemeContext.tsx');

const interfaceMembers = (): string[] => {
  const source = readFileSync(THEME_SRC, 'utf8');
  const block = /export interface ThemeColors \{([\s\S]*?)\n\}/.exec(source);
  if (!block) throw new Error('ThemeColors interface not found — the registry has no source to mirror');
  return [...block[1].matchAll(/^\s{2}([a-z][a-zA-Z0-9]*):\s*string;/gm)].map((m) => m[1]);
};

/** Every role, grouped by the family it earns its place in. A role with no
 *  family does not enter the theme. */
const FAMILY_REGISTRY: { family: string; reason: string; roles: string[] }[] = [
  {
    family: 'neutralSurfaces',
    reason: 'canvas → card ladder; five non-uniform rungs on purpose (contrast-tuned per step, EBAY-008’s "extra rungs where UI needs them" in this app’s form).',
    roles: ['background', 'surface', 'surfaceAlt', 'surfaceRaised', 'surfaceElevated'],
  },
  {
    family: 'brandInk',
    reason: 'the brand fill and its pressed/subtle/border expansion — one ink, four states, no other brand-colored role without amending this family.',
    roles: ['brand', 'brandPressed', 'brandSubtle', 'brandBorder'],
  },
  {
    family: 'textRoles',
    reason: 'the four-step text hierarchy; contrast-gated in the a11y suite.',
    roles: ['textPrimary', 'textSecondary', 'textMuted', 'textInverse'],
  },
  {
    family: 'controlBoundaries',
    reason: 'WCAG 1.4.11 control outline and focus ring; `border`/`borderSubtle` are decorative hairlines and `borderInteractive`/`focusRing` carry the measured 3:1 bars (CO-7/CO-8).',
    roles: ['border', 'borderSubtle', 'borderInteractive', 'focusRing'],
  },
  {
    family: 'statusDanger',
    reason: 'danger expansion: fill, subtle wash, readable text variant, border variant, on-fill ink, scrim variant.',
    roles: ['danger', 'dangerSubtle', 'dangerText', 'dangerBorder', 'onDanger', 'scrimDanger'],
  },
  {
    family: 'statusSuccess',
    reason: 'success expansion: fill, wash, readable text variant, border variant, on-fill ink.',
    roles: ['success', 'successSubtle', 'successText', 'successBorder', 'onSuccess'],
  },
  {
    family: 'statusWarning',
    reason: 'warning expansion: fill, wash, readable text variant, border variant, on-fill ink, scrim variant.',
    roles: ['warning', 'warningSubtle', 'warningText', 'warningBorder', 'onWarning', 'scrimWarning'],
  },
  {
    family: 'statusGlyph',
    reason: 'rating-star ink: an icon-only role held to the 3:1 non-text bar; entered through the tokens audit (§8.1) because the value existed untyped.',
    roles: ['ratingStar'],
  },
  {
    family: 'financialDelta',
    reason: 'Co-Own financial truth: up/down fill, wash, border, and the delta scrim pair. Movement-only semantics (Design.md proposed-semantic).',
    roles: ['coownUp', 'coownDown', 'coownUpSubtle', 'coownDownSubtle', 'coownUpBorder', 'coownDownBorder', 'scrimDeltaPositive', 'scrimDeltaNegative'],
  },
  {
    family: 'productAccent',
    reason: 'contextual accents (social/discovery/commerceTrust with wash+border members). A new product hue enters here with its consumer or not at all.',
    roles: ['social', 'discovery', 'discoverySubtle', 'commerceTrust', 'commerceTrustSubtle', 'commerceTrustBorder'],
  },
  {
    family: 'dataviz',
    reason: 'the categorical chart palette (wave 91, Pinterest 14.43 dataviz cluster) — six contrast-checked hues for multi-series identity, entered as the published grammar ahead of any product consumer: today\'s charts are single-series (price/candle/depth/sparkline, analytics bar/line) or the allocation donut\'s deliberate neutral rank ramp (Design.md "allocation segments stay neutral"). Every rung is contrast-locked per theme by datavizPaletteContract.test.ts, and each sits in DEAD_THEME_ROLES below until a chart wires it — the dead register follows the wiring, and this family is where the rungs live when they do.',
    roles: ['dataviz1', 'dataviz2', 'dataviz3', 'dataviz4', 'dataviz5', 'dataviz6'],
  },
  {
    family: 'legacyPremiumAccent',
    reason: 'sealed runtime legacy of the proposed-luxury section. Design.md target-premium-tokens decides: the accent programme is DEFERRED and existing consumers "are legacy and must not be extended". The roles stay (deleting them from the theme would restyle every measured consumer from a comment) but their use is closed: every consumer is named in LEGACY_ACCENT_CONSUMERS below with what the accent carries on that surface, the walk test rejects an unnamed consumer, and the register only shrinks as render-backed passes retire members one at a time. A new use is only representable as a swap.',
    roles: ['bronze', 'bronzeSubtle', 'antiqueGold'],
  },
  {
    family: 'scrimText',
    reason: 'text guaranteed legible on media scrims (three-step scrim hierarchy); separate from textRoles because the substrate is photographic.',
    roles: ['scrimTextPrimary', 'scrimTextSecondary', 'scrimTextTertiary'],
  },
  {
    family: 'mediaOverlay',
    reason: 'chrome drawn over arbitrary media: text, muted text, scrim, scrim shadow, plain overlay.',
    roles: ['mediaOverlayText', 'mediaOverlayTextMuted', 'mediaOverlayScrim', 'mediaOverlayShadow', 'overlay'],
  },
  {
    family: 'surfaceChrome',
    reason: 'named chrome for specific containers (form field, list row + pressed row, tab bar, header plate, glass sheet, shadow color). Every member names a container, not a hue.',
    roles: ['input', 'inputText', 'row', 'rowPressed', 'tabBar', 'header', 'glassBg', 'glassBorder', 'shadow'],
  },
  {
    family: 'onBrandInk',
    reason: 'quiet ink drawn ON a brand-filled substrate: the "my-side" chat bubble needs muted meta text, a low-alpha wash for blocks inside it (reply quotes, document rows), and a hairline border — all keyed to the brand fill, not to the page. Without named roles these would be hand-typed rgba() in each row component and would not invert with the theme. Consumers: MessageBubble, VoiceMessageBubble, SkeletonChatLoader.',
    roles: ['onBrandMuted', 'onBrandSubtle', 'onBrandBorder'],
  },
];

const registered = FAMILY_REGISTRY.flatMap((entry) => entry.roles);

// ── The sealed legacy accent: the consumer set Design.md says must not grow ──

const sealedLegacyFamily = FAMILY_REGISTRY.find((entry) => entry.family === 'legacyPremiumAccent');
if (!sealedLegacyFamily) throw new Error('the sealed legacy family is missing from the registry');
const SEALED_LEGACY_ROLES = sealedLegacyFamily.roles;

/** Every product file that reaches a sealed role, with what the accent carries
 *  there. Added to this list only by arguing a consumer in AND a consumer out;
 *  removed when a render-backed pass moves a surface to the role layer — the
 *  register follows every removal. Paths are relative to `frontend/src`. */
const LEGACY_ACCENT_CONSUMERS: { file: string; reason: string }[] = [
  {
    file: 'components/Toast.tsx',
    reason: 'the info variant draws its border and glyph in the accent while success and error draw the status trios — the one severity mark this app signs with the brand note instead of a status colour. Candidate for the render-backed pass that decides what info severity looks like without it.',
  },
    {
    file: 'components/coown/syndicate/SyndicateStatusTag.tsx',
    reason: 'status semantics, not ornament: the funded states "Fully funded" and "Member cap reached" draw this dot while every other syndicate phase draws textMuted or coownUp. The warm dot is how a funded pool reads as funded.',
  },
  {
    file: 'components/coown/syndicate/SyndicatePoolsPanel.tsx',
    reason: 'the clock on a pool\'s lock note once the funding deadline passed — the same funded-pool semantics as SyndicateStatusTag, reached through the token-key colour path the icon gate accepts.',
  },
  {
    file: 'hooks/itemDetail/itemDetailDerived.ts',
    reason: 'the fourth rung of the condition scale (New → successText, Very good → commerceTrust, Good → warningText, Satisfactory → bronze). The hue carries a grade on a trust-bearing PDP row; recoloring it is a redesign of the ladder with a device, not a rename.',
  },
  {
    file: 'creator/surfaces/layersSheet/layersSheetShared.ts',
    reason: 'layer-kind identity in the layers sheet: product, countdown and time rows draw this mark while the other kinds take contextual roles. Creator chrome with its own colour taxonomy, registered rather than left as a silent exception to "creator surfaces use neutral tokens".',
  },
  {
    file: 'screens/PosterStoryActivityScreen.tsx',
    reason: 'peak-hour highlight in the activity analytics chart; base bars take brandSubtle. An analytics highlight, not a status claim. Migration candidate for a chart-role decision.',
  },
  {
    file: 'screens/AccessibilitySettingsScreen.tsx',
    reason: 'the high-contrast toggle\'s row icon — the weakest semantic claim in this register: an accent on a settings control that asks for none. First migration candidate on the next render-backed pass.',
  },
];

// ── Dead roles: registry members with zero measured consumers ──

/** Roles that exist in `ThemeColors` and the family registry but that no
 *  product file reaches. Measured 2026-11-17 by the two-path consumer walk
 *  below (`colors.<role>` member access plus role-name literals in
 *  color-prop position, 2,652 source files): every entry here had zero
 *  consumers on either path. The
 *  register exists so dead roles cannot accumulate silently — a role that
 *  loses its last consumer must be named here, and a named role that gains
 *  a consumer must leave. Entries are candidates for removal or revival,
 *  not deletions: removing a role is a theme-contract change argued on its
 *  own, and `bronzeSubtle` additionally sits inside the sealed legacy
 *  family, whose retirement is a family-level decision. Same stated limits
 *  as the sealed walk apply: dynamic `colors[key]` lookups are invisible
 *  here (IconColorRoleMap admits none of these roles), and the
 *  destructure/bracket patterns this app does not use would need adding
 *  before they could hide a consumer. */
const DEAD_THEME_ROLES: { role: string; note: string }[] = [
  {
    role: 'surfaceRaised',
    note: 'neutralSurfaces middle rung — the ladder runs background → surface → surfaceAlt → surfaceElevated everywhere; the raised step is declared but never drawn.',
  },
  {
    role: 'brandPressed',
    note: 'brandInk pressed state — populated from accent.brandPressed at theme build time but never read; press feedback goes through opacity and overlay instead.',
  },
  {
    role: 'focusRing',
    note: 'controlBoundaries WCAG 1.4.11 role carrying the measured 3:1 bar — zero consumers and no focus-visible styling exists in product source; native focus indication does not route through a theme role today.',
  },
  {
    role: 'commerceTrustBorder',
    note: 'productAccent border member — commerceTrust fill and subtle wash are consumed, the border rung never was.',
  },
  {
    role: 'mediaOverlayTextMuted',
    note: 'mediaOverlay muted-text rung — scrim text goes through the scrimText* hierarchy instead; this rung is declared but unreached.',
  },
  {
    role: 'row',
    note: 'surfaceChrome resting list-row fill — rowPressed has five consumers but the resting fill is never read; rows draw surface/surfaceAlt directly.',
  },
  {
    role: 'tabBar',
    note: 'surfaceChrome tab-bar plate — tab bars compose surface and border roles directly; the named plate is unreached.',
  },
  {
    role: 'bronzeSubtle',
    note: 'sealed legacyPremiumAccent member with zero consumers — dead inside a sealed family; its retirement belongs to the family decision, not a per-role swap.',
  },
  // The dataviz rungs are dead by intent, not by drift: the categorical
  // grammar was published ahead of its first multi-series consumer (wave
  // 91), contrast-locked by datavizPaletteContract.test.ts. Each entry
  // leaves this register the day a chart draws it — the register follows
  // the wiring in both directions.
  {
    role: 'dataviz1',
    note: 'dataviz rung 1 (teal, hue 171°) — published categorical grammar awaiting a multi-series chart; the allocation donut stays on its neutral rank ramp per Design.md, so no product surface draws it yet.',
  },
  {
    role: 'dataviz2',
    note: 'dataviz rung 2 (azure, hue 210°) — published categorical grammar awaiting a multi-series chart; contrast-locked per theme, unconsumed by design until a chart needs series identity.',
  },
  {
    role: 'dataviz3',
    note: 'dataviz rung 3 (violet, hue 262°) — published categorical grammar awaiting a multi-series chart; unconsumed by design, the dead register follows the first wiring.',
  },
  {
    role: 'dataviz4',
    note: 'dataviz rung 4 (rose, hue 343°) — published categorical grammar awaiting a multi-series chart; sits clear of the danger reds by hue, unconsumed until a chart draws it.',
  },
  {
    role: 'dataviz5',
    note: 'dataviz rung 5 (clay, hue 22°) — the palette\'s one warm earth tone; published grammar awaiting a multi-series chart, drawn below the status inks\' saturation so it never reads as caution.',
  },
  {
    role: 'dataviz6',
    note: 'dataviz rung 6 (olive, hue 68°) — published categorical grammar awaiting a multi-series chart; sits 74° from coownUp\'s mint so an olive series never reads as P&L movement.',
  },
];

const SRC_ROOT = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))));

// Declaration layers and test scaffolding declare names; they do not consume
// the theme. constants/colors.ts is the palette source itself — the same
// exemption the design-lint grants it.
const WALK_SKIP_DIRS = new Set(['node_modules', 'theme', '__tests__', '__mocks__']);
const WALK_SKIP_FILES = new Set(['constants/colors.ts']);

const walkSourceFiles = (dir: string, relativeTo = ''): string[] => {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = relativeTo ? `${relativeTo}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!WALK_SKIP_DIRS.has(entry.name)) found.push(...walkSourceFiles(path.join(dir, entry.name), rel));
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    if (WALK_SKIP_FILES.has(rel.replace(/\\/g, '/'))) continue;
    found.push(rel);
  }
  return found;
};

/** Strip comment text, keep string contents: the consumer patterns must see
 *  colour strings the code passes to props, and must not fire on prose that
 *  *explains* the accent (the same lesson wave 31 learned building the house
 *  glyph gate). Quote-aware, so a `https://` inside a string does not eat the
 *  rest of the line. */
const stripComments = (src: string): string => {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    if (ch === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? src.length : end + 2;
      out += '\n';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      out += ch;
      i += 1;
      while (i < src.length) {
        if (src[i] === '\\') {
          out += src[i] + (src[i + 1] ?? '');
          i += 2;
          continue;
        }
        if (src[i] === ch) {
          out += ch;
          i += 1;
          break;
        }
        out += src[i];
        i += 1;
      }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
};

// Property access on any theme-shaped object, or a role name written as a
// string (prop value, union member, indexed key). A bare `antiqueGold:`
// declaration is deliberately not a pattern here: declarations live in the
// palette source and the theme, and the role set itself is already closed by
// the interface-mirror test above.
const SEALED_ROLE_USE = /\.(antiqueGold|bronze|bronzeSubtle)\b|['"`](?:antiqueGold|bronze|bronzeSubtle)['"`]/;

const sealedRoleConsumers = (): string[] => {
  const hits = new Set<string>();
  for (const rel of walkSourceFiles(SRC_ROOT)) {
    const raw = readFileSync(path.join(SRC_ROOT, rel), 'utf8');
    if (!raw.includes('antiqueGold') && !raw.includes('bronze')) continue; // fast pre-filter; 'bronze' also covers 'bronzeSubtle'
    if (SEALED_ROLE_USE.test(stripComments(raw))) hits.add(rel);
  }
  return [...hits].sort();
};

/** Every ThemeColors member reached by `colors.<role>` in product source.
 *  `colors` is the only ThemeColors receiver in the app — `useAppTheme()`
 *  destructures to it, themed-style factories take it as a parameter, and
 *  `theme.colors.X` / `ctx.colors.X` paths still end in `colors.X`, which
 *  the `\bcolors\.` anchor matches. `theme.X` receivers elsewhere are
 *  ChartTheme and friends, not ThemeColors.
 *
 *  The second reach is the string-literal path: `AppIcon color="ratingStar"`,
 *  notification `accentKey: 'brand'`, status `colorKey: 'success'` — role
 *  names passed to props typed `keyof ThemeColors` and resolved through
 *  `colors[key]` inside the primitive. Literals are collected only as the
 *  VALUE of a prop whose name ends in `color`/`Color` or `Key` (the
 *  accentKey/colorKey family carries role names into `colors[key]` lookups;
 *  the end-anchor keeps style keys like `colorRow:` out), so
 *  `flexDirection: 'row'` sharing
 *  a line with `backgroundColor:` cannot register as consumption. A
 *  multi-line prop expression puts the literals on a line without the prop
 *  name and is missed — the measured app keeps these on one line; if that
 *  style appears, widen the pattern before trusting a dead verdict. */
const ROLE_MEMBER_ACCESS = /\bcolors\.([a-z][a-zA-Z0-9]*)\b/g;
const COLOR_PROP_VALUE = /\b(?:[a-zA-Z]*[Cc]olor|[a-zA-Z]*Key)\s*[:=]\s*(?:"([^"\n]*)"|'([^'\n]*)'|`([^`\n]*)`|\{([^}\n]*)\}|([^,\n}"'`][^,\n]*))/g;
const QUOTED_LITERAL = /['"`]([a-z][a-zA-Z0-9]*)['"`]/g;

const consumedColorRoles = (): Set<string> => {
  const roleNames = new Set(registered);
  const consumed = new Set<string>();
  for (const rel of walkSourceFiles(SRC_ROOT)) {
    const raw = readFileSync(path.join(SRC_ROOT, rel), 'utf8');
    if (!raw.includes('colors.') && !raw.includes('color')) continue; // fast pre-filter
    const code = stripComments(raw);
    for (const match of code.matchAll(ROLE_MEMBER_ACCESS)) {
      consumed.add(match[1]);
    }
    for (const prop of code.matchAll(COLOR_PROP_VALUE)) {
      const direct = prop[1] ?? prop[2] ?? prop[3];
      if (direct !== undefined && roleNames.has(direct)) consumed.add(direct);
      const expression = prop[4] ?? prop[5];
      if (expression === undefined) continue;
      for (const literal of expression.matchAll(QUOTED_LITERAL)) {
        if (roleNames.has(literal[1])) consumed.add(literal[1]);
      }
    }
  }
  return consumed;
};

describe('the theme palette is a closed role registry', () => {
  it('no role is registered twice', () => {
    expect(new Set(registered).size).toBe(registered.length);
  });

  it('the ThemeColors interface and the registry are the same set', () => {
    const members = interfaceMembers();
    const unregistered = members.filter((name) => !registered.includes(name));
    const orphanEntries = registered.filter((name) => !members.includes(name));
    expect(
      unregistered,
      `theme color roles without a documented family (add one deliberately, with its consumer): ${unregistered.join(', ')}`,
    ).toEqual([]);
    expect(
      orphanEntries,
      `registry lists roles the theme no longer has (the register follows removals): ${orphanEntries.join(', ')}`,
    ).toEqual([]);
  });

  it('every family states why it exists', () => {
    for (const entry of FAMILY_REGISTRY) {
      expect(entry.reason.length, `${entry.family} has no reason`).toBeGreaterThan(30);
      expect(entry.roles.length, `${entry.family} is empty`).toBeGreaterThan(0);
    }
  });
});

describe('the sealed legacy accents have one measured consumer set', () => {
  it('the sealed family is the same set the walk measures', () => {
    expect(SEALED_LEGACY_ROLES).toEqual(['bronze', 'bronzeSubtle', 'antiqueGold']);
  });

  it('every registered consumer states what the accent carries there', () => {
    const files = LEGACY_ACCENT_CONSUMERS.map((entry) => entry.file);
    expect(new Set(files).size, 'a consumer is listed twice').toBe(files.length);
    for (const entry of LEGACY_ACCENT_CONSUMERS) {
      expect(entry.reason.length, `${entry.file} is registered without a reason`).toBeGreaterThan(40);
      expect(entry.file, `${entry.file} must be a src-relative path`).toMatch(/^[a-z][^\\]*\.(ts|tsx)$/);
    }
  });

  it('measured consumers are exactly the register — nothing unnamed consumes a sealed role, and the register follows removals', () => {
    const measured = sealedRoleConsumers();
    const named = LEGACY_ACCENT_CONSUMERS.map((entry) => entry.file).sort();
    expect(
      measured.filter((file) => !named.includes(file)),
      `new consumers of a sealed legacy accent. Design.md target-premium-tokens: existing consumers are legacy and must not be extended — draw from the role layer, or name the consumer here with what the accent carries on it and the consumer it replaces: `,
    ).toEqual([]);
    expect(
      named.filter((file) => !measured.includes(file)),
      `registered consumers that no longer reach a sealed role — a surface has moved to the role layer; delete the entry, the register only shrinks forward: `,
    ).toEqual([]);
  }, 60_000);

  it('no icon colour role routes to a sealed accent', () => {
    const iconTokens = readFileSync(path.join(SRC_ROOT, 'theme', 'iconTokens.ts'), 'utf8');
    const block = /export const IconColorRoleMap = \{([\s\S]*?)\} as const/.exec(iconTokens);
    if (!block) throw new Error('IconColorRoleMap not found — the icon role layer has no source to check');
    const mappedRoles = [...block[1].matchAll(/:\s*'([a-zA-Z]+)'/g)].map((m) => m[1]);
    const sealed = mappedRoles.filter((role) => SEALED_LEGACY_ROLES.includes(role));
    expect(
      sealed,
      `icon colour roles routed to the sealed legacy accent (${sealed.join(', ')}) — an icon role is a new consumer wearing a different name; the accent programme is deferred`,
    ).toEqual([]);
  });
});

describe('dead theme roles are a closed, measured set', () => {
  it('the register names only real, distinct registry roles', () => {
    const names = DEAD_THEME_ROLES.map((entry) => entry.role);
    expect(new Set(names).size, 'a dead role is listed twice').toBe(names.length);
    const unknown = names.filter((role) => !registered.includes(role));
    expect(
      unknown,
      `dead-role register names roles the registry does not have (the register follows the theme): ${unknown.join(', ')}`,
    ).toEqual([]);
    for (const entry of DEAD_THEME_ROLES) {
      expect(entry.note.length, `${entry.role} is registered without a note`).toBeGreaterThan(40);
    }
  });

  it('every zero-consumer role is registered — dead roles cannot accumulate silently', () => {
    const consumed = consumedColorRoles();
    const dead = registered.filter((role) => !consumed.has(role));
    const named = DEAD_THEME_ROLES.map((entry) => entry.role);
    expect(
      dead.filter((role) => !named.includes(role)),
      `theme roles with zero measured consumers that are not in DEAD_THEME_ROLES — either give the role a consumer, remove it from the theme, or register it here with what it was meant to carry: `,
    ).toEqual([]);
  }, 60_000);

  it('every registered dead role still measures zero consumers — the register follows revival', () => {
    const consumed = consumedColorRoles();
    const revived = DEAD_THEME_ROLES.filter((entry) => consumed.has(entry.role)).map((entry) => entry.role);
    expect(
      revived,
      `dead-role register entries that now have consumers (${revived.join(', ')}) — a revived role leaves the register; delete the entry: `,
    ).toEqual([]);
  }, 60_000);
});
