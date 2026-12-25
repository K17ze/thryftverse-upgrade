/**
 * Iconography Design Tokens — Thryftverse Flagship Visual System
 *
 * Authored in accordance with 2026 mobile design system benchmarks
 * (Apple SF Symbols 6, Google Material Symbols 2026, Linear, Cash App, SSENSE)
 * and the Anti-AI design charter (AGENTS.md §4 & Design.md).
 *
 * Core Principles:
 * 1. Optical Size Bands: Strictly normalized optical scales (micro to display).
 * 2. State Grammar: Outline by default; filled strictly for active/selected state.
 * 3. Hit Target Decoupling: 44pt minimum touch targets without artificial grey boxes.
 * 4. Optical Center Compensation: Centroid offset correction for asymmetrical glyphs.
 */

import type { ThemeColors } from './ThemeContext';

export type IoniconsGlyphName = string;

// ============================================================================
// SEMANTIC ICON COLOR ROLES
// ============================================================================
/**
 * THE CLOSED SET OF ICON COLOR ROLES.
 *
 * Pinterest Gestalt's icon DisplayState (`zx1.q`) carries the color not as a
 * value but as `zx1.p` — a sealed hierarchy of semantic roles that each resolve
 * a color *resource* at render time: BRAND, DARK, DEFAULT, DISABLED, ERROR,
 * INFO, INVERSE, LIGHT, RECOMMENDATION, SUBTLE, SUCCESS, VERIFIED_MERCHANT,
 * VERIFIED_PINNER, WARNING — plus one escape hatch, `CUSTOM(color,
 * justification)`, whose constructor throws unless the caller supplies a
 * non-blank written justification (zx1/b.java). A raw color is therefore a
 * statement that has to defend itself; a role is the default.
 *
 * This layer is the same move for `AppIcon`/`AppGlyph`/`AppIconButton`: the
 * `colorRole` prop names intent, `color` remains the justified escape hatch.
 * Every role resolves to an existing `ThemeColors` key — this table introduces
 * no new palette entries and each mapping is documented with the role it
 * stands in for. (`ThemeColors` is imported type-only: this file stays
 * dependency-free at runtime, and `designTokens.ts` already depends on it.)
 */
export type IconColorRole =
  /** Resting ink — the default glyph color. Gestalt DEFAULT → `textPrimary`. */
  | 'default'
  /** Secondary ink — quieter glyphs beside stronger content. Gestalt SUBTLE → `textSecondary`. */
  | 'subtle'
  /** Non-interactive/disabled ink. Gestalt DISABLED → `textMuted`. */
  | 'disabled'
  /** Ink printed on a filled surface of the base color. Gestalt INVERSE → `textInverse`. */
  | 'inverse'
  /** Brand accent. Gestalt BRAND (`comp_icon_color_primary`) → `brand`. */
  | 'brand'
  /** Destructive / error state. Gestalt ERROR → `danger`. */
  | 'danger'
  /** Caution. Gestalt WARNING → `warning`. */
  | 'warning'
  /** Positive confirmation. Gestalt SUCCESS → `success`. */
  | 'success'
  /** Informational accent — no dedicated info token exists, so the app's
   *  accent carries it. Gestalt INFO → `brand`. */
  | 'info'
  /** Contextual recommendation accent. Gestalt RECOMMENDATION → `discovery`. */
  | 'recommendation'
  /** Trust marks (verified seals, provenance). Gestalt VERIFIED_* → `commerceTrust`. */
  | 'verified'
  /** Always-light glyph over media scrims — theme-stable in both modes.
   *  Gestalt LIGHT → `scrimTextPrimary`. */
  | 'scrim'
  /** Secondary always-light glyph over media scrims.
   *  Gestalt LIGHT (secondary) → `scrimTextSecondary`. */
  | 'scrimMuted';

/**
 * Role → `ThemeColors` key. Single source of truth; `IconColorRole` is derived
 * from its keys, so a role can never exist without a mapping.
 */
export const IconColorRoleMap = {
  default: 'textPrimary',
  subtle: 'textSecondary',
  disabled: 'textMuted',
  inverse: 'textInverse',
  brand: 'brand',
  danger: 'danger',
  warning: 'warning',
  success: 'success',
  info: 'brand',
  recommendation: 'discovery',
  verified: 'commerceTrust',
  scrim: 'scrimTextPrimary',
  scrimMuted: 'scrimTextSecondary',
} as const satisfies Record<IconColorRole, keyof ThemeColors>;

/** Every declared role, for audit tooling and tests. */
export const ICON_COLOR_ROLES = Object.freeze(Object.keys(IconColorRoleMap) as IconColorRole[]);

// ============================================================================
// OPTICAL SIZE SCALE
// ============================================================================
/**
 * THE ONE ICON SIZE SCALE.
 *
 * Every glyph size in the app is named here, and only here. Two other files
 * used to publish glyph sizes under their own names — `Control.icon` /
 * `Control.iconCompact` in `designTokens.ts`, and `IconGrammar.standard` /
 * `metadata` / `badge` / `hero` in the same file. The numbers agreed with
 * these ones; the *ownership* did not, so nothing kept them aligned, and a
 * call site that wanted 18pt or 22pt could not name it in this scale at all
 * and wrote the literal instead. Measured consequence (`npm run check:icons`,
 * 2026-10-18, 2,258 glyph usages): 25 distinct numeric sizes, of which 18pt
 * appears 157 times and 22pt 67 times — the two sizes this scale did not
 * offer and the other two files did.
 *
 * `compact` and `standard` are therefore not new sizes. They are the sizes
 * `Control.iconCompact` (18) and `Control.icon` / `IconGrammar.standard` (22)
 * already publish, given their real role — a glyph inside a compact control,
 * and a standard navigation/action glyph — in the scale that owns them.
 * `designTokens.ts` now aliases them to this table; the contract test
 * `iconLadderContract.test.ts` fails if a numeric glyph size ever appears
 * inside an Icon element again.
 *
 * Reference practice: the four REA'd APKs reference dimensions by name rather
 * than writing numbers per widget (`.flagship/oct13-rea/digest-*.md`,
 * `docs/flagship-elevation/REA-SURFACE-GEOMETRY-2026-10.md`), and the
 * reference glyph systems ship more than one small size with stated roles
 * (eBay's `xo_uxcomp_loadable_icon` and `xo_uxcomp_loadable_icon_small` are
 * the same primitive at two sizes, not two primitives).
 */
