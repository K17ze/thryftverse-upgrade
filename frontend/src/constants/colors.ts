// Thryftverse color tokens — single source of truth for all color values.
// ThemeContext.tsx imports DARK_COLORS/LIGHT_COLORS from this file and exposes
// them via useAppTheme().colors for React components. Non-component modules
// can import Colors directly from this file when hooks are unavailable.
// All WCAG-compliant values (textMuted, danger, success, warning) and semantic
// colors are defined here and consumed identically in both light and dark themes.

import { Appearance } from 'react-native';
import { getRuntimeAccentPreset, getAccentColors } from '../theme/accentPreference';

export type ThemeMode = 'dark' | 'light';

const THEME_OVERRIDE_GLOBAL_KEY = '__THRYFTVERSE_THEME_OVERRIDE__';

// ============================================================================
// CONSOLIDATED 5-CORE COLOR PALETTE
// Based on luxury e-commerce reference designs (Farfetch/SSENSE aesthetic)
// Principle: Restraint - use sparingly, let content breathe
// Values mirror theme/ThemeContext.tsx DARK_COLORS exactly.
// ============================================================================

export const DARK_COLORS = {
  // 1. BACKGROUND - Deep neutral
  background: '#0A0A0A',

  // 2. SURFACE - Slightly elevated (replaces `card`)
  surface: '#141414',
  // 2b. SURFACE ALT - More elevated tier (replaces `cardAlt`)
  surfaceAlt: '#1C1C1C',
  // 2c. SURFACE RAISED - Between surface and surfaceElevated (mirrors ThemeContext)
  surfaceRaised: '#1F1F1F',
  // 2d. SURFACE ELEVATED - Highest elevation tier (mirrors ThemeContext)
  surfaceElevated: '#242424',

  // 3. BRAND/PRIMARY - Warm off-white luxury accent (replaces gold)
  brand: '#F4F0E8',
  brandPressed: '#D8D0C3',
  // Subtle brand tint — selected states, active tabs, focused fields
  brandSubtle: 'rgba(244,240,232,0.08)',

  // 4. TEXT - Three levels of hierarchy + inverse for on-brand surfaces
  textPrimary: '#FFFFFF',
  textSecondary: '#A3A3A3',
  // WCAG 2.2 AA: 5.48:1 on surface #141414, 5.07:1 on surfaceAlt #1C1C1C,
  // 4.62:1 on surfaceElevated #242424 (was #888888 at 4.38:1 on elevated — failed AA)
  textMuted: '#8C8C8C',
  textInverse: '#000000',

  // 5. BORDERS - Subtle separators
  border: '#262626',
  // Canonical name (mirrors ThemeContext). borderLight kept as alias below.
  borderSubtle: '#1E1E1E',
  // Control outline — the 3:1 boundary WCAG 2.2 SC 1.4.11 requires when the
  // border *is* what identifies the control (input, outlined button,
  // checkbox, chip, focused field). `border`/`borderSubtle` are decorative
  // hairlines — 1.03–1.31:1 and 1.01–1.19:1 across the dark backdrops — and
  // must not be used as a control boundary. Measured against every dark
  // backdrop: 3.88 background, 3.61 surface, 3.41 rowPressed/input, 3.34
  // surfaceAlt, 3.23 surfaceRaised, 3.04 surfaceElevated — all ≥3:1.
  borderInteractive: '#6E6E6E',
  // Focus / selection ring — drawn at Stroke.emphasis (2pt) with a 2pt
  // offset around the focused or selected control. Near-maximal so it holds
  // on the lightest dark surface. Measured: 17.42 background, 16.21 surface,
  // 15.31 rowPressed, 14.99 surfaceAlt, 14.50 surfaceRaised, 13.66
  // surfaceElevated — all far above the 3:1 non-text bar (CO-8).
  focusRing: '#F4F0E8',

  // Status (minimal set) — WCAG-compliant, mirrors ThemeContext.
  // `danger`/`success`/`warning` are FILL + icon accents — on dark surfaces
  // they are too deep to read as text (danger ≈2:1, success ≈2.3:1 on
  // #141414 — fails WCAG AA). The `*Text` variants are the readable
  // foregrounds for status words/numbers on plain and subtle-tinted
  // surfaces (F08): dangerText ≈5.2:1, successText ≈7:1, warningText ≈7:1.
  danger: '#9b0202',
  dangerSubtle: 'rgba(155,2,2,0.10)',
  dangerText: '#EF6461',
  success: '#215634',
  successSubtle: 'rgba(33,86,52,0.10)',
  successText: '#4BB377',
  warning: '#D49454',
  warningSubtle: 'rgba(212,148,84,0.12)',
  warningText: '#D49454',
  ratingStar: '#D49454',
  // On-status foregrounds — the label ink for a status FILL (CO-1). No such
  // role existed, so sites borrowed `textInverse` (black in dark mode) or
  // `colors.background`: the destructive CTA label measured 2.40:1 and the
  // success CTA 2.45:1 on its own fill. `textInverse` inverts against
  // `brand`, never against a status fill, so the pair must be explicit.
  // Measured on the fill each one targets: onDanger #FFFFFF 8.74:1 on
  // #9b0202, onSuccess #FFFFFF 8.59:1 on #215634, onWarning #000000 8.16:1
  // on #D49454. Fills stay dark in both themes, so these values are
  // theme-stable (see the light table for its own numbers).
  onDanger: '#FFFFFF',
  onSuccess: '#FFFFFF',
  onWarning: '#000000',
  // On-brand ink alphas — the reduced-alpha siblings of `textInverse` for
  // content sitting ON the `brand` fill (outgoing chat bubbles, primary CTAs).
  // `textInverse` is the solid on-brand ink; these cover the meta text
  // (timestamps, tick glyphs), the faint control/chrome washes (play button,
  // speed pill, skeleton shimmer) and the hairline rules (reply quote,
  // document row) that live inside those bubbles. Mobile-local derived
  // tokens pending promotion into packages/tokens/tokens.json — the compiler
  // writes web/ output, which this palette mirror does not own. Alphas match
  // the call sites they replaced: muted ≈0.72 ink, subtle ≈0.15 ink,
  // border ≈0.5 ink.
  onBrandMuted: 'rgba(0,0,0,0.72)',
  onBrandSubtle: 'rgba(0,0,0,0.15)',
  onBrandBorder: 'rgba(0,0,0,0.5)',
  brandBorder: 'rgba(244,240,232,0.20)',
  warningBorder: 'rgba(212,148,84,0.25)',
  dangerBorder: 'rgba(155,2,2,0.20)',
  successBorder: 'rgba(33,86,52,0.20)',
  coownUpBorder: 'rgba(28,86,49,0.20)',
  coownDownBorder: 'rgba(95,22,22,0.20)',
  commerceTrustBorder: 'rgba(100,144,208,0.20)',

  // Co-Own financial truth — up/down movement only. Per Design.md
  // proposed-semantic: coown-up #1C5631, coown-down #5F1616.
  // Dark-theme financial text needs its own readable values. The deeper
  // hues remain reserved for light-theme text and subtle dark fills.
  coownUp: '#8ED1A7',
  coownDown: '#FF9B9B',
  coownUpSubtle: 'rgba(142,209,167,0.16)',
  coownDownSubtle: 'rgba(255,155,155,0.16)',

  // Semantic accent colors from Design.md proposed-semantic section.
  // Used for category icon badges and contextual accents — never decorative.
  // Dark values lifted for WCAG AA: these accents also render status text
  // (order status labels, notification action text, lifecycle step labels —
  // wave33 audit). social was #9A6B7A (4.17:1 on surface), discovery was
  // #B85566 (3.97:1), commerceTrust was #4A7AC4 (4.27:1) — all under 4.5.
  social: '#AC8290',        // 5.57:1 on surface, 4.69:1 on surfaceElevated
  discovery: '#CC7080',     // 5.44:1 on surface, 4.58:1 on surfaceElevated
  commerceTrust: '#6490D0', // 5.65:1 on surface, 4.76:1 on surfaceElevated
  commerceTrustSubtle: 'rgba(100,144,208,0.10)',
  discoverySubtle: 'rgba(204,112,128,0.12)',

  // Categorical dataviz palette (wave 91, Pinterest 14.43 dataviz cluster) —
  // 6 contrast-checked hues for multi-series charts, published as the grammar
  // and UNWIRED until a chart needs categorical identity: today's charts are
  // single-series (price/candle/depth/sparkline, analytics bar/line) or
  // deliberately neutral-ordinal (the allocation donut's rank ramp, per
  // Design.md "allocation segments stay neutral"). Every rung clears the 3:1
  // non-text floor (WCAG 1.4.11) against surface AND surfaceElevated with
  // margin; measured ratios live in packages/tokens/tokens.json. Semantic
  // separation is deliberate: olive sits 74° from coownUp's mint (never reads
  // as P&L), rose 38° from dangerText-family reds, and the warm rungs draw
  // below the status inks' saturation (clay s44 vs warningText s60).
  dataviz1: '#6FC9BC', // teal, hue 171° — 9.44:1 surface, 7.95:1 elevated
  dataviz2: '#7FB2E5', // azure, hue 210° — 8.25:1 surface, 6.95:1 elevated
  dataviz3: '#AC90DE', // violet, hue 262° — 6.84:1 surface, 5.76:1 elevated
  dataviz4: '#E08FA6', // rose, hue 343° — 7.59:1 surface, 6.39:1 elevated
  dataviz5: '#C68F6E', // clay, hue 22° — 6.63:1 surface, 5.58:1 elevated
  dataviz6: '#A9B464', // olive, hue 68° — 8.25:1 surface, 6.95:1 elevated
  // Sealed legacy premium accent (GAP-STD-02, 2026-11-14). Design.md
  // target-premium-tokens: the accent programme is DEFERRED — "existing
  // deprecated antiqueGold/bronze consumers are legacy and must not be
  // extended." The closed consumer set is measured by name in
  // __tests__/paletteRoleContract.test.ts and may only shrink; a new use is
  // only representable as a swap that first removes a registered consumer.
  bronzeSubtle: 'rgba(138,106,63,0.12)',

  // Sealed legacy premium accent from Design.md proposed-luxury — the same
  // closed set as above. It marks funded pools, the 'Satisfactory' condition
  // rung and the info-toast signature; it is not a status colour and no
  // surface outside the measured register may draw it.
  antiqueGold: '#C9A46A',
  /** Sealed legacy premium accent — closed measured consumer set, see paletteRoleContract. */
  bronze: '#8A6A3F',
  // Text over media scrims — always white regardless of theme
  scrimTextPrimary: '#FFFFFF',
  scrimTextSecondary: 'rgba(255,255,255,0.88)',
  // Subtle on-media CHROME (borders, tracks, grid rules, skeleton bars) —
  // not a body-text rung: 4.5:1 on a bright-image scrim would need ~0.92
  // alpha, collapsing the hierarchy into scrimTextSecondary. 0.60 sits at
  // ~3.2:1 on the worst-case composited scrim (was 0.40 at 2.28:1 — below
  // the 3:1 non-text bar). Legible text on scrims must use
  // scrimTextSecondary/scrimTextPrimary (wave33).
  scrimTextTertiary: 'rgba(255,255,255,0.60)',
  // On-media warning — theme-stable; ~4.6:1 against the worst case
  // (bright imagery under the 0.6 scrim). Theme warningText fails there.
  scrimWarning: '#FDE3BC',
  // On-media danger — ~4.8:1 against the same worst case.
  scrimDanger: '#FFE4E0',
  // Price/status deltas over media scrims — theme-stable like scrimWarning/
  // scrimDanger: pale hues that hold ≥4.5:1 on the worst-case composited
  // scrim (#666666 — 0.6 black over white imagery). The previous deep
  // market hues (#158d41 / #a22e2e, and #3a9d5e / #852a2a in light)
  // measured 1.2–1.7:1 there — illegible on bright media (wave33).
  scrimDeltaPositive: '#C4F0D4', // 4.58:1 worst-case, 16.8:1 on dark imagery
  scrimDeltaNegative: '#FFE0DA', // 4.63:1 worst-case, 16.9:1 on dark imagery

  // Media overlay — semantic tokens for text/shadows on top of images.
  // These express intent (media overlay) not mechanism (scrim). Always
  // white-on-dark-scrim in both themes — identical values in light/dark.
  mediaOverlayText: '#FFFFFF',
  // Secondary ink on media. 0.70 measured 3.76:1 on the very 0.6 scrim this
  // token exists for (worst case: 0.6 black over pure-white imagery →
  // #666666) — under the 4.5:1 text bar (CO-5). 0.85 measures 4.69:1 on
  // that same scrim. Body text on media must never sit below the 0.60 scrim
  // level (CO-6, Scrim.levels): 0.55 measures 3.94:1 and 0.45 measures
  // 2.89:1 for this token, so those stops are chrome-only.
  mediaOverlayTextMuted: 'rgba(255,255,255,0.85)',
  mediaOverlayScrim: 'rgba(0,0,0,0.6)',
  mediaOverlayShadow: 'rgba(0,0,0,0.6)',

  // Structural / utility colors (mirrors ThemeContext)
  overlay: 'rgba(0,0,0,0.66)',
  input: '#1A1A1A',
  inputText: '#FFFFFF',
  row: '#141414',
  rowPressed: '#1A1A1A',
  tabBar: '#0A0A0A',
  header: '#0A0A0A',
  shadow: '#000000',
  // @deprecated Glass/blur surface tokens — many external consumers remain.
  // Do not add new uses; use surfaceElevated + hairline per AGENTS.md §4.
  glassBg: 'rgba(255,255,255,0.04)',
  /** @deprecated Glass/blur border — use border (hairline) per AGENTS.md §4. */
  glassBorder: 'rgba(255,255,255,0.08)',

  // Outfit builder background swatches — muted darks for dark mode.
  // Restrained, authored palette: warm-charcoal neutrals and deep tonal
  // backdrops, never bright/saturated. Pairs with light-mode warm-paper set.
  outfitBackgrounds: [
    '#1A1A1A', // deep charcoal
    '#241F1A', // deep warm brown
    '#1E2226', // deep slate blue
    '#1B201C', // deep forest
    '#221E20', // deep taupe
    '#241E22', // deep plum
    '#26221C', // deep clay
    '#202020', // deep neutral grey
  ],
} as const;

