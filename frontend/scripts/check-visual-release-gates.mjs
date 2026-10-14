#!/usr/bin/env node
/**
 * Visual release gates checker.
 *
 * Automated checks for the release gates defined in `.devin/release-gates.md`
 * and the visual QA gates defined in `.devin/visual-qa-gates.md`.
 *
 * This script is a lint-level guardrail. It flags obvious violations of the
 * visual release gates that can be detected statically:
 *
 *   1. Hardcoded hex/rgb colors in screens/components (non-camera surfaces)
 *   2. Pressable/Touchable without accessibilityLabel or accessibilityRole
 *   3. Icon-only Pressable controls without hitSlop
 *   4. Animated.* / useAnimatedStyle without reduced-motion handling
 *   5. Card-on-card composition (nested Surface/Card inside Surface/Card)
 *
 * It does NOT judge optical alignment, hierarchy, media dominance, or
 * transition quality — those remain human visual gates (see
 * `.devin/visual-qa-gates.md`).
 *
 * Enforcement (AGENTS.md §31.7, visual-flagship-convergence-loop.md §10):
 *   - Default mode FAILS the build on P0 violations (exit 1).
 *   - `--report` mode is warn-only (exit 0) for local exploration.
 *   - `--strict` is retained as an alias for the default strict behaviour
 *     so existing CI invocations keep working.
 *   - `--json <path>` writes every finding as data alongside the human report,
 *     so a script consuming the gate does not have to re-derive findings from
 *     printed prose and risk drifting from the check it is acting on.
 *
 * Run via: npm run check:visual-gates            (strict, fails on P0)
 *          npm run check:visual-gates:report     (warn-only)
 */

import { readFileSync, readdirSync, statSync, existsSync, writeFileSync } from 'fs';
import { join, resolve, extname, relative } from 'path';

const ROOT = resolve(import.meta.dirname, '..');
const SRC = join(ROOT, 'src');
const SCREENSHOT_BASELINE_DIR = join(SRC, '__tests__', '__screenshots__');

const SCAN_EXTENSIONS = new Set(['.tsx', '.ts']);
const EXCLUDE_DIRS = new Set([
  '__tests__',
  'node_modules',
  '__mocks__',
  'theme',
  'constants',
]);

// Files allowed to define raw color values (token/theme sources)
const ALLOWED_COLOR_FILES = new Set([
  join(SRC, 'theme', 'designTokens.ts'),
  join(SRC, 'theme', 'ThemeContext.tsx'),
  join(SRC, 'theme', 'gradients.ts'),
  join(SRC, 'constants', 'colors.ts'),
  join(SRC, 'utils', 'avatarColor.ts'),
]);

// Camera/poster/live/creative surfaces may use hardcoded colors for
// scrim/gradient overlays on media, or where colors ARE the creative content
// (gradient presets, filter configs, color pickers, drawing canvas, sticker
// layers, text color pickers). These are documented exceptions.
const CAMERA_SURFACE_PATTERNS = [
  // Creator/camera surfaces
  /creator[\\/]/,
  /CreatorCamera/,
  /CreatorCanvas/,
  /CreatorToolDock/,
  /CreatorStudio/,
  /CreateCamera/,
  /LiveStreamViewer/,
  /LiveStreamSeller/,
  /LiveShoppingHome/,
  /FullscreenMediaViewer/,
  // Poster viewer/highlight surfaces
  /PosterViewer/,
  /PosterHighlight/,
  // Poster creative tools — colors ARE the content in these components
  /poster[\\/]/,  // entire poster components directory
  /PosterSticker/,
  /PosterReaction/,
  /GradientPresets/,
  /FilterStrip/,
  /FilterPreview/,
  /filterConfig/,
  /FontColorPicker/,
  /ColorSlider/,
  /ColorPickerPanel/,
  /DrawingCanvas/,
  /StickerPicker/,
  /TemplatePicker/,
  /LayoutPicker/,
  /BackgroundPicker/,
  /TextOverlayCanvas/,
  /TextEditSheet/,
  /DraggableText/,
  /DraggableLayer/,
  /MultiPhotoCollage/,
  /BottomControlBar/,
  /CreativeToolbar/,
  /PosterProgressSegments/,
  /DetailsDrawer/,
  /ContextMenu/,
  /PosterArchive/,
  /PosterStoryActivity/,
  /layerAccents/,
  /colorUtils/,
  // Media stage / overlay surfaces — use scrim gradients on media
  /MediaStage/,
  /MediaStudio/,
  /MediaGallery/,
  /MediaComposer/,
  /MediaPreview/,
  /MediaMosaic/,
  /MediaEditor/,
  /MediaRail/,
  /ListingMedia/,
  /ProductMedia/,
  /LookMedia/,
  /ChatMediaPreview/,
  /VisualSearchCamera/,
  /VisualSearchScreen/,
  /ListingCameraSheet/,
  /HeroCarousel/,
  /ImageEmptyGraphic/,
  /BoardEmptyGraphic/,
  /OrdersEmptyGraphic/,
  /SearchEmptyGraphic/,
  /LookPreviewCard/,
  /EditProfilePreview/,
  /FlagshipProfileMedia/,
  /ProfileVisualHeader/,
  /ProfileMediaEditor/,
  // Creative tools — colors ARE the content
  /OutfitBuilder/,
  // Creator performance/timeline infrastructure
  /performance/,
  /timeline/,
  /PosterComposerParts/,
  // Data files with domain color values (sticker presets, poster data)
  /data[\\/]posters/,
  /data[\\/]stickerPresets/,
  /services[\\/]moodboardApi/,
  /services[\\/]postersApi/,
  /orderCapabilities/,
  // Share-image composition surfaces — colors ARE the content in exported
  // social media story/sticker images (Skia canvas rendering). These are
  // not UI surfaces and cannot be themed.
  /platform[\\/]share/,
];

