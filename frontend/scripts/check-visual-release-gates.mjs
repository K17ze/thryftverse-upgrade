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
 *   - The gate also audits its own permissions. A colour-surface permission that matches no file in the
 *     tree is reported — on the console and in `--json` — and is never enforced: a stale permission is a
 *     bookkeeping defect, and stopping a merge for one would block unrelated work over a name that
 *     outlived the thing it named.
 *   - The colour rule does not apply to test harnesses. That is a scope decision with a measured reason
 *     in `visualGatePermissions.mjs`; the other rules still scan test files, and whether they should is
 *     recorded as an open question rather than settled here.
 *
 * Run via: npm run check:visual-gates            (strict, fails on P0)
 *          npm run check:visual-gates:report     (warn-only)
 */

import { readFileSync, readdirSync, statSync, existsSync, writeFileSync } from 'fs';
import { join, resolve, relative } from 'path';

const ROOT = resolve(import.meta.dirname, '..');
const SRC = join(ROOT, 'src');
const SCREENSHOT_BASELINE_DIR = join(SRC, '__tests__', '__screenshots__');

// The permission list for the colour rule, and the file set every check here walks, are not declared in
// this file. They live in `visualGatePermissions.mjs`, which `dump-all-violations.mjs` imports too. Two
// copies of one allow-list is how this gate and that script ended up reporting different counts for the
// same tree; see the header of that file for the measurement that reduced it from 75 entries to 31.
import {
  EXEMPT_SURFACE_PATTERNS,
  TOKEN_SOURCE_FILES,
  isTestHarness,
  walkSourceFiles,
} from './visualGatePermissions.mjs';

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

function isCameraSurface(filePath) {
  return EXEMPT_SURFACE_PATTERNS.some((p) => p.test(filePath));
}

function relPath(filePath) {
  return relative(ROOT, filePath).replace(/\\/g, '/');
}