export const LIGHT_COLORS = {
  // 1. BACKGROUND - Clean white
  background: '#FFFFFF',

  // 2. SURFACE - Light grey for cards (replaces `card`)
  surface: '#F5F5F5',
  // 2b. SURFACE ALT - More elevated tier (replaces `cardAlt`)
  surfaceAlt: '#EFEFEF',
  // 2c. SURFACE RAISED - Between surface and surfaceElevated (mirrors ThemeContext)
  // Monotonic: surface(245) < surfaceAlt(239=darker=recessed) | surfaceRaised(248) > surface(245) = raised
  surfaceRaised: '#F8F8F8',
  // 2d. SURFACE ELEVATED - Highest elevation tier (mirrors ThemeContext)
  surfaceElevated: '#FFFFFF',

  // 3. BRAND/PRIMARY - Dark neutral luxury accent (replaces gold)
  brand: '#111111',
  brandPressed: '#333333',
  // Subtle brand tint — selected states, active tabs, focused fields
  brandSubtle: 'rgba(17,17,17,0.06)',

  // 4. TEXT - Three levels of hierarchy + inverse for on-brand surfaces
  textPrimary: '#000000',
  // WCAG 2.2 AA: 6.42:1 on surface #F5F5F5, 6.09:1 on surfaceAlt #EFEFEF.
  // Was #666666 — 4 units from textMuted, i.e. a two-rung ladder with one
  // rung. Token source: packages/tokens/tokens.json text-secondary.light.
  textSecondary: '#595959',
  // WCAG 2.2 AA: 4.97:1 on surface #F5F5F5, 4.70:1 on surfaceAlt #EFEFEF,
  // 4.54:1 on rowPressed #EBEBEB (was #6C6C6C at 4.40:1 on rowPressed — failed AA)
  textMuted: '#6A6A6A',
  textInverse: '#FFFFFF',

  // 5. BORDERS - Subtle separators
  border: '#E5E5E5',
  // Canonical name (mirrors ThemeContext). borderLight kept as alias below.
  borderSubtle: '#F0F0F0',
  // Control outline — the 3:1 boundary WCAG 2.2 SC 1.4.11 requires when the
  // border *is* what identifies the control (input, outlined button,
  // checkbox, chip, focused field). `border`/`borderSubtle` are decorative
  // hairlines — 1.06–1.26:1 and 1.01–1.14:1 across the light backdrops — and
  // must not be used as a control boundary. Measured against every light
  // backdrop: 3.84 background/surfaceElevated/input, 3.62 surfaceRaised,
  // 3.52 surface, 3.34 surfaceAlt, 3.22 rowPressed.
  borderInteractive: '#828282',
  // Focus / selection ring — drawn at Stroke.emphasis (2pt) with a 2pt
  // offset around the focused or selected control. Measured: 18.88
  // background/surfaceElevated, 17.78 surfaceRaised, 17.32 surface, 16.42
  // surfaceAlt, 15.84 rowPressed — far above the 3:1 non-text bar (CO-8).
  focusRing: '#111111',

  // Status (minimal set) — WCAG-compliant, mirrors ThemeContext.
  // `danger`/`success`/`warning` are FILL + icon accents. `warning` at
  // ≈3.1:1 on surface #F5F5F5 fails AA for normal text — `warningText`
  // (≈5.3:1) is the readable foreground. `*Text` tokens exist in both
  // themes so call sites use one grammar (F08).
  danger: '#9b0202',
  dangerSubtle: 'rgba(155,2,2,0.08)',
  dangerText: '#9b0202',
  success: '#215634',
  successSubtle: 'rgba(33,86,52,0.08)',
  successText: '#215634',
  warning: '#C47A2E',
  warningSubtle: 'rgba(196,122,46,0.10)',
  warningText: '#8F5A10',
  ratingStar: '#C47A2E',
  // On-status foregrounds (CO-1) — see the dark table for the role contract.
  // Measured on the fill each one targets: onDanger #FFFFFF 8.74:1 on
  // #9b0202, onSuccess #FFFFFF 8.59:1 on #215634, onWarning #000000 6.17:1
  // on #C47A2E (white would be 3.40:1 — the current defect).
  onDanger: '#FFFFFF',
  onSuccess: '#FFFFFF',
  onWarning: '#000000',
  // On-brand ink alphas — see the dark table. `textInverse` here is white,
  // so the washes lighten the near-black `brand` bubble instead of darkening
  // the near-white one.
  onBrandMuted: 'rgba(255,255,255,0.72)',
  onBrandSubtle: 'rgba(255,255,255,0.15)',
  onBrandBorder: 'rgba(255,255,255,0.5)',
  brandBorder: 'rgba(17,17,17,0.16)',
  warningBorder: 'rgba(196,122,46,0.20)',
  dangerBorder: 'rgba(155,2,2,0.16)',
  successBorder: 'rgba(33,86,52,0.16)',
  coownUpBorder: 'rgba(28,86,49,0.16)',
  coownDownBorder: 'rgba(95,22,22,0.16)',
  commerceTrustBorder: 'rgba(6,72,154,0.16)',

  // Co-Own financial truth — up/down movement only.
  coownUp: '#1C5631',
  coownDown: '#5F1616',
  coownUpSubtle: 'rgba(28,86,49,0.10)',
  coownDownSubtle: 'rgba(95,22,22,0.10)',

  // Semantic accent colors — never decorative.
  social: '#6B3245',
  discovery: '#7B0E1E',
  commerceTrust: '#06489A',
  commerceTrustSubtle: 'rgba(6,72,154,0.08)',
  discoverySubtle: 'rgba(123,14,30,0.10)',

  // Categorical dataviz palette — light renderings (same 6 hues as the dark
  // table, darkened to hold the 3:1 non-text floor on light surfaces; the
  // full rationale and measured ratios live in the dark table and in
  // packages/tokens/tokens.json). Unconsumed until a multi-series chart needs
  // categorical identity — see the dark table's note.
  dataviz1: '#1E7A6D', // teal — 4.74:1 surface, 4.50:1 surface-alt
  dataviz2: '#2C6BAE', // azure — 5.04:1 surface, 4.78:1 surface-alt
  dataviz3: '#6A4E9E', // violet — 6.03:1 surface, 5.71:1 surface-alt
  dataviz4: '#AE4A66', // rose — 4.85:1 surface, 4.60:1 surface-alt
  dataviz5: '#8F5B40', // clay — 5.15:1 surface, 4.89:1 surface-alt
  dataviz6: '#5F6E2E', // olive — 5.13:1 surface, 4.86:1 surface-alt
  // Sealed legacy premium accent — closed consumer set measured in
  // __tests__/paletteRoleContract.test.ts; the register may only shrink.
  bronzeSubtle: 'rgba(138,106,63,0.10)',

  // Sealed legacy premium accent (see the dark table and paletteRoleContract).
  // Light rendering darkened to #8A6420 — #C9A46A measured 2.14:1 on
  // surface #F5F5F5, below even the 3:1 non-text bar for the icons,
  // status dots and chart accents that consume it (wave33).
  antiqueGold: '#8A6420',
  /** Sealed legacy premium accent — closed measured consumer set. */
  bronze: '#8A6A3F',
  // Text over media scrims — always white regardless of theme.
  // scrim tokens are theme-invariant — same values as the dark table
  // (see DARK_COLORS comments): tertiary is subtle chrome at ~3.2:1
  // worst-case, deltas are scrim-safe pale hues at ≥4.5:1 worst-case.
  scrimTextPrimary: '#FFFFFF',
  scrimTextSecondary: 'rgba(255,255,255,0.88)',
  scrimTextTertiary: 'rgba(255,255,255,0.60)',
  scrimWarning: '#FDE3BC',
  scrimDanger: '#FFE4E0',
  scrimDeltaPositive: '#C4F0D4',
  scrimDeltaNegative: '#FFE0DA',

  // Media overlay — semantic tokens for text/shadows on top of images.
  // These express intent (media overlay) not mechanism (scrim). Always
  // white-on-dark-scrim in both themes — identical values in light/dark.
  // mediaOverlayTextMuted is 0.85 (not 0.70) for the reason documented in
  // the dark table: 3.76:1 → 4.69:1 on the worst-case 0.6 scrim.
  mediaOverlayText: '#FFFFFF',
  mediaOverlayTextMuted: 'rgba(255,255,255,0.85)',
  mediaOverlayScrim: 'rgba(0,0,0,0.6)',
  mediaOverlayShadow: 'rgba(0,0,0,0.6)',

  // Structural / utility colors (mirrors ThemeContext)
  overlay: 'rgba(0,0,0,0.44)',
  input: '#FFFFFF',
  inputText: '#000000',
  row: '#F5F5F5',
  rowPressed: '#EBEBEB',
  tabBar: '#FFFFFF',
  header: '#FFFFFF',
  shadow: '#000000',
  // @deprecated Glass/blur surface tokens — many external consumers remain.
  // Do not add new uses; use surfaceElevated + hairline per AGENTS.md §4.
  glassBg: 'rgba(0,0,0,0.04)',
  /** @deprecated Glass/blur border — use border (hairline) per AGENTS.md §4. */
  glassBorder: 'rgba(0,0,0,0.08)',

  // Outfit builder background swatches — warm-paper neutrals for light mode.
  // Pinterest-paper aesthetic: muted neutrals, warm greys, soft pastels.
  // Restrained, authored palette — not a rainbow. Pairs with dark-mode set.
  outfitBackgrounds: [
    '#F5F1EA', // warm off-white (paper)
    '#EDE6DA', // warm cream
    '#E2D9CB', // light taupe
    '#D4C9BE', // clay
    '#CDD4DE', // dusty blue
    '#D4D8CC', // soft sage
    '#E0D2D0', // muted rose
    '#D8D0E1', // soft lavender
  ],
} as const;