export const IconSize = {
  /** 12pt - Micro inline tags, subtle timestamps, tiny indicators. Not a status
   *  glyph size: see ICON_STATUS_MIN_SIZE. */
  micro: 12,
  /** 14pt - Compact chip icons, table metadata, item counters. Not a status glyph
   *  size, and barely a size the references author at all: 43 of the 7 236 vector
   *  drawables whose size this instrument could read — 7 294 vectors found across
   *  eight extracted APKs — and one of 156 status nouns
   *  (.flagship/scripts/reference-vector-weights.mjs, measured 2026-11-15). Their
   *  small steps are 12, 16, 20 and 24; this rung is ours, not theirs. */
  xs: 14,
  /** 16pt - Form helper icons, compact list badges, input prefixes. Also the first
   *  size a status glyph may be drawn at — see ICON_STATUS_MIN_SIZE. */
  sm: 16,
  /** 18pt - The glyph inside a compact control, and the affordance glyph on a
   *  detail row (chevron, disclosure, open). Named here so the row grammar has
   *  one answer; `Control.iconCompact` is an alias of this value. */
  compact: 18,
  /** 20pt - Standard list row icons, secondary buttons, form inputs */
  md: 20,
  /** 22pt - Standard navigation/action glyph. Alias target of `Control.icon`
   *  and `IconGrammar.standard`. A step above `md`, not a synonym for `lg`. */
  standard: 22,
  /** 24pt - Navigation bars, primary action buttons, tab bar items */
  lg: 24,
  /** 28pt - Bottom sheets, prominent tool controls */
  xl: 28,
  /** 32pt - Empty states, verification prompts, modal headers */
  hero: 32,
  /** 40pt - The large state glyph: offline/empty/error iconography that
   *  dominates a state canvas without becoming a banner. Measured demand:
   *  eight call sites wrote `size={40}` for exactly that job (offline cloud,
   *  image placeholder, person silhouette) with no band to name it, and 40dp
   *  is a heavily used value in all four reference tables (Depop x22, eBay
   *  x32, Pinterest x39, Snapchat x76). Midpoint of hero(32) and display(48). */
  xxl: 40,
  /** 48pt - Feature banners, success celebration states */
  display: 48,
} as const;

/**
 * The smallest size a status glyph may be drawn at: a mark whose whole meaning is a
 * claim — verified, protected, covered — rather than a picture of a thing. The
 * evidence is measured, in this product's units (points = dp):
 *
 *   - The eight reference apps, read out of their own compiled vector drawables
 *     (.flagship/scripts/reference-vector-weights.mjs, 7 294 vector drawables found,
 *     7 236 with a readable size, 156 status nouns, 2026-11-15): 21–24dp 77,
 *     above 24dp 38, 16dp 25, 18–20dp 7,
 *     12dp 4, 14dp 1, under 12dp 4. Status marks are not drawn small.
 *   - This product's three authored glyph families agree to 0.02pt only from 16pt
 *     upward; at 12pt they draw 1.00pt, 1.05pt and 1.25pt — a 25% spread.
 *   - The house layer cannot honour its own 1.35pt floor below ~15.4pt, because its
 *     2.1-unit ceiling binds first (components/common/HouseGlyphs.tsx). At 16pt it
 *     draws 2.03 units = 8.45% of the box — and 8.33% of a glyph's own grid is the
 *     most common weight the references stroke with where a weight is readable at all
 *     (155 occurrences, and the most common among their status nouns). Whether they
 *     draw trust marks filled or outlined is not settled by that instrument; see the
 *     limit stated in components/common/HouseGlyphs.tsx.
 *
 * Enforced by AppIcon for the nouns HOUSE_STATUS_NOUNS names and for the status requests
 * STATUS_REQUEST_NAMES names below: a claim is held to the floor whether the drawing is ours or
 * borrowed. It is not a floor for
 * metadata glyphs — micro and xs remain legitimate for timestamps, counters and
 * chips, which is what the charter's 14–18pt band is about.
 */
export const ICON_STATUS_MIN_SIZE = IconSize.sm;

/**
 * Which requests carry a status claim, whether or not this product drew the glyph.
 *
 * `HOUSE_STATUS_NOUNS` (components/common/HouseGlyphs.tsx) names nouns this product *draws*.
 * The house layer deliberately draws no universal idea — `__tests__/houseNounGlyphs.test.tsx`
 * asserts it: forward, back, info, warning, alert, close, lock, check must not be drawn there,
 * because "drawing any of them here would be the same mistake as borrowing them".
 *
 * That is right about drawing and it was wrong about the standard. Measured across 3 121 source
 * files (.flagship/scripts/house-noun-gaps.mjs), 269 usages of state-bearing chrome — the offline
 * cloud, the alert circle, the confirm check — are asked for as raw platform names, and AppIcon
 * resolved `askedFor` only from a concept or a house noun, so `isStatusNoun` was false for every
 * one of them by construction: the size floor could not reach a state claim it did not draw.
 *
 * This list names the *requests*. Their drawing stays with the shared family; the app's own legibility
 * rule reaches them anyway. It is not a general metadata list: timestamps, counters and chips keep
 * their micro and xs sizes.
 */
export const STATUS_REQUEST_NAMES: readonly string[] = Object.freeze([
  'offline', 'cloud-offline', 'cloud-offline-outline',
  'alert', 'alert-circle', 'alert-circle-outline', 'warning', 'warning-outline',
  'info', 'information', 'information-outline',
  'success', 'check', 'checkmark', 'checkmark-circle', 'checkmark-circle-outline',
  'checkmark-done', 'checkmark-done-outline',
] as const);

/** Is this requested glyph name a status claim? Names only; a name built from a variable is not a claim this can read. */
export function isStatusRequestName(value: unknown): boolean {
  return typeof value === 'string' && (STATUS_REQUEST_NAMES as readonly string[]).includes(value);
}

