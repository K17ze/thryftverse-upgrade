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
 */
import { readFileSync } from 'node:fs';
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
    reason: 'canvas → card ladder; five non-uniform rungs on purpose (contrast-tuned per step, EBAY-008\u2019s "extra rungs where UI needs them" in this app\u2019s form).',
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
    reason: 'contextual accents (social/discovery/commerceTrust with wash+border members) and the legacy premium accents (bronze, antiqueGold — @deprecated, no new uses). A new product hue enters here with its consumer or not at all.',
    roles: ['social', 'discovery', 'discoverySubtle', 'commerceTrust', 'commerceTrustSubtle', 'commerceTrustBorder', 'bronze', 'bronzeSubtle', 'antiqueGold'],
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