// Two colour roles are deliberately theme-independent, so they are named
// constants here instead of palette entries: a theme that flipped either one
// would break the thing it exists to keep legible.
//
// - Initials on a seeded avatar fill. AVATAR_PALETTE in theme/designTokens.ts
//   is curated so every fill holds at least 4.5:1 against white initials
//   (measured minimum 5.02:1 on #B45309; the palette's own claim was ≥3:1
//   until 3 of 8 fills missed even that bar at 2.03–2.77:1). A theme-flipped
//   foreground (textInverse is black in dark mode) fails that bar on the same
//   fills, so the foreground and the palette it is paired with are kept in
//   theme-neutral modules rather than repeated at each avatar call site.
export const AVATAR_INITIALS_TEXT = '#FFFFFF';

// - A video or poster letterbox stage. Platform players present video on black
//   in both themes; a themed stage would read as a coloured frame around the
//   clip. Named here so components do not carry their own '#000'.
export const MEDIA_STAGE_SURFACE = '#000000';

// - The control and loading foreground on that stage. It pairs with
//   MEDIA_STAGE_SURFACE as a fixed pair: a theme-flipped foreground (a
//   textInverse-style token is black in dark mode) would put a black spinner
//   on a black stage. Text drawn over media under a scrim is a different role
//   and uses the mediaOverlay*/scrim* tokens instead.
export const MEDIA_STAGE_FOREGROUND = '#FFFFFF';