export type IconSizeKey =
  | 'micro'
  | 'xs'
  | 'sm'
  | 'compact'
  | 'md'
  | 'standard'
  | 'lg'
  | 'xl'
  | 'hero'
  | 'xxl'
  | 'display';

// ============================================================================
// TOUCH TARGETS (Decoupled from visible glyph geometry)
// ============================================================================
export const IconHitTarget = {
  /** 44pt - Minimum accessible hit target (AGENTS.md §4, Design.md §162) */
  min: 44,
  /** 48pt - the target every default control actually uses, not an aspiration. Measured
   *  rather than inherited: the compiled resource tables of the four reference APKs make
   *  48dp the most frequent dimension in the 40-64dp band (Depop 52 entries, eBay 58,
   *  Pinterest 80, Snapchat 60) while 44dp is comparatively rare (8, 3, 43, 25). Census:
   *  .flagship/w89/reference-dimension-tables.txt. Android's own platform guidance is
   *  48dp, and 44dp is WCAG 2.5.5 AAA - so 48 satisfies both and is what flagship
   *  marketplace apps actually ship. Nothing may go below `min`. */
  preferred: 48,
} as const;

// ============================================================================
// STROKE WEIGHT — optical, not absolute
// ============================================================================
/**
 * Stroke weight is a *ratio* of nominal size, not a point value.
 *
 * Instagram's 32 shipped 24px icons hold a constant 2.0 / 24 = 8.33% of
 * nominal at every render size — verified as `stroke-width="2.0"` in 8 stroked
 * files and as the same 2.0 outer→inner edge gap in the 22 flattened ones
 * (`x_pano_outline_24.svg` edges through 13.414 / 10.586; `adjust_outline_24`
 * at 23.000 / 21.000). Their stroke scales with the glyph because it is baked
 * into the vector; we draw a fixed-pt `strokeWidth` and must do the same
 * multiplication ourselves.
 *
 * The previous model was three absolute weights applied unchanged at all 11
 * `IconSize` stops, so a glyph's weight relative to its own box swung 4× down
 * the ladder — 14.58% of nominal at 12pt, 3.65% at 48pt:
 *
 *   stop       pt   old 1.75pt   % of nominal   strokeFor(pt)   % of nominal
 *   micro      12      1.75         14.58%      1.250 (clamp)     10.42%
 *   xs         14      1.75         12.50%      1.250 (clamp)      8.93%
 *   sm         16      1.75         10.94%      1.333              8.33%
 *   compact    18      1.75          9.72%      1.500              8.33%
 *   md         20      1.75          8.75%      1.667              8.33%
 *   standard   22      1.75          7.95%      1.833              8.33%
 *   lg         24      1.75          7.29%      2.000              8.33%
 *   xl         28      1.75          6.25%      2.333              8.33%
 *   hero       32      1.75          5.47%      2.667              8.33%
 *   xxl        40      1.75          4.38%      3.333              8.33%
 *   display    48      1.75          3.65%      4.000              8.33%
 *
 * The swing is now 1.25× instead of 4.0×. The two smallest stops are the only
 * ones off the 8.33% line, deliberately: a 1.0pt stroke at 12pt is where a
 * line stops reading as a line and starts aliasing, so the floor holds it at
 * 1.25. Nothing here was validated on a device — the percentages are
 * arithmetic, and the render check is pending.
 */
export const ICON_STROKE_UNIT = 2 / 24;

/** Floor for `strokeFor`: below 1.25pt a stroke aliases rather than reads.
 *  Points — the same unit IconSize is stated in. The house layer states 1.35 for its
 *  own geometry, and the two numbers are not the same claim: 1.25 keeps the borrowed
 *  family from aliasing at small sizes, 1.35 is what the house knockout paths need.
 *  The divergence stops mattering at 16pt and above, where both families land on
 *  8.33% of the box; below it, see ICON_STATUS_MIN_SIZE. */
export const ICON_STROKE_MIN = 1.25;

/** Ceiling for `strokeFor`: above 4.5pt a 48pt glyph reads chunky, not bold. */
export const ICON_STROKE_MAX = 4.5;

/**
 * Optical stroke weight for a glyph drawn at `size` points — a constant
 * 8.33% of nominal (Instagram's 2/24), clamped so hairline sizes do not vanish
 * and display sizes do not go chunky.
 *
 * Who actually draws by this rule, measured across the tree on 2026-11-13;
 * `.flagship/scripts/glyph-family-grammar.cjs` reproduces the table.
 *
 *   - `AppGlyph.tsx` is the only consumer. Its one product caller is
 *     `SettingsRow.tsx`, reached by 20 row call sites across four files.
 *   - `creator/controls/glyphs/glyphShared.ts` paints a fixed 2.0 units, with
 *     no floor and no ceiling, at 49 resolvable call sites.
 *   - `components/common/HouseGlyphs.tsx` runs a private `houseStrokeFor`
 *     with its own 1.35pt floor and 2.1-unit ceiling, 55 resolvable sites.
 *   - `AppIcon.tsx` cannot consume a stroke rule at all: it renders the
 *     Ionicons *font*, whose weight is baked into the outlines and is not a
 *     prop anyone can set.
 *
 * All three authored families land on this 8.33% line from 16pt upward. Below
 * 16pt they disagree — at 12pt they draw 1.00pt, 1.05pt and 1.25pt — and the
 * house layer's own floor is unreachable there, because its ceiling binds first.
 *
 * That divergence is now answered the way the references answer it: by size, not by
 * arguing about weights. In their own vector drawables, 8.33% of the box is the
 * weight they stroke with (the most common weight among their status nouns, and
 * 2.0 units on a 24 grid — the weight this rule already carries), and those status
 * nouns are authored at 21–24dp and 16dp, with 12dp used 4 times and 14dp once out
 * of 156. They do not pick a small-size stroke; they do not draw status marks small.
 * ICON_STATUS_MIN_SIZE is that decision written into this layer, enforced in
 * AppIcon. What the right stroke is *below* 16pt for glyphs that are not status
 * marks remains a device question and stays open (AGENTS.md §29); nothing here
 * claims it was answered on a screen.
 */