// Hardcoded color patterns
const HEX_COLOR = /#[0-9A-Fa-f]{6}\b/g;
const HEX_COLOR_SHORT = /#[0-9A-Fa-f]{3}\b/g;
const RGB_COLOR = /rgba?\(\s*\d+/g;

// Pressable/Touchable patterns
const PRESSABLE_OPEN =
  /<(Pressable|TouchableOpacity|TouchableHighlight|TouchableWithoutFeedback|Button)\b/g;

// accessibility patterns
const HAS_A11Y_LABEL = /accessibilityLabel\s*=/;
const HAS_A11Y_ROLE = /accessibilityRole\s*=/;
const HAS_A11Y_LABELLED_BY = /accessibilityLabelledBy\s*=/;
const HAS_ACCESSIBLE = /accessible\s*=\s*\{?\s*(?:true|false)/;

// hitSlop pattern
const HAS_HITSLOP = /hitSlop\s*=/;

// Reduced motion. A file owes a reduced-motion branch only when it is the file
// producing the motion. Two things a file can do with Reanimated are not motion:
// recording a value (useSharedValue, useAnimatedScrollHandler) and applying a
// value a parent drives (an animated style that reads a shared value straight
// through). Neither can honour the setting on its own - the decision belongs to
// the code that computes the ramp - and treating them as gaps reported two false
// positives when this rule was first written. What does owe the branch is an
// animation function, or a style built from an interpolated ramp.
const MOTION_RUNS_DIRECTLY =
  /withSpring|withTiming|withSequence|withDelay|withDecay|withRepeat|Animated\.(?:timing|spring|decay|sequence|parallel|loop)\b/;
const MOTION_RUNS_BY_INTERPOLATION =
  /useAnimatedStyle\([\s\S]{0,1200}?\binterpolate\(/;
const HAS_REDUCED_MOTION =
  /useReducedMotion|useMotionConfig|isReduceMotion|reducedMotion|AccessibilityInfo\.isReduceMotionEnabled/;

function walk(dir) {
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
      results.push(...walk(full));
    } else if (SCAN_EXTENSIONS.has(extname(full))) {
      results.push(full);
    }
  }
  return results;
}

function isCameraSurface(filePath) {
  return CAMERA_SURFACE_PATTERNS.some((p) => p.test(filePath));
}

function relPath(filePath) {
  return relative(ROOT, filePath).replace(/\\/g, '/');
}

// ─── Check 1: Hardcoded colors ──────────────────────────────────────────────
function checkHardcodedColors(files) {
  const violations = [];
  for (const file of files) {
    if (ALLOWED_COLOR_FILES.has(file)) continue;
    if (isCameraSurface(file)) continue;

    const src = readFileSync(file, 'utf-8');
    const lines = src.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      // Skip comments
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) {
        continue;
      }
      // Skip lines that are clearly string literals (e.g. gradient stops in
      // verified static exports) — only flag style/color contexts
      const hasHex = HEX_COLOR.test(line) || HEX_COLOR_SHORT.test(line);
      const hasRgb = RGB_COLOR.test(line);
      HEX_COLOR.lastIndex = 0;
      HEX_COLOR_SHORT.lastIndex = 0;
      RGB_COLOR.lastIndex = 0;

      if (hasHex || hasRgb) {
        // Skip gradient color arrays: LinearGradient uses colors={[...]} prop
        if (line.includes('gradient') && line.includes('[')) continue;
        // Skip LinearGradient colors prop arrays (colors={['...', '...']})
        if (/colors\s*=\s*\{?\s*\[/.test(line)) continue;
        // Skip ternary branch lines that are gradient color arrays
        // (e.g. "? ['rgba(...)', 'rgba(...)']" or ": ['rgba(...)', ...]")
        if (/^\s*[?:]\s*\[.*rgba?\(/.test(line)) continue;
        // Skip shimmer/skeleton wave arrays (visual effect gradient stops)
        if (/SHIMMER|WAVE|TINT|BRAND_TINT/i.test(line) && line.includes('[')) continue;
        // Skip brand color data (Visa, Mastercard, Google, Apple, WhatsApp, etc.)
        if (/logo-|icon:\s*'logo|Visa|Mastercard|amex|discover|whatsapp|instagram|facebook|google|apple/i.test(line)) continue;
        // Skip console CSS styles (not UI colors)
        if (/console\.(log|warn|error|group|info)/.test(line) || /color:\s*#/.test(line) && /font-weight/.test(line)) continue;
        violations.push({
          file: relPath(file),
          line: i + 1,
          rule: 'no-hardcoded-color',
          message: `Hardcoded color in non-camera surface — use useAppTheme().colors or verified theme exports`,
        });
      }
    }
  }
  return violations;
}

// ─── Check 2: Missing accessibility on interactive controls ─────────────────

/**
 * Find the real closing '>' of a JSX opening tag, properly skipping
 * over {expresspressions}, strings, arrow functions, etc.
 */
function findTagEnd(src, startPos) {
  let i = startPos;
  const len = src.length;
  while (i < len && /[a-zA-Z0-9_.]/.test(src[i])) i++;
  let braceDepth = 0, parenDepth = 0, bracketDepth = 0;
  while (i < len) {
    const ch = src[i], next = src[i + 1];
    if (ch === '/' && next === '>' && braceDepth === 0 && parenDepth === 0) return i + 1;
    if (ch === '>' && braceDepth === 0 && parenDepth === 0 && bracketDepth === 0) return i;
    if (ch === '"' || ch === "'") { i++; while (i < len && src[i] !== ch) { if (src[i] === '\\') i++; i++; } i++; continue; }
    if (ch === '`') { i++; while (i < len && src[i] !== '`') { if (src[i] === '\\') { i += 2; continue; } if (src[i] === '$' && src[i + 1] === '{') { i += 2; let d = 1; while (i < len && d > 0) { if (src[i] === '{') d++; else if (src[i] === '}') d--; if (src[i] === '\\') i++; i++; } continue; } i++; } i++; continue; }
    if (ch === '{') { braceDepth++; i++; continue; }
    if (ch === '}') { braceDepth--; i++; continue; }
    if (ch === '(') { parenDepth++; i++; continue; }
    if (ch === ')') { parenDepth--; i++; continue; }
    if (ch === '[') { bracketDepth++; i++; continue; }
    if (ch === ']') { bracketDepth--; i++; continue; }
    if (ch === '/' && next === '*' && braceDepth > 0) { i += 2; while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
    if (ch === '/' && next === '/' && braceDepth > 0) { while (i < len && src[i] !== '\n') i++; continue; }
    i++;
  }
  return -1;
}

function checkAccessibility(files) {
  const violations = [];
  for (const file of files) {
    const src = readFileSync(file, 'utf-8');

    let match;
    PRESSABLE_OPEN.lastIndex = 0;
    while ((match = PRESSABLE_OPEN.exec(src)) !== null) {
      const tagStart = match.index;
      const tagEnd = findTagEnd(src, tagStart);
      if (tagEnd === -1) continue;
      const openingTag = src.slice(tagStart, tagEnd + 1);
      if (openingTag.endsWith('/>')) continue;

      const hasLabel =
        HAS_A11Y_LABEL.test(openingTag) ||
        HAS_A11Y_LABELLED_BY.test(openingTag);
      const hasRole = HAS_A11Y_ROLE.test(openingTag);
      const hasAccessible = HAS_ACCESSIBLE.test(openingTag);

      const childStart = tagEnd + 1;
      const childWindow = src.slice(childStart, Math.min(src.length, childStart + 200));
      const hasTextChild = />[^<{]{2,}</.test(childWindow);

      if (!hasLabel && !hasTextChild && !hasAccessible) {
        const lineNum = src.slice(0, tagStart).split('\n').length;
        violations.push({
          file: relPath(file),
          line: lineNum,
          rule: 'missing-accessibility-label',
          message: `Interactive control without accessibilityLabel or visible text — add accessibilityLabel`,
        });
      }

      if (!hasRole && !hasAccessible) {
        const lineNum = src.slice(0, tagStart).split('\n').length;
        violations.push({
          file: relPath(file),
          line: lineNum,
          rule: 'missing-accessibility-role',
          message: `Interactive control without accessibilityRole — add accessibilityRole`,
        });
      }
    }
  }
  return violations;
}

// ─── Check 3: Icon-only controls without hitSlop ─────────────────────────────
// What this rule is for: a control whose only visible content is a glyph can be
// far smaller than the 44pt target floor, and hitSlop is how a small target
// still reaches it. A control that renders words or a thumbnail is sized by that
// content, so this rule has nothing to say about it.
//
// The first version decided "icon-only" by finding an icon and then the absence
// of text, where absence meant "no literal run of ten or more characters between
// tags". That is not the rule. It flagged <Text>Retry</Text> (5 characters),
// it flagged labels built from {t('…')} and accessibilityLabel={…} expressions,
// and it flagged whole rows and cover thumbnails. Every one of the ten controls
// it flagged on this tree rendered text or media, so the rule was measuring
// something other than its stated purpose.
//
// Icon-only, as measured now: the control renders a glyph, and renders no text
// and no media. The glyph set also now includes this app's own wrappers
// (AppIcon, HouseGlyphs), which the old pattern missed entirely - so the rule
// is narrower about what it calls icon-only and wider about which glyphs count.
/**
 * Can this control's own file prove it already meets the target floor?
 *
 * hitSlop exists to lift a control whose drawn content is smaller than 44pt. A
 * control that declares a 44x44 box - or names Control.hit / IconHitTarget,
 * which is the same decision made once in the design system - already meets it,
 * and padding around it would only steal touch area from its neighbours. This
 * reads the style body the opening tag references, in this file only. It is
 * deliberately conservative: a style built by a factory in another module, a
 * percentage or flex size, or a size computed at runtime stays unresolved, which
 * means the control stays flagged. Unproven is not the same as sufficient.
 */
function declaredTargetIsMet(openingTag, src) {
  if (/IconHitTarget\.|Control\.hit\b/.test(openingTag)) return true;

  // Any local style sheet in this file counts, not only one named exactly
  // `styles`. This app names them after what they lay out - tileStyles,
  // posterStyles, heroStyles - and a lookup that reads only `styles.` reports a
  // control with a declared 44pt box as missing its hitSlop. A false blocker is
  // how a gate loses the right to be obeyed.
  const names = [...openingTag.matchAll(/[A-Za-z0-9_$]*[Ss]tyles\.([A-Za-z0-9_]+)/g)].map((m) => m[1]);
  for (const name of names) {
    const body = styleBody(name, src);
    if (!body) continue;
    if (/IconHitTarget\.|Control\.hit\b/.test(body)) return true;

    const w = readNumeric(body, 'width') ?? readNumeric(body, 'minWidth');
    const h = readNumeric(body, 'height') ?? readNumeric(body, 'minHeight');
    if (w !== null && h !== null && w >= 44 && h >= 44) return true;
  }
  return false;
}

// Balanced-brace lookup of a StyleSheet entry body by key name.
function styleBody(name, src) {
  const keyMatch = new RegExp(`\\n\\s*${name}:\\s*\\{`).exec(src);
  if (!keyMatch) return null;
  let i = keyMatch.index + keyMatch[0].length - 1;
  let depth = 0;
  for (; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(keyMatch.index, i + 1);
    }
  }
  return null;
}

// A numeric literal assigned to a key, or null when the value is not a plain
// number (a token, a percentage, a computed value - none of which are provable
// from source text).
function readNumeric(body, key) {
  const m = new RegExp(`${key}:\\s*(\\d+(?:\\.\\d+)?)\\s*[,}]`).exec(body);
  return m ? Number(m[1]) : null;
}

function checkHitSlop(files) {
  const violations = [];
  const GLYPHS =
    /<Ionicons|<Icon|<MaterialIcons|<FontAwesome|<Entypo|<Feather|<MaterialCommunityIcons|<AppIcon|<HouseGlyph/;
  const TEXT_OR_MEDIA = /<Text|<AppText|<CachedImage|<Image|<Svg|<SvgUri|<SvgXml|<VideoView/;

  for (const file of files) {
    const src = readFileSync(file, 'utf-8');

    let match;
    PRESSABLE_OPEN.lastIndex = 0;
    while ((match = PRESSABLE_OPEN.exec(src)) !== null) {
      const tagStart = match.index;
      const tagEnd = findTagEnd(src, tagStart);
      if (tagEnd === -1) continue;
      const openingTag = src.slice(tagStart, tagEnd + 1);

      if (openingTag.endsWith('/>')) continue;

      const hasHitSlop = HAS_HITSLOP.test(openingTag);

      const childStart = tagEnd + 1;
      const childWindow = src.slice(childStart, Math.min(src.length, childStart + 300));
      const looksIconOnly = GLYPHS.test(childWindow) && !TEXT_OR_MEDIA.test(childWindow);

      if (looksIconOnly && !hasHitSlop && !declaredTargetIsMet(openingTag, src)) {
        const lineNum = src.slice(0, tagStart).split('\n').length;
        violations.push({
          file: relPath(file),
          line: lineNum,
          rule: 'missing-hitslop',
          message: `Icon-only control without hitSlop — add hitSlop to meet 44pt target`,
        });
      }
    }
  }
  return violations;
}

// ─── Check 4: Animations without reduced-motion handling ────────────────────
function checkReducedMotion(files) {
  const violations = [];
  for (const file of files) {
    if (isCameraSurface(file)) continue;
    const src = readFileSync(file, 'utf-8');

    // Only the code that produces the motion can honour the setting, so this is
    // the question the rule asks. Recording a scroll offset, or rendering an
    // opacity a parent animates, is reported by the file that computes the ramp.
    const producesMotion =
      MOTION_RUNS_DIRECTLY.test(src) || MOTION_RUNS_BY_INTERPOLATION.test(src);
    if (!producesMotion) continue;
    if (HAS_REDUCED_MOTION.test(src)) continue;

    violations.push({
      file: relPath(file),
      line: 1,
      rule: 'missing-reduced-motion',
      message: `This file runs an animation of its own - an animated style built from interpolate(), or an animation function - with no reduced-motion branch (useReducedMotion, useReducedMotionShared or useMotionConfig)`,
    });
  }
  return violations;
}

// ─── Check 5: Card-on-card composition (heuristic) ───────────────────────────
// Flags a Card/Surface component whose direct child is another Card/Surface.
function checkCardOnCard(files) {
  const violations = [];
  const CARD_PATTERN =
    /<(Card|Surface|FlagshipScreen|FlagshipCard|FlagshipPanel|View)\b[^>]*style[^>]*(?:backgroundColor|background)[^>]*>/g;

  for (const file of files) {
    const src = readFileSync(file, 'utf-8');

    // This is a heuristic — we look for nested styled containers with
    // backgroundColor in the same file. A precise check requires AST parsing.
    // We flag files where multiple nested backgroundColor surfaces appear in
    // close proximity (within 300 chars) as a warning, not a hard fail.
    let match;
    CARD_PATTERN.lastIndex = 0;
    const matches = [];
    while ((match = CARD_PATTERN.exec(src)) !== null) {
      matches.push(match.index);
    }

    for (let i = 0; i < matches.length - 1; i++) {
      const gap = matches[i + 1] - matches[i];
      if (gap < 300) {
        const lineNum = src.slice(0, matches[i]).split('\n').length;
        // Only flag as a warning — heuristic, not definitive
        violations.push({
          file: relPath(file),
          line: lineNum,
          rule: 'possible-card-on-card',
          message: `Possible nested surface composition — verify no card-on-card without distinct interaction/state boundary`,
        });
        i++; // skip ahead to avoid duplicate flags
      }
    }
  }
  return violations;
}

// ─── Check 6: FlashList performance (memoized renderItem, getItemType) ──────
// Audit §FlashList v2 / LIST_RENDERING_POLICY.md §3.1, §3.2:
// - renderItem must be wrapped in useCallback (not inline arrow)
// - Heterogeneous lists should use getItemType
function checkFlashListPerformance(files) {
  const violations = [];
  for (const file of files) {
    const src = readFileSync(file, 'utf-8');

    // Find all FlashList usage blocks
    const flashListPattern = /<FlashList\b[^>]*>/g;
    let match;
    while ((match = flashListPattern.exec(src)) !== null) {
      const tagStart = match.index;
      const windowEnd = Math.min(src.length, tagStart + 2000);
      const block = src.slice(tagStart, windowEnd);

      // Find the renderItem prop value within this FlashList block
      const renderItemMatch = block.match(
        /renderItem=\{?\(\{[^}]+\}\)\s*=>\s*\(?/
      );
      if (renderItemMatch) {
        const lineNum = src.slice(0, tagStart + renderItemMatch.index).split('\n').length;
        violations.push({
          file: relPath(file),
          line: lineNum,
          rule: 'inline-render-item',
          message: `FlashList renderItem is an inline arrow function — wrap in useCallback for cell recycling stability (LIST_RENDERING_POLICY.md §3.1)`,
        });
      }
    }
  }
  return violations;
}

// ─── Check 7: Department coverage — verify golden route screens exist ───────
// Audit 15 §Golden routes: verify that all department golden route screens
// are present in the codebase. Missing screens are P1 (flagship blocker).
function checkDepartmentCoverage(files) {
  const violations = [];
  const screenFiles = files.filter((f) => f.includes('/screens/') || f.includes('\\screens\\'));

  const goldenRoutes = [
    { name: 'HomeScreen', file: 'HomeScreen.tsx', dept: 'Core/Discovery' },
    { name: 'GlobalSearchScreen', file: 'GlobalSearchScreen.tsx', dept: 'Core/Search' },
    { name: 'ItemDetailScreen', file: 'ItemDetailScreen.tsx', dept: 'Commerce/PDP' },
    { name: 'SellScreen', file: 'SellScreen.tsx', dept: 'Sell' },
    { name: 'CreateCameraScreen', file: 'CreateCameraScreen.tsx', dept: 'Poster/Camera' },
    { name: 'PosterViewerScreen', file: 'PosterViewerScreen.tsx', dept: 'Poster/Viewer' },
    { name: 'MyProfileScreen', file: 'MyProfileScreen.tsx', dept: 'Profile/Self' },
    { name: 'UserProfileScreen', file: 'UserProfileScreen.tsx', dept: 'Profile/Other' },
    { name: 'SettingsScreen', file: 'SettingsScreen.tsx', dept: 'Settings' },
    { name: 'InboxScreen', file: 'InboxScreen.tsx', dept: 'Inbox' },
    { name: 'ChatScreen', file: 'ChatScreen.tsx', dept: 'Chat' },
    { name: 'CheckoutScreen', file: 'CheckoutScreen.tsx', dept: 'Checkout' },
    { name: 'AuctionHomeScreen', file: 'AuctionHomeScreen.tsx', dept: 'Auction' },
    { name: 'AuctionDetailScreen', file: 'AuctionDetailScreen.tsx', dept: 'Auction/Detail' },
    { name: 'SellerHubScreen', file: 'SellerHubScreen.tsx', dept: 'Seller Hub' },
    { name: 'AssetDetailScreen', file: 'AssetDetailScreen.tsx', dept: 'Co-Own/Asset' },
    { name: 'TradeScreen', file: 'TradeScreen.tsx', dept: 'Co-Own/Trade' },
    { name: 'PortfolioScreen', file: 'PortfolioScreen.tsx', dept: 'Co-Own/Portfolio' },
    { name: 'WalletScreen', file: 'WalletScreen.tsx', dept: 'Wallet' },
  ];

  for (const route of goldenRoutes) {
    const found = screenFiles.some((f) => f.endsWith(route.file));
    if (!found) {
      violations.push({
        file: `src/screens/${route.file}`,
        line: 0,
        rule: 'missing-golden-route',
        message: `Golden route screen missing: ${route.name} (${route.dept}) — audit 15 requires this screen for visual QA coverage`,
      });
    }
  }
  return violations;
}

// ─── Check 9: Screenshot baseline presence (P0.6 release gate) ──────────────
// Audit 15 §Golden routes / P0.6: a green build requires committed, approved
// visual baselines. This check fails when no baseline directory exists or when
// the baselines do not cover every department golden route.
function checkScreenshotBaselines() {
  const violations = [];
  const expectedRoutePrefixes = [
    'golden-home',
    'golden-search',
    'golden-pdp',
    'golden-sell',
    'golden-profile',
    'golden-settings',
    'golden-inbox',
    'golden-chat',
    'golden-auction',
    'golden-seller-hub',
    'golden-coown',
    'golden-poster',
  ];

  if (!existsSync(SCREENSHOT_BASELINE_DIR)) {
    violations.push({
      file: 'src/__tests__/__screenshots__/',
      line: 0,
      rule: 'missing-screenshot-baselines',
      message:
        'No screenshot baselines found. Run `maestro test .maestro/golden-route-screenshots.yml` ' +
        'on the target device matrix, review against the optical rubric, then commit baselines ' +
        'to src/__tests__/__screenshots__/. A green build requires approved visual baselines (P0.6).',
    });
    return violations;
  }

  const files = readdirSync(SCREENSHOT_BASELINE_DIR).filter((f) =>
    /\.(png|jpg|jpeg)$/i.test(f)
  );
  if (files.length === 0) {
    violations.push({
      file: 'src/__tests__/__screenshots__/',
      line: 0,
      rule: 'empty-screenshot-baselines',
      message:
        'Screenshot baseline directory exists but contains no images. ' +
        'Capture and commit approved baselines (P0.6).',
    });
    return violations;
  }

  const missing = expectedRoutePrefixes.filter(
    (prefix) => !files.some((f) => f.startsWith(prefix))
  );
  for (const route of missing) {
    violations.push({
      file: `src/__tests__/__screenshots__/${route}-*.png`,
      line: 0,
      rule: 'missing-golden-route-baseline',
      message: `Missing golden-route baseline: ${route}. Re-run the Maestro flow and commit the missing screenshot (P0.6).`,
    });
  }

  // Size check: a real screenshot is at least ~1000 bytes. A 1×1 placeholder
  // PNG is ~67–70 bytes, so anything below 1000 bytes is treated as a
  // placeholder rather than an approved visual baseline (P0.6).
  const MIN_BASELINE_BYTES = 1000;
  for (const file of files) {
    const fullPath = join(SCREENSHOT_BASELINE_DIR, file);
    let size = 0;
    try {
      size = statSync(fullPath).size;
    } catch {
      // Unreadable file — skip; presence is already validated above.
      continue;
    }
    if (size < MIN_BASELINE_BYTES) {
      violations.push({
        file: `src/__tests__/__screenshots__/${file}`,
        line: 0,
        rule: 'placeholder-screenshot-baseline',
        message: `Baseline ${file} is only ${size} bytes — expected a real screenshot, not a placeholder`,
      });
    }
  }
  return violations;
}

// ─── Check 8: Experiment framework presence ─────────────────────────────────
// Audit 15 §Metrics/Experiments: verify that an experiment/metrics framework
// exists for tracking production metrics per release.
function checkExperimentFramework(files) {
  const violations = [];
  const hasMetricsFile = files.some((f) =>
    /metrics|experiment|analytics/i.test(f) &&
    /\.(ts|tsx)$/.test(f) &&
    !f.includes('__tests__')
  );

  if (!hasMetricsFile) {
    violations.push({
      file: 'src/',
      line: 0,
      rule: 'missing-experiment-framework',
      message: `No metrics/experiment/analytics framework file found — audit 15 requires production metrics tracking (discovery, sell, poster, PDP, seller, performance)`,
    });
  }
  return violations;
}

// ─── Main ───────────────────────────────────────────────────────────────────
/**
 * --src points the scan at another directory. A rule that can only ever run
 * over the whole app cannot be tested against the case that must stay flagged
 * and the case that must not be, so the target is a parameter and the app is
 * its default.
 */
function scanRoot(argv) {
  const at = argv.indexOf('--src');
  if (at === -1) return SRC;
  const value = argv[at + 1];
  if (!value || value.startsWith('--')) {
    console.error('visual-gates: --src needs a directory path.');
    process.exit(2);
  }
  return resolve(value);
}

function main() {
  // Enforcement (AGENTS.md §31.7): the gate FAILS on P0 by default so the
  // build loop actually enforces the visual constitution. `--report` opts
  // into the old warn-only behaviour for local exploration. `--strict` is
  // retained as an alias for the default strict behaviour for back-compat.
  const report = process.argv.includes('--report');
  const strict = !report; // default strict; --report disables it

  const files = walk(scanRoot(process.argv));

  const colorViolations = checkHardcodedColors(files);
  const a11yViolations = checkAccessibility(files);
  const hitSlopViolations = checkHitSlop(files);
  const motionViolations = checkReducedMotion(files);
  const cardViolations = checkCardOnCard(files);
  const flashListViolations = checkFlashListPerformance(files);
  const coverageViolations = checkDepartmentCoverage(files);
  const experimentViolations = checkExperimentFramework(files);
  const baselineViolations = checkScreenshotBaselines();

  const p0Violations = [
    ...colorViolations,
    ...a11yViolations.filter((v) => v.rule === 'missing-accessibility-label'),
    ...baselineViolations,
  ];

  const p1Violations = [
    ...a11yViolations.filter((v) => v.rule === 'missing-accessibility-role'),
    ...hitSlopViolations,
    ...motionViolations,
    ...flashListViolations,
    ...coverageViolations,
    ...experimentViolations,
  ];

  const warnings = cardViolations;

  // Report
  console.log('\n=== Visual Release Gates ===\n');

  // A gate that hides 23 of its own 53 blockers cannot be acted on. Violations
  // are printed in full and grouped by rule first, so the work is countable
  // rather than a headline number.
  const byRule = (violations) => {
    const counts = new Map();
    for (const violation of violations) counts.set(violation.rule, (counts.get(violation.rule) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  };

  const printViolations = (label, violations, level) => {
    if (violations.length === 0) return;
    level(`${label}: ${violations.length}\n`);
    const grouped = byRule(violations);
    if (grouped.length > 1) {
      for (const [rule, count] of grouped) level(`  ${count} x [${rule}]`);
      level('');
    }
    for (const v of violations) {
      level(`  ${v.file}:${v.line} [${v.rule}] ${v.message}`);
    }
  };

  const jsonAt = process.argv.indexOf('--json');
  if (jsonAt !== -1) {
    const jsonArg = process.argv[jsonAt + 1];
    if (!jsonArg || jsonArg.startsWith('--')) {
      console.error('visual-gates: --json needs an output file path.');
      process.exit(2);
    }
    const jsonPath = resolve(process.cwd(), jsonArg);
    writeFileSync(
      jsonPath,
      `${JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          mode: strict ? 'strict' : 'report',
          filesScanned: files.length,
          p0: p0Violations,
          p1: p1Violations,
          warnings,
        },
        null,
        2
      )}\n`,
    );
    console.log(`\n-> findings written to ${jsonPath}`);
  }

  printViolations('P0 violations', p0Violations, strict ? console.error : console.warn);
  printViolations('P1 violations', p1Violations, console.warn);

  if (warnings.length > 0) {
    console.warn(`\nWarnings (heuristic): ${warnings.length}\n`);
    for (const v of warnings.slice(0, 15)) {
      console.warn(`  ${v.file}:${v.line} [${v.rule}] ${v.message}`);
    }
    if (warnings.length > 15) {
      console.warn(`  ... and ${warnings.length - 15} more warnings`);
    }
  }

  // Summary
  console.log('\n=== Summary ===');
  console.log(`  Files scanned: ${files.length}`);
  console.log(`  P0 violations: ${p0Violations.length}`);
  console.log(`  P1 violations: ${p1Violations.length}`);
  console.log(`  Warnings: ${warnings.length}`);
  console.log(`  Mode: ${strict ? 'strict (fail on P0)' : 'report (warn only)'}`);

  if (strict && p0Violations.length > 0) {
    console.error(
      '\n✗ visual-gates: P0 violations found — fix before merge.\n' +
        '  (AGENTS.md §31.7: the visual release gate is enforced by default.\n' +
        '   Run with --report for warn-only local exploration.)\n'
    );
    process.exit(1);
  }

  if (p0Violations.length === 0 && p1Violations.length === 0) {
    console.log('\n✓ visual-gates: No violations found.');
  } else if (report) {
    console.log(
      `\n~ visual-gates: ${p0Violations.length} P0, ${p1Violations.length} P1 reported (--report mode; default would fail on P0).`
    );
  } else {
    console.log(
      `\n~ visual-gates: ${p0Violations.length} P0, ${p1Violations.length} P1 reported.`
    );
  }
  process.exit(0);
}

main();