// - A scannable drop-off / tracking QR code. Carrier scanners read pure black
//   modules on a pure white quiet zone; a themed plate (dark mode flips
//   surfaces) would invert the code and break scanning. Fixed pair, named here
//   so the SVG fills and the plate do not each carry their own literal.
export const QR_CODE_BACKGROUND = '#FFFFFF';
export const QR_CODE_FOREGROUND = '#000000';

// - Flat scrims over support-evidence media tiles. They darken the thumbnail so
//   the upload-state spinner / retry glyph stays legible over any image. This
//   is the media-overlay role (same family as the Scrim gradients), not a theme
//   surface; the failed state is a touch heavier to pull focus to the retry.
export const EVIDENCE_TILE_SCRIM = 'rgba(0,0,0,0.45)';
export const EVIDENCE_TILE_SCRIM_FAILED = 'rgba(0,0,0,0.55)';

// Per-conversation chat canvases. A user picks one of these in a conversation
// and the backend stores the choice, so the names are a wire contract and the
// tints are design-system data — both live here so a theme cannot be offered
// without a colour, and cannot be coloured without being a valid choice. The
// tints are deliberately restrained: they hold message contrast in both
// application themes, which is why they are not derived from the app palette.
export const CHAT_CANVAS_THEMES = ['Emerald', 'Midnight', 'Sunset', 'Lavender', 'Cobalt'] as const;
export type ChatCanvasTheme = (typeof CHAT_CANVAS_THEMES)[number];