export function strokeFor(size: number): number {
  return Math.min(ICON_STROKE_MAX, Math.max(ICON_STROKE_MIN, size * ICON_STROKE_UNIT));
}

// ============================================================================
// OPTICAL CENTROID OFFSETS
// Non-symmetrical geometric glyphs require fractional pixel shifts so their
// visual center of mass aligns with symmetrical bounding boxes.
// ============================================================================
export interface OpticalOffset {
  x: number;
  y: number;
}

export const IconOpticalOffset: Record<string, OpticalOffset> = {
  // Play triangle centroid is at 1/3 of its width from base -> shift right
  'play': { x: 1.5, y: 0 },
  'play-outline': { x: 1.5, y: 0 },
  'play-sharp': { x: 1.5, y: 0 },
  // Chevrons optical balance
  'chevron-forward': { x: 0.5, y: 0 },
  'chevron-back': { x: -0.5, y: 0 },
  'arrow-forward': { x: 0.5, y: 0 },
  'arrow-back': { x: -0.5, y: 0 },
  // Send / paper plane angle balance
  'paper-plane': { x: -0.5, y: -0.5 },
  'paper-plane-outline': { x: -0.5, y: -0.5 },
  'send': { x: 1.0, y: 0 },
  'send-outline': { x: 1.0, y: 0 },
};

// ============================================================================
// SEMANTIC ICON REGISTRY (Outline vs Filled State Pairs)
// ============================================================================
export interface SemanticIconDef {
  outline: IoniconsGlyphName;
  filled: IoniconsGlyphName;
  description: string;
}