// ─── Check 1: Hardcoded colors ──────────────────────────────────────────────
function checkHardcodedColors(files) {
  const violations = [];
  for (const file of files) {
    if (TOKEN_SOURCE_FILES.has(file)) continue;
    if (isCameraSurface(file)) continue;
    // A test harness is not a product surface: `isTestHarness` carries the reason.
    if (isTestHarness(file)) continue;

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
 * over {expressions}, strings, arrow functions, and comments.
 *
 * Comments are handled first, and at every depth. They used to be handled last, and only
 * when braceDepth > 0 — but a comment between two attributes sits at depth 0, which is
 * where a reviewer writes them, and there the '>' tests ran first: a '>' in prose ended the
 * tag early and an apostrophe in prose opened a string that ran to the next one in the
 * file. Both truncate the tag the caller then reads for accessibility props, which turns a
 * declared `decorative` or `accessibilityLabel` into a reported violation.
 */
function findTagEnd(src, startPos) {
  let i = startPos;
  const len = src.length;
  while (i < len && /[a-zA-Z0-9_.]/.test(src[i])) i++;
  let braceDepth = 0, parenDepth = 0, bracketDepth = 0;
  while (i < len) {
    const ch = src[i], next = src[i + 1];
    if (ch === '/' && next === '*') { i += 2; while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
    if (ch === '/' && next === '/') { while (i < len && src[i] !== '\n') i++; continue; }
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

      const subtree = jsxSubtree(src, tagEnd);
      // "Shows words", in React Native, means a <Text> element inside the control.
      // The first version looked for literal copy between tags (/>[^<{]{2,}</) inside
      // a fixed 200-character window, which cannot see a dynamic child:
      // <Text style={…}>{cond ? 'a' : 'b'}</Text> or <Text>{t('key')}</Text> reads as
      // "no text" to that pattern. Measured 2026-11-10: two P0 findings on this tree
      // — CollectionDetailScreen:432 and ManageCollectionItemsScreen:239 — were retry
      // controls whose child is exactly that shape. The controls do render words; the
      // rule could not see them, and a P0 that is not real costs more attention than
      // a P1 that is.
      const hasTextChild =
        />[^<{]{2,}</.test(subtree) ||
        /<Text[\s/>]/.test(subtree);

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

/**
 * The JSX a control element actually contains.
 *
 * Walk forward from the end of the control's opening tag to that element's own
 * closing tag, counting nested element opens and closes. A fixed character window
 * was the first version's stand-in for this, and the window is what made the rule
 * wrong: a row whose words sit behind 300 characters of styles, a wrapper View and
 * a glyph was read as icon-only. Measured 2026-11-10 — of the 11 `missing-hitslop`
 * findings on this tree, several (PinnedMessageBar:40, CheckoutPaymentSelector:42,
 * ListingModeSelector:78) are rows that render text deeper than any window. A rule
 * that samples the first 300 characters of a subtree is not asking the question it
 * claims to ask.
 *
 * Bounded by CAP: a control whose subtree is larger than that is a layout, and the
 * rule stops rather than crawling a screen.
 */
function jsxSubtree(src, tagEnd) {
  const CAP = 8000;
  const limit = Math.min(src.length, tagEnd + CAP);
  let i = tagEnd + 1;
  let depth = 0;
  while (i < limit) {
    if (src[i] !== '<') {
      i += 1;
      continue;
    }
    const m = /^<\s*(\/)?\s*([A-Za-z][A-Za-z0-9_.]*)/.exec(src.slice(i, i + 96));
    if (!m) {
      i += 1;
      continue;
    }
    const inner = findTagEnd(src, i);
    if (inner === -1) {
      i += 1;
      continue;
    }
    if (m[1] === '/') {
      if (depth === 0) return src.slice(tagEnd + 1, i);
      depth -= 1;
      i = inner + 1;
      continue;
    }
    if (src[inner - 1] !== '/') depth += 1;
    i = inner + 1;
  }
  return src.slice(tagEnd + 1, limit);
}

/**
 * Text components this repository actually has, found by what they render.
 *
 * The rule below needs to know when a control renders words. The first version listed the names it
 * expected — `Text`, `AppText` — and that list is only true of the components someone happened to
 * think of. This tree renders text through aliases: `Meta`, `Body`, `BodyEmphasis` and the rest are
 * exported by `components/ui/Text.tsx`, and a control that composes a row out of them reads, to a
 * name list, as icon-only. Measured 2026-11-10: `OrderHistoryRow.tsx:198` and `:250` were reported
 * as missing an accessible hit area while rendering the words "Receipt" and "View asset" through
 * `Meta`. A rule that finds text by name is not finding text.
 *
 * So the names are derived instead: a module is a text module if the code of one of its exported
 * components renders `<Text` / `<AppText` (or `React.createElement(Text`), and the component names it
 * exports are text-bearing — but only where this tree actually writes the name as an element, so data
 * constants exported from the same file are not treated as components. Nothing here is a hand-written
 * list of aliases; the names found are written into the `--json` artifact so the rule says what it
 * actually looked for.
 *
 * Known limit: the definition window is bounded, so a text component whose render body starts further
 * than WINDOW characters after its declaration is missed, and a component that renders text only
 * through a further indirection is missed too. A missed alias produces a finding, not a silent pass.
 */
function discoverTextComponentNames(files) {
  const WINDOW = 4000;
  const candidates = new Set();
  const usedAsJsx = new Set();
  const DECL = /export\s+(?:async\s+)?(?:function\s+([A-Z][A-Za-z0-9_]*)|const\s+([A-Z][A-Za-z0-9_]*)(?:\s*:[^=]+)?=|type\s+([A-Z][A-Za-z0-9_]*))|export\s*\{([^}]*)\}/g;
  const RENDERS_TEXT = /<[A-Za-z0-9_]*Text[\s/>]|React\.createElement\(\s*[A-Za-z0-9_]*Text\b/;
  const JSX_OPEN = /<\s*([A-Z][A-Za-z0-9_]*)[\s/>]/g;
  for (const file of files) {
    const src = readFileSync(file, 'utf-8');
    let m;
    JSX_OPEN.lastIndex = 0;
    while ((m = JSX_OPEN.exec(src)) !== null) usedAsJsx.add(m[1]);
    if (!RENDERS_TEXT.test(src)) continue;
    DECL.lastIndex = 0;
    while ((m = DECL.exec(src)) !== null) {
      const direct = m[1] ?? m[2];
      if (direct) {
        const body = src.slice(m.index, Math.min(src.length, m.index + WINDOW));
        if (RENDERS_TEXT.test(body)) candidates.add(direct);
        continue;
      }
      if (m[3]) continue; // a type is not a component
      const clause = m[4];
      if (!clause) continue;
      const body = src.slice(0, Math.min(src.length, m.index + WINDOW));
      if (!RENDERS_TEXT.test(body)) continue;
      for (const part of clause.split(',')) {
        const name = part.split(/\s+as\s+/).pop().trim();
        if (/^[A-Z][A-Za-z0-9_]*$/.test(name)) candidates.add(name);
      }
    }
  }
  // A name only counts if this tree actually writes it as an element. That is what keeps data
  // constants out of a component list: `EMPTY_PRESET_NO_MESSAGES` and `SELLER_BADGES` are exported
  // from files that render text, but nothing ever renders `<SELLER_BADGES>`, and a constant is not a
  // component. A SCREAMING_SNAKE name is dropped for the same reason: this codebase names components
  // in CamelCase and data in capitals.
  const names = new Set();
  for (const name of candidates) {
    if (!usedAsJsx.has(name)) continue;
    if (/^[A-Z0-9_]+$/.test(name)) continue;
    names.add(name);
  }
  return names;
}

function checkHitSlop(files) {
  const violations = [];
  const GLYPHS =
    /<Ionicons|<Icon|<MaterialIcons|<FontAwesome|<Entypo|<Feather|<MaterialCommunityIcons|<AppIcon|<HouseGlyph/;
  const textNames = discoverTextComponentNames(files);
  const baseNames = ['Text', 'AppText', 'CachedImage', 'Image', 'Svg', 'SvgUri', 'SvgXml', 'VideoView'];
  const aliasSource = [...textNames]
    .filter((n) => !baseNames.includes(n))
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .sort();
  // The alternation is built from a list that can legitimately be empty - a fixture or a small subtree
  // with no text components in it. Splicing an empty string into `(?:a|b|)` makes the group match the
  // empty string, so `<Ionicons` "contains text" and the rule silently stops reporting anything. Names
  // are joined only when there are names.
  const TEXT_OR_MEDIA = new RegExp(
    `<(?:${[...baseNames, ...aliasSource].join('|')})`,
  );
  checkHitSlop.textComponentNames = textNames;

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

      const subtree = jsxSubtree(src, tagEnd);
      const looksIconOnly = GLYPHS.test(subtree) && !TEXT_OR_MEDIA.test(subtree);

      if (looksIconOnly && !hasHitSlop && !declaredTargetIsMet(openingTag, src)) {
        const lineNum = src.slice(0, tagStart).split('\n').length;
        violations.push({
          file: relPath(file),
          line: lineNum,
          rule: 'missing-hitslop',
          message: `Icon-only control without hitSlop — add hitSlop to meet 44pt target (glyph found: ${
            (subtree.match(GLYPHS) ?? [''])[0]
          })`,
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

// ─── Check 7: Department coverage — does each department have a real surface? ─
// Audit 15 §Golden routes: verify that each department's golden route surface is present and reachable.
// Missing surfaces are P1 (flagship blocker).
//
// Rewritten 2026-11-10. This rule used to look only for a filename under src/screens/, and that stopped
// being true for two departments. Core/Search is served by VisualSearchScreen and
// ConversationalSearchScreen, both registered in src/navigation/AppNavigator.tsx:463 and :544. The
// camera / creation surface is the CreatorStudio route, which the navigator loads from
// src/creator/index.ts → src/creator/studio/CreatorStudioShell.tsx:31, with the viewfinder itself in
// src/creator/capture/CreatorCamera.tsx. Those departments are not missing; they moved out of the one
// directory the rule was reading. A coverage rule that reads one directory reports a moved department as
// an absent one, and it stayed green for the other seventeen only because those filenames never changed.
// A department now counts as covered when its route is registered in a navigator or the surface file
// recorded here exists.
function checkDepartmentCoverage(files, sourceRoot) {
  const violations = [];
  const registeredRoutes = new Set();
  for (const nav of ['navigation/AppNavigator.tsx', 'navigation/TabNavigator.tsx']) {
    const navPath = join(sourceRoot, nav);
    if (!existsSync(navPath)) continue;
    for (const m of readFileSync(navPath, 'utf-8').matchAll(/\.Screen\s+name="([A-Za-z0-9_]+)"/g)) {
      registeredRoutes.add(m[1]);
    }
  }

  checkDepartmentCoverage._registered = registeredRoutes.size;
  const goldenRoutes = [
    { name: 'HomeScreen', file: 'HomeScreen.tsx', dept: 'Core/Discovery' },
    { name: 'VisualSearchScreen + ConversationalSearchScreen', routes: ['VisualSearch', 'ConversationalSearch'], file: 'VisualSearchScreen.tsx', dept: 'Core/Search' },
    { name: 'ItemDetailScreen', file: 'ItemDetailScreen.tsx', dept: 'Commerce/PDP' },
    { name: 'SellScreen', file: 'SellScreen.tsx', dept: 'Sell' },
    { name: 'CreatorStudioScreen (camera surface: CreatorCamera)', routes: ['CreatorStudio'], file: 'CreatorStudioShell.tsx', dept: 'Poster/Camera' },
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
    const hasRoute = (route.routes ?? []).some((name) => registeredRoutes.has(name));
    const hasFile = files.some((f) => f.endsWith(route.file));
    if (hasRoute || hasFile) continue;
    const how = [
      (!route.routes || route.routes.some((name) => registeredRoutes.has(name)))
        ? null
        : `no route named ${route.routes.map((r) => `"${r}"`).join(' or ')} is registered in AppNavigator/TabNavigator`,
      hasFile ? null : `no file named ${route.file} exists under src`,
    ].filter(Boolean).join('; ');
    violations.push({
      file: `src/screens/${route.file}`,
      line: 0,
      rule: 'missing-golden-route',
      message: `Golden route surface missing for ${route.dept}: ${how} — audit 15 requires this department to have a reachable surface for visual QA coverage`,
    });
  }
  return violations;
}
checkDepartmentCoverage.registeredRoutes = () => checkDepartmentCoverage._registered ?? 0;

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

// ─── Check 9b: the two readers of the baseline layout agree ─────────────────
// Two different tools decide what a "baseline" is, and they do not read the same
// place:
//
//   this gate (SCREENSHOT_BASELINE_DIR, line 39)  → src/__tests__/__screenshots__/
//   reg-suit (regconfig.json:3-5)                 → src/__tests__/__screenshots__/expected
//   __tests__/visualRegressionPlan.test.ts        → …__screenshots__/expected
//
// Measured 2026-11-10: 12 committed `golden-*-baseline.png` files sit at the top
// level and satisfy the P0.6 check above, while `expected/` contains only
// `.gitkeep`. So the release gate reports "approved visual baselines present"
// while the comparison pipeline those baselines exist to feed has nothing to
// compare against, and the two baseline-content tests in visualRegressionPlan
// skip themselves (`baselinesExist` is false). The gate is passing on files the
// pipeline will never read.
//
// Reported as a warning rather than a P0. The fix is a decision, not a typo:
// moving the captures into `expected/` also turns on `expectBaseline()` across
// visualRegressionPlan's screen+state matrix, which asks for a different naming
// grammar (`HomeScreen-loading.png`) than the manifest's (`golden-home`,
// src/__tests__/visual-baseline-manifest.json:36-40). Reconciling the two needs a
// capture run on a device, which is not available here. Until then this stays
// visible instead of silent.
function checkBaselineLayout() {
  const warnings = [];
  const isImage = (f) => /\.(png|jpg|jpeg)$/i.test(f);
  if (!existsSync(SCREENSHOT_BASELINE_DIR)) return warnings;

  const topLevel = readdirSync(SCREENSHOT_BASELINE_DIR).filter(isImage);
  const expectedDir = join(SCREENSHOT_BASELINE_DIR, 'expected');
  const expected = existsSync(expectedDir) ? readdirSync(expectedDir).filter(isImage) : [];

  if (topLevel.length > 0 && expected.length === 0) {
    warnings.push({
      file: 'src/__tests__/__screenshots__/',
      line: 0,
      rule: 'baseline-layout-split',
      message:
        `${topLevel.length} baseline image(s) are in the directory this gate reads, and ` +
        `reg-suit's expected/ directory holds ${expected.length}. P0.6 counts baselines that the ` +
        `visual comparison pipeline cannot see. Reconcile the layout (see the comment above) or ` +
        `point both readers at one directory.`,
    });
  }
  return warnings;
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
// ─── Check 10: Feature-local severity banner family (GAP-CMP-04) ───────────
// The inline status banner is components/ui/AppInlineBanner — one component,
// five severity variants (Design.md micro spec; the reference systems name one
// `banner` family the same way). A feature-local file named *Banner* that
// draws a severity surface for itself — a `<sev>Subtle` fill paired with its
// `<sev>Border` outline — is a second hand-drawn instance of that family, and
// this rule names it. Compliance has exactly two honest forms: consume the
// primitive (severity rendering then lives in one file), or carry an
// exemption below stating why the surface is not the banner grammar. The
// register is a ratchet in the FLOOR_REGISTER style: reasons must be
// specific, entries are deleted when their surface migrates, and an
// unregistered hand-drawn banner is a finding. Wave 35 (2026-11-14): the
// seven copy-only consumers left no findings; the four entries below are the
// documented exemptions, not a backlog to wave through.
const SEVERITY_SURFACE_PAIRS = [
  ['warningSubtle', 'warningBorder'],
  ['dangerSubtle', 'dangerBorder'],
  ['successSubtle', 'successBorder'],
  ['brandSubtle', 'brandBorder'],
];

const BANNER_FAMILY_REGISTER = [
  'components/checkout/PaymentStateBanner.tsx', // a payment *stage panel*, not an inline strip: accent bar + bounded-pulse stage dot + copy per the five checkoutFlow payment stages — a lifecycle panel that already draws the canonical severity trios; its stages are not the banner severity enum
  'components/coown/CoOwnReconciliationBanner.tsx', // draws the inset severity grammar already, at the 20pt glyph band with bodyStrong title type and a hairline 48pt Contact action — a typographic scale the primitive does not own yet; its move belongs to the render-backed restyle pass that carries the 20pt band (Design.md micro spec), not to a copy-only extraction
  'components/orders/EscrowBanner.tsx', // held-money trust card: a constant success identity (StatusIconChip success disc, Radius.lg) named by resolveEscrowReleaseState's order-row evidence — not a mutable severity surface; its move belongs to the orders-surface pass
  'components/portfolio/PortfolioPartialBanner.tsx', // advisory block with a multi-line body and a quiet transparent 44pt text action (finding 23 design); its geometry lives in portfolioScreenStyles shared with the position rows below it
  'components/orders/EtaBanner.tsx', // in-transit ETA info card: a brand-accent identity surface (StatusIconChip car disc, Radius.lg, label/value/service triplet), not a mutable severity strip — the same order-detail card family as the registered EscrowBanner; its move belongs to the orders-surface pass
  'components/orders/InspectionBanner.tsx', // delivered confirmation panel: a status card carrying two stacked full-width 48pt action buttons plus a footnote — a decision surface, not an inline status strip; its move belongs to the orders-surface pass with its siblings
];

function checkBannerFamily(files) {
  const findings = [];
  for (const file of files) {
    const rel = relPath(file);
    if (rel.includes('components/ui/')) continue; // ui primitives draw severity — that is their job
    const name = rel.split('/').pop() ?? '';
    if (!/Banner[A-Za-z0-9]*\.tsx$/.test(name)) continue; // name-gated: the rule is about the banner family
    let src;
    try {
      src = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const drawsSeveritySurface = SEVERITY_SURFACE_PAIRS.some(
      ([fill, border]) => src.includes(`colors.${fill}`) && src.includes(`colors.${border}`),
    );
    if (!drawsSeveritySurface) continue;
    if (src.includes('AppInlineBanner')) continue; // consumes the primitive: severity renders in one place
    if (BANNER_FAMILY_REGISTER.some((entry) => rel.endsWith(entry))) continue; // documented exemption
    findings.push({
      file: rel,
      line: 1,
      rule: 'feature-local-banner-geometry',
      message:
        'draws a severity fill+outline surface inside a Banner-named file; render it through components/ui/AppInlineBanner or add a named exemption with a reason to the register',
    });
  }
  return findings;
}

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

  const sourceRoot = scanRoot(process.argv);
  const files = walkSourceFiles(sourceRoot);

  // Self-audit of the gate's own permissions. An exemption that matches no file is a note left behind by a
  // file that has gone: a bookkeeping defect, not a product defect. It is reported on every run and never
  // fails the build, because a merge should not stop over a name in a list that outlived the thing it
  // named. The deeper audit — dead / inert / redundant / uniquely-permitting, with the coverage proof that
  // a reduction changes nothing — is `.flagship/scripts/colour-gate-exemption-audit.cjs`.
  const stalePermissions = EXEMPT_SURFACE_PATTERNS.filter((p) => !files.some((f) => p.test(f)));

  const colorViolations = checkHardcodedColors(files);
  const a11yViolations = checkAccessibility(files);
  const hitSlopViolations = checkHitSlop(files);
  const motionViolations = checkReducedMotion(files);
  const cardViolations = checkCardOnCard(files);
  const flashListViolations = checkFlashListPerformance(files);
  const coverageViolations = checkDepartmentCoverage(files, sourceRoot);
  const experimentViolations = checkExperimentFramework(files);
  const baselineViolations = checkScreenshotBaselines();
  const bannerFamilyViolations = checkBannerFamily(files);

  const p0Violations = [
    ...colorViolations,
    ...a11yViolations.filter((v) => v.rule === 'missing-accessibility-label'),
    ...baselineViolations,
    // Ratchet, applied the same way `undeclared-icon-intent` was: the rule's count reached zero
    // through real fixes and better detection, so it moves up a level and blocks a regression instead
    // of sitting in a band the build already ignores. Measured across this campaign: 11 findings
    // (wave 15) → 6 (wave 16) → 0 (wave 17, 2026-11-10), where the last step was two controls given
    // derived hit areas, two that turned out to render text through `Meta` (a false positive), one
    // whose style already declares `Control.hit`, and one labelled full-width button.
    ...hitSlopViolations,
  ];

  const p1Violations = [
    ...a11yViolations.filter((v) => v.rule === 'missing-accessibility-role'),
    ...motionViolations,
    ...flashListViolations,
    ...coverageViolations,
    ...experimentViolations,
    // GAP-CMP-04 (wave 35): the banner family sits at P1 — a new hand-drawn
    // severity banner is a structural duplication of an owned primitive, not a
    // rendered-surface defect. Findings are only the unregistered ones; the
    // four exemptions print through --json and stay visible in the record.
    ...bannerFamilyViolations,
  ];

  const warnings = [
    ...cardViolations,
    ...checkBaselineLayout(),
  ];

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
          // The hit-area rule states which text components it treated as text. A rule that silences a
          // finding because it "found text" has to show what it found; otherwise the absence of a
          // finding is not evidence about the tree.
          heuristics: {
            hitslop_text_component_names: [...(checkHitSlop.textComponentNames ?? [])].sort(),
            // Same reason: the department-coverage rule now reads navigator registrations as well as
            // filenames, so the artifact states how many routes it could actually see.
            navigator_routes_registered: checkDepartmentCoverage.registeredRoutes(),
            // Same reason for the banner-family rule: a finding-free run only
            // means something when the artifact names which surfaces the rule
            // let through and why.
            banner_family_register: BANNER_FAMILY_REGISTER,
          },
          // The gate reports on itself as well: how many permissions it is carrying, how many of them match
          // nothing in the tree, and how many files the colour rule skipped because they are test harnesses.
          // A stale permission is not a finding, but it belongs in the artifact, not only on a console.
          selfAudit: {
            colourSurfacePermissions: EXEMPT_SURFACE_PATTERNS.length,
            permissionsMatchingNoFile: stalePermissions.map(String),
            testHarnessFilesSkippedByColourRule: files.filter(isTestHarness).length,
          },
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

  if (stalePermissions.length > 0) {
    console.log('\n=== Permissions that permit nothing ===');
    for (const p of stalePermissions) console.log(`  ${p}`);
    console.log('  Reported, not enforced. Each one names a surface that is not in the tree this run scanned;');
    console.log('  delete it from visualGatePermissions.mjs, or bring back the surface it was written for.');
  }

  // Summary
  console.log('\n=== Summary ===');
  console.log(`  Files scanned: ${files.length}`);
  console.log(`  Colour-surface permissions in force: ${EXEMPT_SURFACE_PATTERNS.length} (${stalePermissions.length} matching no file)`);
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