export const CHAT_THEME_CANVAS_COLORS: Record<ChatCanvasTheme, { light: string; dark: string }> = {
  Emerald: { light: '#F0F7F3', dark: '#111C17' },
  Midnight: { light: '#EDF1F7', dark: '#111722' },
  Sunset: { light: '#FCF2EB', dark: '#241912' },
  Lavender: { light: '#F5F0FA', dark: '#1D1626' },
  Cobalt: { light: '#EFF4FD', dark: '#121C2C' },
};

// ============================================================================
// USAGE GUIDELINES (simplified from previous complex rules)
// ============================================================================
// - background: Screen backgrounds only
// - surface: Cards, sheets, elevated content
// - brand: Primary CTAs only (buy buttons, main actions)
// - textPrimary: Headlines, body text, important labels
// - textSecondary: Subtitles, metadata, captions
// - textMuted: Placeholders, disabled states, hints
// - border: Subtle dividers (0.5-1px)
// - danger: Errors, destructive actions
// - success: Confirmations, positive states
//
// REMOVED (to reduce visual noise):
// - Multiple card variants (cardAlt, cardElevated, etc.)
// - accent, accentPress (replaced with brand only)
// - accentGold, accentGoldPress, accentGoldMuted (consolidated)
// - Multiple border variants
// - Overlay colors (use opacity on backgrounds instead)
// - Tab bar specific colors (use text hierarchy)
// - sold, star colors (use text or brand)
//
// KEPT (deprecated, many external consumers remain — do not add new uses):
// - glassBg, glassBorder (glass/blur surface colors — use surfaceElevated + hairline)
// - antiqueGold, bronze, bronzeSubtle (premium accents — use neutral tokens)