export const SemanticIconMap = {
  // Navigation & Core App
  home: { outline: 'home-outline', filled: 'home', description: 'Home tab' },
  explore: { outline: 'search-outline', filled: 'search', description: 'Explore & discover' },
  search: { outline: 'search-outline', filled: 'search', description: 'Search' },
  create: { outline: 'add', filled: 'add-circle', description: 'Create action' },
  inbox: { outline: 'chatbubble-ellipses-outline', filled: 'chatbubble-ellipses', description: 'Inbox & messaging' },
  chat: { outline: 'chatbubble-outline', filled: 'chatbubble', description: 'Conversation' },
  profile: { outline: 'person-outline', filled: 'person', description: 'User profile' },
  settings: { outline: 'settings-outline', filled: 'settings', description: 'Settings' },

  // Social Engagement
  heart: { outline: 'heart-outline', filled: 'heart', description: 'Like / Favorite' },
  bookmark: { outline: 'bookmark-outline', filled: 'bookmark', description: 'Save / Bookmark' },
  share: { outline: 'share-outline', filled: 'share', description: 'Share content' },
  comment: { outline: 'chatbubble-outline', filled: 'chatbubble', description: 'Comment thread' },
  sparkles: { outline: 'bulb-outline', filled: 'bulb', description: 'Smart & AI features' },
  star: { outline: 'star-outline', filled: 'star', description: 'Rating / Featured' },
  eye: { outline: 'eye-outline', filled: 'eye', description: 'Views / Visibility' },
  eyeOff: { outline: 'eye-off-outline', filled: 'eye-off', description: 'Hidden visibility' },

  // Commerce, Cart & Wallet
  cart: { outline: 'bag-handle-outline', filled: 'bag-handle', description: 'Shopping bag / Cart' },
  pricetag: { outline: 'pricetag-outline', filled: 'pricetag', description: 'Listings & products' },
  wallet: { outline: 'wallet-outline', filled: 'wallet', description: 'Wallet & balance' },
  card: { outline: 'card-outline', filled: 'card', description: 'Payment card' },
  receipt: { outline: 'receipt-outline', filled: 'receipt', description: 'Order receipt' },
  // NOTE: `box`, `auction`, `trending`, `offer`, `analytics`, `verified` and
  // `inventory` are deliberately NOT registered here — they are house-drawn
  // nouns owned by `components/common/HouseGlyphs.tsx`, and `AppIcon` routes
  // those names to the house layer before this map is consulted. Entries here
  // were dead config shadowed by that intercept (R5 audit §4c); the names
  // remain valid `SemanticIconName`s and resolve to house SVGs.

  // Media & Camera
  camera: { outline: 'camera-outline', filled: 'camera', description: 'Camera capture' },
  image: { outline: 'image-outline', filled: 'image', description: 'Single image' },
  images: { outline: 'images-outline', filled: 'images', description: 'Image gallery / Carousel' },
  play: { outline: 'play-outline', filled: 'play', description: 'Play video' },
  pause: { outline: 'pause-outline', filled: 'pause', description: 'Pause video' },
  videocam: { outline: 'videocam-outline', filled: 'videocam', description: 'Video recording' },
  layers: { outline: 'layers-outline', filled: 'layers', description: 'Collage & multi-layer' },
  scan: { outline: 'scan-outline', filled: 'scan', description: 'QR / Barcode scanner' },

  // Trust, Security & Verification
  // 'shieldCheck' was removed from this registry (2026-11-09). It mapped to
  // 'checkmark-circle[-outline]' — so every call site that asked for the trust mark by
  // name got the identical picture `check` prints, on surfaces where the claim was
  // "this purchase is covered", not "this field passed". The claim is drawn instead:
  // HouseGlyphs.tsx `protection`. The generic `shield` entry below stays, because
  // account security and privacy are a different noun from a covered purchase.
  lock: { outline: 'lock-closed-outline', filled: 'lock-closed', description: 'Encrypted / Secure' },
  lockOpen: { outline: 'lock-open-outline', filled: 'lock-open', description: 'Unlocked' },
  warning: { outline: 'warning-outline', filled: 'warning', description: 'Warning alert' },
  alert: { outline: 'alert-circle-outline', filled: 'alert-circle', description: 'Alert error' },
  info: { outline: 'information-circle-outline', filled: 'information-circle', description: 'Informational note' },
  help: { outline: 'help-circle-outline', filled: 'help-circle', description: 'Help & FAQ' },

  // Settings, Security & System
  leaf: { outline: 'leaf-outline', filled: 'leaf', description: 'Sustainability & eco-friendly' },
  accessibility: { outline: 'accessibility-outline', filled: 'accessibility', description: 'Accessibility' },
  feed: { outline: 'newspaper-outline', filled: 'newspaper', description: 'Curated feed & algorithm' },
  compass: { outline: 'compass-outline', filled: 'compass', description: 'Exploration compass' },
  shield: { outline: 'shield-outline', filled: 'shield', description: 'Security & privacy' },
  key: { outline: 'key-outline', filled: 'key', description: 'Password & credentials' },
  link: { outline: 'link-outline', filled: 'link', description: 'Connected accounts' },
  fingerprint: { outline: 'finger-print-outline', filled: 'finger-print', description: 'Biometric authentication' },
  download: { outline: 'download-outline', filled: 'download', description: 'Data export / download' },
  mail: { outline: 'mail-outline', filled: 'mail', description: 'Email preferences' },
  globe: { outline: 'globe-outline', filled: 'globe', description: 'Language & global settings' },
  palette: { outline: 'color-palette-outline', filled: 'color-palette', description: 'Theme & appearance' },
  people: { outline: 'people-outline', filled: 'people', description: 'Agents & community' },
  repeat: { outline: 'repeat-outline', filled: 'repeat', description: 'Recurring auto-invest' },
  document: { outline: 'document-text-outline', filled: 'document-text', description: 'Tax & legal documents' },
  folder: { outline: 'folder-open-outline', filled: 'folder-open', description: 'Resolution centre & folders' },
  ban: { outline: 'ban-outline', filled: 'ban', description: 'Blocked accounts' },
  phone: { outline: 'phone-portrait-outline', filled: 'phone-portrait', description: 'Device & session' },
  desktop: { outline: 'desktop-outline', filled: 'desktop', description: 'Desktop & session' },
  chip: { outline: 'hardware-chip-outline', filled: 'hardware-chip', description: 'AI agents & assistants' },
  tag: { outline: 'pricetag-outline', filled: 'pricetag', description: 'Listing tag & category' },
  mailUnread: { outline: 'mail-unread-outline', filled: 'mail-unread', description: 'Unread messages' },
  flag: { outline: 'flag-outline', filled: 'flag', description: 'Report / Flag content' },
  pin: { outline: 'pin-outline', filled: 'pin', description: 'Pin conversation' },
  notificationsOff: { outline: 'notifications-off-outline', filled: 'notifications-off', description: 'Muted notifications' },
  arrowUp: { outline: 'arrow-up-circle-outline', filled: 'arrow-up-circle', description: 'Scroll up / Up action' },

  // Common Controls & Utilities
  close: { outline: 'close', filled: 'close-circle', description: 'Dismiss / Close' },
  closeCircle: { outline: 'close-circle-outline', filled: 'close-circle', description: 'Clear input' },
  check: { outline: 'checkmark', filled: 'checkmark-circle', description: 'Confirm' },
  plus: { outline: 'add', filled: 'add-circle', description: 'Add item' },
  trash: { outline: 'trash-outline', filled: 'trash', description: 'Delete item' },
  edit: { outline: 'create-outline', filled: 'create', description: 'Edit item' },
  filter: { outline: 'filter-outline', filled: 'filter', description: 'Filter & sort' },
  options: { outline: 'options-outline', filled: 'options', description: 'Adjust parameters' },
  refresh: { outline: 'refresh-outline', filled: 'refresh', description: 'Refresh data' },
  more: { outline: 'ellipsis-horizontal', filled: 'ellipsis-horizontal-circle', description: 'More actions' },
  back: { outline: 'chevron-back', filled: 'arrow-back', description: 'Back navigation' },
  forward: { outline: 'chevron-forward', filled: 'arrow-forward', description: 'Forward navigation' },
  chevronDown: { outline: 'chevron-down', filled: 'chevron-down-circle', description: 'Dropdown / Expand' },
  chevronUp: { outline: 'chevron-up', filled: 'chevron-up-circle', description: 'Collapse' },
  clock: { outline: 'time-outline', filled: 'time', description: 'Timestamp / Schedule' },
  location: { outline: 'location-outline', filled: 'location', description: 'Geographic location' },
  notifications: { outline: 'notifications-outline', filled: 'notifications', description: 'Push notifications' },

  // Connectivity & state
  // `offline` was in the SemanticIconName union with no registry entry, so
  // `name="offline"` fell through to the raw-glyph path and rendered a name
  // the font does not ship — three production call sites (AgentLedgerScreen,
  // BlockedUsersScreen, ConnectedAccountsScreen) drew a missing glyph. The
  // pair is real in the glyphmap ('cloud-offline' verified shipped), so the
  // filled member is honest state grammar, not an invented variant.
  offline: { outline: 'cloud-offline-outline', filled: 'cloud-offline', description: 'Offline / no connection' },

  // Concept aliases — additional names required by the IconConcept alias
  // layer below. These extend the canonical registry so there is a single
  // source of truth for every glyph used in the app.
  menu: { outline: 'menu', filled: 'menu', description: 'Hamburger menu' },
  sort: { outline: 'swap-vertical-outline', filled: 'swap-vertical', description: 'Sort order' },
  remove: { outline: 'remove-outline', filled: 'remove', description: 'Remove item' },
  bag: { outline: 'bag-outline', filled: 'bag', description: 'Shopping bag' },
  payout: { outline: 'cash-outline', filled: 'cash', description: 'Payout / cash' },
  send: { outline: 'send-outline', filled: 'send', description: 'Send message' },
  follow: { outline: 'person-add-outline', filled: 'person-add', description: 'Follow user' },
  mic: { outline: 'mic-outline', filled: 'mic', description: 'Microphone' },
  stop: { outline: 'stop-outline', filled: 'stop', description: 'Stop' },
  moon: { outline: 'moon-outline', filled: 'moon', description: 'Dark mode' },
  language: { outline: 'language-outline', filled: 'language', description: 'Language' },
  fire: { outline: 'flame-outline', filled: 'flame', description: 'Trending hot' },
  store: { outline: 'storefront-outline', filled: 'storefront', description: 'Store / shop' },
  dashboard: { outline: 'grid-outline', filled: 'grid', description: 'Dashboard' },

  // Owned verbs — house glyphs answer these names; the Ionicons pair is kept
  // as the documented fallback mapping, not the drawing that renders.
  trade: { outline: 'swap-horizontal-outline', filled: 'swap-horizontal', description: 'Trade / convert exchange' },
  deposit: { outline: 'arrow-down-circle-outline', filled: 'arrow-down-circle', description: 'Add money / funds in' },
  withdraw: { outline: 'arrow-up-circle-outline', filled: 'arrow-up-circle', description: 'Withdraw / funds out' },
} as const;