type ThemeColors = {
  [Key in keyof typeof DARK_COLORS]: typeof DARK_COLORS[Key] extends string
    ? string
    : readonly string[];
};

// Backward-compatibility alias: `borderLight` was the legacy field name for
// what ThemeContext calls `borderSubtle`. We keep `borderLight` accessible on
// `Colors` so the 22 existing import sites continue to type-check, while
// `borderSubtle` is the canonical name mirroring ThemeContext.
type CompatThemeColors = ThemeColors & { borderLight: string };

function resolveActiveTheme(): ThemeMode {
  const runtimeThemeOverride = (globalThis as Record<string, unknown>)[THEME_OVERRIDE_GLOBAL_KEY] as
    | ThemeMode
    | null
    | undefined;

  if (runtimeThemeOverride === 'light' || runtimeThemeOverride === 'dark') {
    return runtimeThemeOverride;
  }

  return Appearance.getColorScheme() === 'light' ? 'light' : 'dark';
}

function buildColors(mode: ThemeMode): CompatThemeColors {
  const base = mode === 'light' ? LIGHT_COLORS : DARK_COLORS;
  const isDark = mode === 'dark';
  const accent = getAccentColors(getRuntimeAccentPreset(), isDark);
  return {
    ...base,
    brand: accent.brand,
    brandPressed: accent.brandPressed,
    brandSubtle: accent.brandSubtle,
    brandBorder: accent.brandBorder,
    borderLight: base.borderSubtle,
  };
}

export let ActiveTheme: ThemeMode = resolveActiveTheme();
export let Colors: CompatThemeColors = buildColors(ActiveTheme);
Object.freeze(ActiveTheme);
Object.freeze(Colors);

export function refreshThemeFromRuntime(): ThemeMode {
  ActiveTheme = resolveActiveTheme();
  Colors = buildColors(ActiveTheme);
  Object.freeze(ActiveTheme);
  Object.freeze(Colors);
  return ActiveTheme;
}

// ============================================================================
// EXCHANGE SEMANTIC COLOURS — Co-Own market microstructure
// Dark luxury shades only — no light, bright, or saturated hues.
// These are standalone exports, not part of ThemeColors interface.
// States are distinguishable by shape + label + dot, not colour alone.
// ============================================================================

/** The venue session is defined once, in the market model. Re-exported here
 *  because the exchange colour table is keyed by it; a second copy of the
 *  union in this file was a third place the five modes could drift. */
export type { CoOwnMarketMode } from '../data/coOwnModels';
import type { CoOwnMarketMode } from '../data/coOwnModels';

export const MARKET_COLORS = {
  // Continuous trading — deep navy. Calm, authoritative, "live but quiet".
  continuous: {
    dot: '#1B2845',
    ink: 'transparent',
    shape: 'circle' as const,
  },
  // Call auction — taupe. Warm but muted, distinct from warning cream.
  auction: {
    dot: '#6B5D4F',
    ink: '#6B5D4F22',
    shape: 'diamond' as const,
  },
  // Halted — cherry red. Dark, serious, not alarm red.
  halted: {
    dot: '#6B1A1A',
    ink: '#6B1A1A22',
    shape: 'circle' as const,
  },
  // Closed / outside session — neutral muted (matches textMuted).
  closed: {
    dot: '#666666',
    ink: 'transparent',
    shape: 'circle' as const,
  },
  // RFQ — deep plum. Distinct from navy continuous, still dark and luxury.
  rfq: {
    dot: '#3D2B3D',
    ink: '#3D2B3D22',
    shape: 'diamond' as const,
  },
} as const;