export type SemanticIconName =
  | 'home'
  | 'explore'
  | 'search'
  | 'create'
  | 'inbox'
  | 'chat'
  | 'profile'
  | 'settings'
  | 'heart'
  | 'bookmark'
  | 'share'
  | 'comment'
  | 'sparkles'
  | 'star'
  | 'eye'
  | 'eyeOff'
  | 'cart'
  | 'pricetag'
  | 'wallet'
  | 'card'
  | 'receipt'
  | 'box'
  | 'auction'
  | 'trending'
  | 'camera'
  | 'image'
  | 'images'
  | 'play'
  | 'pause'
  | 'videocam'
  | 'layers'
  | 'scan'
  | 'lock'
  | 'lockOpen'
  | 'verified'
  | 'warning'
  | 'alert'
  | 'info'
  | 'help'
  | 'leaf'
  | 'accessibility'
  | 'analytics'
  | 'feed'
  | 'compass'
  | 'shield'
  | 'key'
  | 'link'
  | 'fingerprint'
  | 'download'
  | 'mail'
  | 'globe'
  | 'palette'
  | 'people'
  | 'repeat'
  | 'document'
  | 'folder'
  | 'ban'
  | 'phone'
  | 'desktop'
  | 'chip'
  | 'tag'
  | 'mailUnread'
  | 'flag'
  | 'pin'
  | 'notificationsOff'
  | 'arrowUp'
  | 'close'
  | 'closeCircle'
  | 'check'
  | 'plus'
  | 'trash'
  | 'edit'
  | 'filter'
  | 'options'
  | 'refresh'
  | 'more'
  | 'back'
  | 'forward'
  | 'chevronDown'
  | 'chevronUp'
  | 'clock'
  | 'location'
  | 'notifications'
  | 'menu'
  | 'sort'
  | 'remove'
  | 'bag'
  | 'offer'
  | 'payout'
  | 'send'
  | 'follow'
  | 'mic'
  | 'stop'
  | 'moon'
  | 'language'
  | 'fire'
  | 'store'
  | 'inventory'
  | 'dashboard'
  | 'trade'
  | 'deposit'
  | 'withdraw'
  | 'offline';

// ============================================================================
// ICON CONCEPT ALIAS LAYER
// ============================================================================
// `IconConcept` is a high-level semantic vocabulary (e.g. 'sparkle', 'payout',
// 'chevron-right') that maps onto the canonical `SemanticIconName` registry
// above. This keeps a SINGLE source of truth for glyph names
// (`SemanticIconMap`) while letting call sites express intent through
// domain concepts. AppIcon accepts `concept` as the preferred prop.
//
// NOTE: The `sparkle` concept resolves to `sparkles` → `bulb-outline`, never
// the banned `sparkles-outline` glyph (AGENTS.md §38.2).
export type IconConcept =
  // Navigation
  | 'back' | 'forward' | 'close' | 'menu'
  | 'chevron-right' | 'chevron-down' | 'chevron-left' | 'chevron-up'
  // Actions
  | 'search' | 'filter' | 'sort' | 'share' | 'edit' | 'delete' | 'save'
  | 'bookmark' | 'flag' | 'report' | 'add' | 'remove' | 'check' | 'x'
  | 'more' | 'refresh'
  // Commerce
  | 'cart' | 'bag' | 'tag' | 'price' | 'offer' | 'wallet' | 'payout'
  | 'receipt' | 'shipping' | 'package'
  // Communication
  | 'message' | 'send' | 'chat' | 'mail' | 'notification' | 'bell'
  | 'phone' | 'video'
  // User
  | 'profile' | 'person' | 'people' | 'group' | 'follow' | 'block'
  // Media
  | 'camera' | 'image' | 'mic' | 'play' | 'pause' | 'stop' | 'gallery'
  // Status
  | 'success' | 'warning' | 'error' | 'info' | 'pending' | 'verified'
  | 'shield'
  // Settings
  | 'settings' | 'globe' | 'lock' | 'eye' | 'moon' | 'language'
  // Discovery
  | 'home' | 'explore' | 'heart' | 'star' | 'fire' | 'trending' | 'sparkle'
  // Seller
  | 'store' | 'analytics' | 'inventory' | 'dashboard' | 'listings'
  // Registry nouns a call site must be able to ask for. Measured 2026-11-20: 35 of the
  // 96 nouns `SemanticIconMap` owns had no concept that could reach them, and 22 of those
  // were being requested at 103 call sites by their vendor glyph name instead. Each entry
  // below is a noun the registry already authored (see the descriptions in `SemanticIconMap`);
  // `clock` is included because it was reachable only through `pending`, which states a
  // queue position that the timestamp and countdown surfaces using it do not mean.
  // Evidence: .flagship/metrics/icon-concept-vocabulary-wave63.txt
  | 'offline' | 'clock' | 'help' | 'close-circle' | 'eye-off' | 'notifications-off'
  | 'inbox' | 'comment' | 'mail-unread'
  | 'document' | 'folder' | 'card' | 'download' | 'link' | 'key' | 'options' | 'repeat'
  | 'scan' | 'location';

/**
 * Maps each `IconConcept` to its canonical `SemanticIconName` in
 * `SemanticIconMap`. Concepts are aliases — they never introduce a new glyph,
 * they only re-express an existing registry entry through domain language.
 */