// Direction semantics — derived from existing success/danger hue family.
// Always paired with ▲ / ▼ / − glyph and sign — never colour alone.
// Consumed ONLY by CoOwnCandleChart (candle/wick strokes, body + volume
// fills) — numeric direction TEXT resolves through the themed
// coownUp/coownDown/textMuted tokens in CoOwnNumericText. This table is a
// single theme-invariant set, so each value is tuned to clear the 3:1
// non-text bar on BOTH themes' surfaces (was #1A6B3A/#8B2020/#A3A3A3 at
// 1.97–3.02:1 depending on theme/surface — wave33). Fills are 9% tints
// of the same hue.
export const DIRECTION_COLORS = {
  up: '#2F7F4A',      // 3.73:1 dark surface / 4.53:1 light surface
  upFill: '#2F7F4A18',
  down: '#B04A44',    // 3.43:1 dark surface / 4.93:1 light surface
  downFill: '#B04A4418',
  flat: '#888888',    // 5.20:1 dark surface / 3.25:1 light surface
} as const;

// Depth-bar semantics — same direction hues at lower alpha.
// Read as structure, not decoration.
export const DEPTH_COLORS = {
  bidBar: '#1A6B3A18',
  askBar: '#8B202018',
  bidBarEdge: '#1A6B3A30',
  askBarEdge: '#8B202030',
} as const;