export const ConceptAliasMap: Record<IconConcept, SemanticIconName> = {
  // Navigation
  back: 'back',
  forward: 'forward',
  close: 'close',
  menu: 'menu',
  'chevron-right': 'forward',
  'chevron-down': 'chevronDown',
  'chevron-left': 'back',
  'chevron-up': 'chevronUp',

  // Actions
  search: 'search',
  filter: 'filter',
  sort: 'sort',
  share: 'share',
  edit: 'edit',
  delete: 'trash',
  save: 'bookmark',
  bookmark: 'bookmark',
  flag: 'flag',
  report: 'flag',
  add: 'plus',
  remove: 'remove',
  check: 'check',
  x: 'close',
  more: 'more',
  refresh: 'refresh',

  // Commerce
  // `cart` lands on the house `bag` drawing — the house layer owns the
  // shopping object, so a cart concept must reach the same mark instead of
  // falling through to Ionicons (icon audit: concept="cart" missed house `bag`).
  cart: 'bag',
  bag: 'bag',
  tag: 'pricetag',
  price: 'pricetag',
  // `offer` has no `SemanticIconMap` entry on purpose: the offer mark is a house drawing
  // (`HOUSE_GLYPHS.offer` in `components/common/HouseGlyphs.tsx`), and AppIcon resolves a house
  // noun before this table, so this line exists to keep the concept door open for it. `getIconName('offer')` alone falls through to
  // the unknown-concept default — the door is answered by the house layer, not here.
  // `houseNounGlyphs.test.tsx` is what proves both doors land on the same mark.
  offer: 'offer',
  wallet: 'wallet',
  payout: 'payout',
  receipt: 'receipt',
  shipping: 'box',
  package: 'box',

  // Communication
  // NOTE: `bell` and `message` are house drawings, not SemanticIconNames, so
  // they cannot be values here. AppIcon's resolver gives a concept that is
  // itself a house noun (`bell`, `message`, `search`, …) the house layer
  // directly — see `askedFor` in components/common/AppIcon.tsx. That is the
  // door these concepts reach their house mark through.
  message: 'chat',
  send: 'send',
  chat: 'chat',
  mail: 'mail',
  notification: 'notifications',
  bell: 'notifications',
  phone: 'phone',
  video: 'videocam',

  // User
  profile: 'profile',
  person: 'profile',
  people: 'people',
  group: 'people',
  follow: 'follow',
  block: 'ban',

  // Media
  camera: 'camera',
  image: 'image',
  mic: 'mic',
  play: 'play',
  pause: 'pause',
  stop: 'stop',
  gallery: 'images',

  // Status
  success: 'check',
  warning: 'warning',
  error: 'alert',
  info: 'info',
  pending: 'clock',
  verified: 'verified',
  shield: 'shield',

  // Settings
  settings: 'settings',
  globe: 'globe',
  lock: 'lock',
  eye: 'eye',
  moon: 'moon',
  language: 'language',

  // Discovery
  home: 'home',
  explore: 'explore',
  heart: 'heart',
  star: 'star',
  fire: 'fire',
  trending: 'trending',
  sparkle: 'sparkles',

  // Seller
  store: 'store',
  analytics: 'analytics',
  inventory: 'inventory',
  dashboard: 'dashboard',
  listings: 'pricetag',

  // Nouns the registry already owned and nothing could ask for. Each line names an
  // existing `SemanticIconMap` entry — no new glyph is introduced here, only the word
  // that reaches it. Without these, the only way a call site could render one of these
  // icons was to name the vendor glyph, which is how 103 call sites were doing it on
  // 2026-11-20 (`cloud-offline-outline` at 32 of them). Measured in
  // .flagship/metrics/icon-concept-vocabulary-wave63.txt.
  offline: 'offline',
  clock: 'clock',
  help: 'help',
  'close-circle': 'closeCircle',
  'eye-off': 'eyeOff',
  'notifications-off': 'notificationsOff',
  inbox: 'inbox',
  comment: 'comment',
  'mail-unread': 'mailUnread',
  document: 'document',
  folder: 'folder',
  card: 'card',
  download: 'download',
  link: 'link',
  key: 'key',
  options: 'options',
  repeat: 'repeat',
  scan: 'scan',
  location: 'location',
  // `trade`, `deposit` and `withdraw` were measured as candidates too and deliberately left
  // out: `HouseGlyphs` already owns those words (house registry, HouseGlyphs.tsx:647-649) and
  // AppIcon resolves a house noun before this table, so a concept with those words would draw
  // the house mark instead of the Ionicons pair the call sites were naming. `offer` is removed
  // because it aliased a name this table does not contain — `getIconName('offer')` returned the
  // unknown-concept default — and the house layer owns that mark. Neither word had a call site
  // asking for it. The decision and its measurements:
  // .flagship/metrics/icon-concept-vocabulary-wave63.txt
};

/**
 * Resolve an Ionicons glyph name for a given concept and state.
 *
 * @param concept  Semantic icon concept (e.g. 'search', 'cart')
 * @param filled   When true, returns the filled variant for selected/active
 *                 states. Falls back to outline when no filled form exists.
 * @returns        The Ionicons glyph name to render.
 */
export function getIconName(concept: IconConcept, filled: boolean = false): string {
  const semanticName = ConceptAliasMap[concept];
  if (!semanticName) {
    console.warn(`[iconTokens] Unknown icon concept: ${concept}`);
    return 'help-outline';
  }
  const def = (SemanticIconMap as Record<string, SemanticIconDef>)[semanticName];
  if (!def) {
    return 'help-outline';
  }
  return filled ? (def.filled ?? def.outline) : def.outline;
}

// ============================================================================
// ACTIVE/INACTIVE STATE-GRAMMAR PAIRS
// ============================================================================
/**
 * The Coinbase `[-{active|inactive}]` grammar stated once for the whole app:
 * an inactive control renders the stroked outline member of a glyph's pair,
 * an active/selected control renders the filled silhouette of the SAME noun
 * (R4 §Coinbase; IG reaches the same effect by swapping res-ids, Depop by
 * `_on`/`_off` name suffixes — see `.flagship/icon-milestone/research/`).
 *
 * `SemanticIconMap` entries are already authored as (outline, filled) pairs,
 * so they seed the pair table below. `EXTRA_ICON_STATE_PAIRS` adds the raw
 * Ionicons pairs the registry does not name but real toggle surfaces use
 * (camera flash, seal ribbons, disclosure rows, chat read receipts) plus the
 * borrowed forms the house nouns replaced, which remain legitimate raw-name
 * usages outside house contexts.
 *
 * Every name in both tables was verified against the vendored Ionicons
 * glyphmap (`@expo/vector-icons/build/vendor/react-native-vector-icons/
 * glyphmaps/Ionicons.json` — 1,357 keys). `iconStateGrammar.test.tsx`
 * asserts the whole table against that file, so a name can never drift into
 * naming a glyph the font does not ship. A glyph with no real partner is
 * never invented — `resolveIconName` returns it unchanged.
 */
export interface IconStatePair {
  /** Inactive / resting member — the stroked glyph. */
  outline: IoniconsGlyphName;
  /** Active / selected member — the filled silhouette of the same noun. */
  filled: IoniconsGlyphName;
}

/**
 * Raw-glyph pairs not covered by a `SemanticIconMap` entry. `[outline, filled]`,
 * both names verified against the shipped Ionicons glyphmap.
 */
export const EXTRA_ICON_STATE_PAIRS: ReadonlyArray<readonly [IoniconsGlyphName, IoniconsGlyphName]> = [
  // The toggles named in the state-grammar brief (flash, ribbon) — every other
  // name it listed (heart, bookmark, star, bell, compass, home, person, grid,
  // bag, chatbubble, eye, pin) is already a SemanticIconMap pair.
  ['flash-outline', 'flash'],
  ['ribbon-outline', 'ribbon'],
  // Pairs used by real toggle/state surfaces outside the semantic registry.
  ['open-outline', 'open'],
  ['briefcase-outline', 'briefcase'],
  ['checkmark-done-outline', 'checkmark-done'],
  ['car-outline', 'car'],
  ['albums-outline', 'albums'],
  ['color-fill-outline', 'color-fill'],
  ['ellipse-outline', 'ellipse'],
  ['move-outline', 'move'],
  ['hand-right-outline', 'hand-right'],
  ['crop-outline', 'crop'],
  ['brush-outline', 'brush'],
  ['backspace-outline', 'backspace'],
  ['chatbox-outline', 'chatbox'],
  ['radio-outline', 'radio'],
  ['funnel-outline', 'funnel'],
  ['videocam-off-outline', 'videocam-off'],
  // The borrowed forms the house nouns replaced — still legitimate raw names
  // on surfaces that do not want the house drawing.
  ['cube-outline', 'cube'],
  ['hammer-outline', 'hammer'],
  ['trending-up-outline', 'trending-up'],
  ['trending-down-outline', 'trending-down'],
  ['pricetags-outline', 'pricetags'],
  ['stats-chart-outline', 'stats-chart'],
  ['file-tray-stacked-outline', 'file-tray-stacked'],
];

/**
 * Every Ionicons name that participates in the state grammar, keyed by BOTH
 * members — `heart` and `heart-outline` resolve to the same pair. Derived
 * from `SemanticIconMap` (single source of truth) plus `EXTRA_ICON_STATE_PAIRS`.
 * First writer wins where names overlap, so a filled name shared by several
 * semantic entries keeps its same-metaphor outline partner
 * (`checkmark-circle` pairs with `checkmark-circle-outline`, never `checkmark`).
 */
export const ICON_STATE_PAIRS: Readonly<Record<IoniconsGlyphName, IconStatePair>> = (() => {
  const pairs: Record<string, IconStatePair> = {};
  for (const def of Object.values(SemanticIconMap)) {
    const pair: IconStatePair = { outline: def.outline, filled: def.filled };
    pairs[def.outline] ??= pair;
    pairs[def.filled] ??= pair;
  }
  for (const [outline, filled] of EXTRA_ICON_STATE_PAIRS) {
    const pair: IconStatePair = { outline, filled };
    pairs[outline] ??= pair;
    pairs[filled] ??= pair;
  }
  return Object.freeze(pairs);
})();

export interface ResolveIconNameOptions {
  /**
   * Toggle state: `true` resolves the filled (active) pair member, `false`
   * the outline (inactive) member. When omitted, semantic registry names
   * still resolve to their outline slot — the documented resting default —
   * while raw glyph names pass through untouched, so the hundreds of
   * filled-at-rest call sites (chevrons, `close`, `play`…) keep their glyph.
   */
  active?: boolean;
}

/**
 * Resolve an icon name through the state grammar — the public contract behind
 * `AppIcon`'s `focused`/`variant` props.
 *
 * - Semantic names (`'heart'`, `'bookmark'`, `'filter'`…) resolve through the
 *   registry pair regardless of `active`, exactly as `variant` always has.
 * - Raw Ionicons names that are pair members (`'heart-outline'`, `'flash'`,
 *   `'briefcase'`…) resolve to the requested member.
 * - Raw names with no real partner (`'alert-sharp'` — a real glyph with no
 *   outline sibling — or any `logo-*` mark) return unchanged in either
 *   state — no filled variant is ever invented. (`'cloud-offline-outline'`
 *   used to be this doc's example; it has a real filled partner
 *   `'cloud-offline'` in the shipped glyphmap and joined the pair table when
 *   the `offline` semantic name was registered.)
 * - House-drawn nouns (`'verified'`, `'box'`…) have no Ionicons pair and
 *   return unchanged; `AppIcon` routes them to `HOUSE_GLYPHS` first.
 */
export function resolveIconName(
  name: SemanticIconName | IoniconsGlyphName | string,
  options: ResolveIconNameOptions = {},
): IoniconsGlyphName {
  const semanticDef = (SemanticIconMap as Record<string, SemanticIconDef>)[name];
  if (semanticDef) {
    return options.active ? semanticDef.filled : semanticDef.outline;
  }
  if (options.active === undefined) {
    return name;
  }
  const pair = ICON_STATE_PAIRS[name];
  if (!pair) {
    return name;
  }
  return options.active ? pair.filled : pair.outline;
}

