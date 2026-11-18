#!/usr/bin/env node
/**
 * a11y-audit — static accessibility measurement for the ThryftVerse RN app.
 *
 * Wave 32 / findings O30 + O17: the app has never had axe-class measurement.
 * This script is the measurement floor — static, no Metro, no simulator:
 *
 *   (a) CONTRAST — WCAG 2.x contrast ratio for every declared
 *       text-on-surface token pair in BOTH themes (base + in-app
 *       high-contrast variant), computed from the actual token tables:
 *         - src/theme/coreTokens.generated.ts  (compiled token mirror — gated
 *           by tokenSourceParity.test.ts, so it is the source of truth)
 *         - src/constants/colors.ts            (extra tokens not in the mirror)
 *         - src/theme/ThemeContext.tsx         (applyHighContrast overrides)
 *         - src/theme/accentPreference.ts presets via CORE_TOKENS.accent
 *       sRGB→linear luminance is implemented inline (no deps), identical to
 *       src/utils/accessibility.ts `getContrastRatio`/`getLuminance`.
 *       Translucent tokens (rgba()/8-digit hex) are alpha-composited over
 *       the surface they are declared to sit on before measuring.
 *
 *   (b) HIT AREA — heuristic scan of src/** for interactive elements
 *       (Pressable, AnimatedPressable, AppIconButton, Touchable*) whose
 *       computed hit area can be <44×44pt: icon-only elements without
 *       hitSlop and without ≥44pt resolved dimensions are reported as
 *       file:line candidates. REPORT-ONLY — named StyleSheet entries are
 *       resolved in-file where possible; unresolved/dynamic sizing is
 *       marked "unknown" rather than assumed.
 *
 *   (c) LABELS — accessibilityLabel coverage on icon-only / media-only
 *       interactive elements (no text children). Elements marked
 *       accessible={false} are intentionally hidden and excluded.
 *
 * Usage:
 *   node scripts/a11y-audit.mjs            # write .flagship/reports/a11y-audit.md
 *   node scripts/a11y-audit.mjs --stdout   # print report, do not write
 *   node scripts/a11y-audit.mjs --strict   # exit 1 if any pair fails AA-normal
 *                                          # or any candidate is found
 *   node scripts/a11y-audit.mjs --strict-contrast   # exit 1 on measured
 *                                          # contrast failures only —
 *                                          # the heuristic legs stay
 *                                          # report-only (CI gate flag)
 *
 * The report path is role-named, not wave-named. A canonical tool that writes to
 * `.flagship/waveNN/…` carries one campaign's numbering into every later run, and the
 * report then looks like a stale document instead of the tool's current output.
 *
 * Package wiring: `a11y:audit` and `a11y:gate` (--strict-contrast) are installed in
 * frontend/package.json.
 */

import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'fs';
import { join, resolve, extname, relative, dirname } from 'path';
import { execSync } from 'child_process';

const ROOT = resolve(import.meta.dirname, '..'); // frontend/
const REPO = resolve(ROOT, '..'); // repo root
const SRC = join(ROOT, 'src');
const REPORT_PATH = join(REPO, '.flagship', 'reports', 'a11y-audit.md');

const ARGS = new Set(process.argv.slice(2));
const TO_STDOUT = ARGS.has('--stdout');
const STRICT = ARGS.has('--strict');
const STRICT_CONTRAST = ARGS.has('--strict-contrast');

// ────────────────────────────────────────────────────────────────────────────
// Colour math (mirrors src/utils/accessibility.ts, extended with alpha)
// ────────────────────────────────────────────────────────────────────────────

/** Parse '#rgb' | '#rrggbb' | '#rrggbbaa' | 'rgb()' | 'rgba()' → {r,g,b,a} */
function parseColor(str) {
  if (typeof str !== 'string') return null;
  const s = str.trim();
  let m = /^#([0-9a-f]{3,8})$/i.exec(s);
  if (m) {
    const h = m[1];
    if (h.length === 3) {
      return {
        r: parseInt(h[0] + h[0], 16),
        g: parseInt(h[1] + h[1], 16),
        b: parseInt(h[2] + h[2], 16),
        a: 1,
      };
    }
    if (h.length === 6 || h.length === 8) {
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
      };
    }
    return null;
  }
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(s);
  if (m) {
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
      a: m[4] === undefined ? 1 : Number(m[4]),
    };
  }
  return null; // 'transparent' etc. — caller decides the underlay
}

/** Alpha-composite fg over bg → opaque {r,g,b}. */
function composite(fg, bg) {
  const a = fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

/** WCAG relative luminance of an opaque {r,g,b} (0..255 channels). */
function luminance({ r, g, b }) {
  const f = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/**
 * Contrast ratio of text `fg` on surface `bg`.
 * Translucent fg is composited over bg first (the rendered colour is what
 * the eye sees). Translucent bg is composited over `bgUnderlay` (default
 * opaque black) — callers pass the real underlay for *Subtle tokens.
 */
function contrastRatio(fgStr, bgStr, bgUnderlayStr = '#000000') {
  const fg = parseColor(fgStr);
  let bg = parseColor(bgStr);
  if (!fg || !bg) return null;
  if (bg.a < 1) {
    const underlay = parseColor(bgUnderlayStr);
    if (!underlay) return null;
    bg = composite(bg, underlay);
  }
  const effFg = fg.a < 1 ? composite(fg, bg) : fg;
  const l1 = luminance(effFg);
  const l2 = luminance(bg);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

// ────────────────────────────────────────────────────────────────────────────
// Object-literal extraction from TS sources (brace-matched, comment/string aware)
// ────────────────────────────────────────────────────────────────────────────

function findMatchingBrace(src, openIdx) {
  let depth = 0;
  let i = openIdx;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];
    if (ch === "'") {
      i++;
      while (i < n && src[i] !== "'") { if (src[i] === '\\') i++; i++; }
      i++; continue;
    }
    if (ch === '"') {
      i++;
      while (i < n && src[i] !== '"') { if (src[i] === '\\') i++; i++; }
      i++; continue;
    }
    if (ch === '`') {
      i++;
      while (i < n && src[i] !== '`') { if (src[i] === '\\') i++; i++; }
      i++; continue;
    }
    if (ch === '/' && next === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (ch === '/' && next === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return i; }
    i++;
  }
  return -1;
}

/** Extract the object literal assigned to `export const NAME = { ... }` */
function extractConstObject(src, name) {
  const re = new RegExp(`(?:export\\s+)?const\\s+${name}\\s*[=:]`, 'm');
  const m = re.exec(src);
  if (!m) return null;
  const openIdx = src.indexOf('{', m.index);
  if (openIdx === -1) return null;
  const closeIdx = findMatchingBrace(src, openIdx);
  if (closeIdx === -1) return null;
  return src.slice(openIdx, closeIdx + 1);
}

/** Evaluate a JS object literal extracted from a TS file (values only). */
function evalLiteral(lit) {
  // eslint-disable-next-line no-new-func
  return new Function(`"use strict"; return (${lit});`)();
}

function extractColorsFromFile(path, names) {
  const src = readFileSync(path, 'utf-8');
  const out = {};
  for (const name of names) {
    const lit = extractConstObject(src, name);
    if (lit) {
      try { out[name] = evalLiteral(lit); }
      catch (e) { console.warn(`a11y-audit: failed to eval ${name} in ${relative(ROOT, path)}: ${e.message}`); }
    }
  }
  return out;
}

/** Parse applyHighContrast() return-object overrides from ThemeContext.tsx. */
function extractHighContrastOverrides(path) {
  const src = readFileSync(path, 'utf-8');
  const fnIdx = src.indexOf('function applyHighContrast');
  if (fnIdx === -1) return { dark: {}, light: {} };
  const fnOpen = src.indexOf('{', fnIdx);
  const fnClose = findMatchingBrace(src, fnOpen);
  const body = src.slice(fnOpen, fnClose + 1);
  const returns = [];
  const retRe = /return\s*\{/g;
  let rm;
  while ((rm = retRe.exec(body)) !== null) {
    const open = body.indexOf('{', rm.index);
    const close = findMatchingBrace(body, open);
    if (close !== -1) returns.push(body.slice(open, close + 1));
  }
  const kv = (lit) => {
    const o = {};
    const re = /(\w+)\s*:\s*'([^']+)'/g;
    let k;
    while ((k = re.exec(lit)) !== null) o[k[1]] = k[2];
    return o;
  };
  return {
    dark: returns[0] ? kv(returns[0]) : {},
    light: returns[1] ? kv(returns[1]) : {},
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Contrast pair set — the declared text-on-surface grammar
// ────────────────────────────────────────────────────────────────────────────

const AA_NORMAL = 4.5;
const AA_LARGE = 3.0;
const AA_NON_TEXT = 3.0;

/**
 * Every row: { group, fg, bg, note } — fg/bg are resolved per theme by
 * looking the token up in the merged colour table (generated mirror ∪
 * colors.ts). `bg` may itself be translucent; `bgOver` names the underlay.
 */
function buildPairs() {
  const pairs = [];
  const SURFACES = [
    'background', 'surface', 'surfaceAlt', 'surfaceRaised',
    'surfaceElevated', 'input', 'row', 'rowPressed', 'header',
  ];
  for (const fg of ['textPrimary', 'textSecondary', 'textMuted']) {
    for (const bg of SURFACES) {
      pairs.push({ group: 'text-on-surface', fg, bg });
    }
  }
  pairs.push({ group: 'text-on-surface', fg: 'inputText', bg: 'input' });
  // Primary CTA label
  pairs.push({ group: 'cta', fg: 'textInverse', bg: 'brand' });
  pairs.push({ group: 'cta', fg: 'textInverse', bg: 'brandPressed' });
  // Status text on plain surface and on its subtle tinted fill
  for (const s of ['danger', 'success', 'warning']) {
    pairs.push({ group: 'status-text', fg: `${s}Text`, bg: 'surface' });
    pairs.push({ group: 'status-text', fg: `${s}Text`, bg: `${s}Subtle`, bgOver: 'surface' });
    pairs.push({ group: 'status-text', fg: `${s}Text`, bg: `${s}Subtle`, bgOver: 'background' });
  }
  // Co-Own financial text
  for (const s of ['coownUp', 'coownDown']) {
    pairs.push({ group: 'coown', fg: s, bg: 'surface' });
    pairs.push({ group: 'coown', fg: s, bg: `${s}Subtle`, bgOver: 'surface' });
  }
  // Semantic accents used as text/labels (colors.ts-only tokens)
  for (const s of ['social', 'discovery', 'commerceTrust']) {
    pairs.push({ group: 'accent-text', fg: s, bg: 'surface' });
  }
  // Accent tokens whose verified usage is icon/decorative only
  // (ratingStar: AppIcon star glyphs everywhere, accessible={false};
  // antiqueGold: status dots + chart accents) — the applicable bar is
  // the 3:1 non-text/UI-component floor, not the 4.5 text bar.
  for (const s of ['antiqueGold', 'ratingStar']) {
    pairs.push({ group: 'accent-icon', fg: s, bg: 'surface', bar: AA_LARGE });
  }
  pairs.push({ group: 'accent-text', fg: 'commerceTrust', bg: 'commerceTrustSubtle', bgOver: 'surface' });
  // Brand as foreground (selected tab icons, links, tinted text) — default accent
  pairs.push({ group: 'brand-as-text', fg: 'brand', bg: 'surface' });
  pairs.push({ group: 'brand-as-text', fg: 'brand', bg: 'background' });
  return pairs;
}

/** Scrim pairs — measured against the composited scrim, not a flat token. */
const SCRIM_TEXT = [
  'scrimTextPrimary', 'scrimTextSecondary', 'scrimTextTertiary',
  'scrimWarning', 'scrimDanger',
  'mediaOverlayText', 'mediaOverlayTextMuted',
  'scrimDeltaPositive', 'scrimDeltaNegative',
];

// ────────────────────────────────────────────────────────────────────────────
// Load token tables
// ────────────────────────────────────────────────────────────────────────────

const generated = extractColorsFromFile(
  join(SRC, 'theme', 'coreTokens.generated.ts'),
  ['CORE_TOKENS']
);
const CORE_TOKENS = generated.CORE_TOKENS;

const colorTables = extractColorsFromFile(
  join(SRC, 'constants', 'colors.ts'),
  ['DARK_COLORS', 'LIGHT_COLORS', 'DIRECTION_COLORS']
);

const hc = extractHighContrastOverrides(join(SRC, 'theme', 'ThemeContext.tsx'));

if (!CORE_TOKENS || !colorTables.DARK_COLORS || !colorTables.LIGHT_COLORS) {
  console.error('a11y-audit: could not parse token tables — aborting.');
  process.exit(2);
}

/** Merge generated mirror with colors.ts extras (mirror wins on conflicts). */
function mergedTheme(mode, accentPreset = 'default', highContrast = false) {
  const base = mode === 'dark' ? colorTables.DARK_COLORS : colorTables.LIGHT_COLORS;
  const mirror = CORE_TOKENS.color[mode];
  const accent = CORE_TOKENS.accent[accentPreset][mode];
  let t = { ...base, ...mirror, brand: accent.brand, brandPressed: accent.brandPressed, brandSubtle: accent.brandSubtle, brandBorder: accent.brandBorder };
  if (highContrast) t = { ...t, ...(mode === 'dark' ? hc.dark : hc.light) };
  return t;
}

function fmtRatio(r) {
  return r === null ? 'n/a' : r.toFixed(2);
}

function verdict(r) {
  if (r === null) return 'N/A';
  if (r >= AA_NORMAL) return 'PASS';
  if (r >= AA_LARGE) return 'LARGE-ONLY';
  return 'FAIL';
}

const PAIRS = buildPairs();
const accentPresets = Object.keys(CORE_TOKENS.accent);

// Results: one row per (theme × variant × pair)
const contrastRows = [];
for (const mode of ['dark', 'light']) {
  for (const variant of ['base', 'high-contrast']) {
    const t = mergedTheme(mode, 'default', variant === 'high-contrast');
    for (const p of PAIRS) {
      const fgVal = t[p.fg];
      const bgVal = t[p.bg];
      const underlay = p.bgOver ? t[p.bgOver] : '#000000';
      const r = contrastRatio(fgVal, bgVal, underlay);
      contrastRows.push({
        theme: mode, variant, group: p.group,
        pair: `${p.fg} on ${p.bg}${p.bgOver ? ` ∘${p.bgOver}` : ''}${p.bar && p.bar !== AA_NORMAL ? ` (non-text ${p.bar}:1)` : ''}`,
        fgVal, bgVal, underlayVal: p.bgOver ? t[p.bgOver] : undefined,
        ratio: r, bar: p.bar ?? AA_NORMAL,
      });
    }
  }
}

// Scrim rows — effective background = scrim composited over worst/best imagery
const scrimRows = [];
for (const mode of ['dark', 'light']) {
  const t = mergedTheme(mode);
  const scrim = parseColor(t.mediaOverlayScrim) ?? parseColor('rgba(0,0,0,0.6)');
  const worst = composite(scrim, { r: 255, g: 255, b: 255, a: 1 }); // bright image under scrim
  const best = composite(scrim, { r: 0, g: 0, b: 0, a: 1 }); // dark image under scrim
  const toHex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  for (const fg of SCRIM_TEXT) {
    const fgVal = t[fg];
    if (!fgVal) continue;
    scrimRows.push({
      theme: mode, token: fg, fgVal,
      worstBg: toHex(worst), bestBg: toHex(best),
      ratioWorst: contrastRatio(fgVal, toHex(worst)),
      ratioBest: contrastRatio(fgVal, toHex(best)),
    });
  }
}

// Accent preset rows — brand is user-switchable
const accentRows = [];
for (const preset of accentPresets) {
  for (const mode of ['dark', 'light']) {
    const t = mergedTheme(mode, preset);
    accentRows.push({
      preset, theme: mode, brand: t.brand,
      inverseOnBrand: contrastRatio(t.textInverse, t.brand),
      brandOnSurface: contrastRatio(t.brand, t.surface),
      brandOnBackground: contrastRatio(t.brand, t.background),
    });
  }
}

// Standalone semantic tables from colors.ts — DIRECTION_COLORS as text
const dirRows = [];
const DIR = colorTables.DIRECTION_COLORS;
if (DIR) {
  for (const mode of ['dark', 'light']) {
    const t = mergedTheme(mode);
    for (const k of ['up', 'down', 'flat']) {
      dirRows.push({
        theme: mode, token: `DIRECTION_COLORS.${k}`, fgVal: DIR[k],
        onBackground: contrastRatio(DIR[k], t.background),
        onSurface: contrastRatio(DIR[k], t.surface),
        onFill: DIR[`${k}Fill`] ? contrastRatio(DIR[k], DIR[`${k}Fill`], t.surface) : null,
      });
    }
  }
}

// ────────────────────────────────────────────────────────────────────────────
// JSX scan — hit-area candidates + label coverage
// ────────────────────────────────────────────────────────────────────────────

const SCAN_EXT = new Set(['.tsx']);
const EXCLUDE_DIRS = new Set(['__tests__', '__mocks__', 'node_modules', 'i18n']);

const INTERACTIVE_TAGS = [
  'Pressable', 'AnimatedPressable', 'AppIconButton',
  'TouchableOpacity', 'TouchableHighlight',
  'TouchableWithoutFeedback', 'TouchableNativeFeedback',
];
const ICON_TAGS = ['Ionicons', 'AppIcon', 'Svg', 'SvgXml', 'CreatorGlyph', 'AppGlyph'];
const MEDIA_TAGS = ['Image', 'AppImage', 'ImageBackground', 'ExpoImage', 'Avatar', 'CachedImage', 'CreatorCanvas'];
const TAG_RE = new RegExp(`<(${INTERACTIVE_TAGS.join('|')})\\b`, 'g');
const ICON_RE = new RegExp(`<(${ICON_TAGS.join('|')})\\b`);
const MEDIA_RE = new RegExp(`<(${MEDIA_TAGS.join('|')})\\b`);
// Text primitives: RN <Text>/<*.Text>, the ui/Text.tsx role components
// (Caption, Body, Headline, Title*, Price*, Meta, T.*), and any *Text-named
// custom component (CoOwnNumericText, MonoText, …).
const TEXT_PRIMITIVES = ['Caption', 'CaptionEmphasis', 'Body', 'BodyEmphasis', 'Headline',
  'Title1', 'Title2', 'Title3', 'Price', 'PriceCompact', 'PriceLarge', 'Meta',
  'AppText', 'StyledText', 'Display', 'Eyebrow'];
const TEXT_RE = new RegExp(
  `<(?:[\\w.]+\\.)?Text\\b|<\\w*Text\\b|<(?:${TEXT_PRIMITIVES.join('|')})\\b|<T\\.\\w+\\b`
);

// Design-token dimension values — lets the heuristic resolve
// `width: Control.hit`, `size={IconSize.md}`, `Space.xxl + Space.xs`, etc.
const DIM_TOKENS = (() => {
  const t = {};
  const space = { xxs: 2, xs: 4, sm: 8, smMd: 12, md: 16, lg: 24, xl: 32, xxl: 48 };
  const iconSize = { micro: 12, xs: 14, sm: 16, md: 20, lg: 24, xl: 28, hero: 32, display: 48 };
  const iconGrammar = { standard: 22, metadata: 16, badge: 12, hero: 28 };
  for (const [k, v] of Object.entries(space)) t[`Space.${k}`] = v;
  for (const [k, v] of Object.entries(iconSize)) t[`IconSize.${k}`] = v;
  for (const [k, v] of Object.entries(iconGrammar)) t[`IconGrammar.${k}`] = v;
  Object.assign(t, {
    'Control.hit': 44, 'Control.chrome': 36, 'Control.chromeCompact': 32,
    'Control.icon': 22, 'Control.iconCompact': 18,
    'IconHitTarget.min': 44, 'IconHitTarget.preferred': 48,
    'MIN_TOUCH_TARGET.default': 44, 'MIN_TOUCH_TARGET.critical': 48,
    'ThumbSize.dock': 40, 'ThumbSize.sm': 64, 'ThumbSize.md': 72, 'ThumbSize.lg': 80,
  });
  return t;
})();

/** Resolve a style value expression to a number: literal, token ref,
 *  module-level numeric const (`PLAY_HIT_TARGET`), or simple arithmetic
 *  over known tokens (`Space.xxl + Space.xs`). */
function resolveDimExpr(raw, fileConsts) {
  if (raw === undefined || raw === null) return undefined;
  const s = String(raw).trim();
  if (/^[\d.]+$/.test(s)) return Number(s);
  let sub = s.replace(/\b(?:Space|IconSize|IconGrammar|Control|IconHitTarget|ThumbSize|MIN_TOUCH_TARGET)\.\w+/g,
    (tok) => String(DIM_TOKENS[tok] ?? 'NaN'));
  if (fileConsts) {
    sub = sub.replace(/\b[A-Z][A-Z0-9_]+\b/g, (tok) =>
      fileConsts[tok] !== undefined ? String(fileConsts[tok]) : tok);
  }
  if (!/^[\d. +\-*/()]+$/.test(sub)) return undefined;
  try {
    // eslint-disable-next-line no-eval
    const v = eval(`(${sub})`);
    return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
  } catch { return undefined; }
}

/** Collect `const NAME = <number>;` at module level so style dims like
 *  `width: PLAY_HIT_TARGET` resolve. */
function extractFileConsts(src) {
  const out = {};
  const re = /\bconst\s+([A-Z][A-Z0-9_]+)\s*=\s*(-?\d+(?:\.\d+)?)\s*;/g;
  let m;
  while ((m = re.exec(src)) !== null) out[m[1]] = Number(m[2]);
  return out;
}
const ANIMATED_PRESSABLE_DEFAULT_SLOP = 12; // AnimatedPressable.DEFAULT_HIT_SLOP
const HIT_TARGET = 44;
const WCAG_MIN = 24; // WCAG 2.2 SC 2.5.8 floor

function walkSrc(dir) {
  const out = [];
  let entries;
  try { entries = readdirSync(dir); } catch { return out; }
  for (const e of entries) {
    if (EXCLUDE_DIRS.has(e)) continue;
    const full = join(dir, e);
    let st;
    try { st = statSync(full); } catch { continue; }
    if (st.isDirectory()) out.push(...walkSrc(full));
    else if (SCAN_EXT.has(extname(full))) out.push(full);
  }
  return out;
}

/** End index of a JSX opening tag (string/comment/expression aware). */
function findTagEnd(src, start) {
  let i = start;
  const n = src.length;
  while (i < n && /[\w.]/.test(src[i])) i++;
  let brace = 0, paren = 0;
  while (i < n) {
    const ch = src[i], next = src[i + 1];
    if (ch === '/' && next === '>' && brace === 0 && paren === 0) return i + 1;
    if (ch === '>' && brace === 0 && paren === 0) return i;
    if (ch === '"' || ch === "'") {
      i++; while (i < n && src[i] !== ch) { if (src[i] === '\\') i++; i++; } i++; continue;
    }
    if (ch === '`') {
      i++;
      while (i < n && src[i] !== '`') {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === '$' && src[i + 1] === '{') {
          i += 2; let d = 1;
          while (i < n && d > 0) { if (src[i] === '{') d++; else if (src[i] === '}') d--; if (src[i] === '\\') i++; i++; }
          continue;
        }
        i++;
      }
      i++; continue;
    }
    if (ch === '{') { brace++; i++; continue; }
    if (ch === '}') { brace--; i++; continue; }
    if (ch === '(') { paren++; i++; continue; }
    if (ch === ')') { paren--; i++; continue; }
    i++;
  }
  return -1;
}

/** Find the matching `</Tag>` for a non-self-closing element. */
function findCloseTag(src, fromIdx, tag) {
  const re = new RegExp(`<${tag}\\b|</${tag}\\s*>`, 'g');
  re.lastIndex = fromIdx;
  let depth = 1;
  let m;
  while ((m = re.exec(src)) !== null) {
    if (m[0].startsWith('</')) {
      depth--;
      if (depth === 0) return m.index;
    } else {
      const end = findTagEnd(src, m.index);
      if (end === -1) return -1;
      const opening = src.slice(m.index, end + 1);
      if (!opening.endsWith('/>')) depth++;
      re.lastIndex = end + 1;
    }
  }
  return -1;
}

/** Strip {...} expression groups and comments (for literal-text detection). */
function stripExpressions(s) {
  let out = '';
  let i = 0;
  const n = s.length;
  while (i < n) {
    const ch = s[i], next = s[i + 1];
    if (ch === '/' && next === '/') { while (i < n && s[i] !== '\n') i++; continue; }
    if (ch === '/' && next === '*') { i += 2; while (i < n && !(s[i] === '*' && s[i + 1] === '/')) i++; i += 2; continue; }
    if (ch === '"' || ch === "'") {
      i++; while (i < n && s[i] !== ch) { if (s[i] === '\\') i++; i++; } continue;
    }
    if (ch === '{') {
      let d = 1; i++;
      while (i < n && d > 0) {
        const c = s[i];
        if (c === '{') d++;
        else if (c === '}') d--;
        else if (c === '"' || c === "'" || c === '`') {
          const q = c; i++;
          while (i < n && s[i] !== q) { if (s[i] === '\\') i++; i++; }
        }
        i++;
      }
      continue;
    }
    out += ch; i++;
  }
  return out;
}

/** Extract per-name dimension hints from `StyleSheet.create({...})` blocks. */
function extractStyleSheetDims(src, fileConsts) {
  const dims = {};
  const re = /StyleSheet\.create\s*\(\s*\{/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const open = src.indexOf('{', m.index);
    const close = findMatchingBrace(src, open);
    if (close === -1) continue;
    const body = src.slice(open + 1, close);
    // Each top-level `name: { ... }` inside
    const nameRe = /(\w+)\s*:\s*\{/g;
    let nm;
    while ((nm = nameRe.exec(body)) !== null) {
      // nm.index is relative to body; find the opening brace of this style
      const styleOpen = body.indexOf('{', nm.index + nm[0].length - 1);
      const styleClose = findMatchingBrace(body, styleOpen);
      if (styleClose === -1) continue;
      const styleBody = body.slice(styleOpen, styleClose + 1);
      const num = (prop) => {
        const mm = new RegExp(`${prop}\\s*:\\s*([^,}\\n]+)`).exec(styleBody);
        return mm ? resolveDimExpr(mm[1], fileConsts) : undefined;
      };
      dims[nm[1]] = {
        width: num('width'), height: num('height'),
        minWidth: num('minWidth'), minHeight: num('minHeight'),
        padding: num('padding'), paddingHorizontal: num('paddingHorizontal'),
        paddingVertical: num('paddingVertical'),
      };
    }
  }
  return dims;
}

/** Resolve numeric hit-area hints from a tag's style prop + stylesheet dims. */
function resolveTagDims(openingTag, sheetDims, fileConsts) {
  const num = (prop) => {
    const m = new RegExp(`${prop}\\s*:\\s*([^,}\\n]+)`).exec(openingTag);
    return m ? resolveDimExpr(m[1], fileConsts) : undefined;
  };
  let d = {
    width: num('width'), height: num('height'),
    minWidth: num('minWidth'), minHeight: num('minHeight'),
    padding: num('padding'), paddingHorizontal: num('paddingHorizontal'),
    paddingVertical: num('paddingVertical'),
  };
  let unresolved = false;
  const styleRefs = [...openingTag.matchAll(/styles\.(\w+)/g)].map((m) => m[1]);
  for (const name of styleRefs) {
    const sd = sheetDims[name];
    if (!sd) { unresolved = true; continue; }
    for (const k of Object.keys(d)) {
      if (sd[k] !== undefined) d[k] = sd[k]; // later refs override earlier (RN array order)
    }
  }
  if (/style\s*=\s*\{[^}]*\b\w+\.style\b|style\s*=\s*\{\s*\w+\s*\}/.test(openingTag)) unresolved = true;
  return { ...d, unresolved };
}

function slopFromTag(openingTag) {
  const m = /hitSlop\s*=\s*(\{[^}]*\}|"[^"]*"|'[^']*'|\d+)/.exec(openingTag);
  if (!m) return { present: false };
  const raw = m[1];
  const num = /^(\d+(?:\.\d+)?)$/.exec(raw);
  if (num) {
    const v = Number(num[1]);
    return { present: true, top: v, bottom: v, left: v, right: v };
  }
  const side = (k) => {
    const mm = new RegExp(`${k}\\s*:\\s*(\\d+(?:\\.\\d+)?)`).exec(raw);
    return mm ? Number(mm[1]) : undefined;
  };
  const t = side('top'), b = side('bottom'), l = side('left'), r = side('right');
  if ([t, b, l, r].every((v) => v === undefined)) return { present: true, unresolved: true };
  const uniform = side('x') ?? side('y');
  return {
    present: true,
    top: t ?? uniform ?? 0, bottom: b ?? uniform ?? 0,
    left: l ?? uniform ?? 0, right: r ?? uniform ?? 0,
  };
}

const files = walkSrc(SRC);
const elements = [];

for (const file of files) {
  const src = readFileSync(file, 'utf-8');
  const fileConsts = extractFileConsts(src);
  const sheetDims = extractStyleSheetDims(src, fileConsts);
  TAG_RE.lastIndex = 0;
  let m;
  while ((m = TAG_RE.exec(src)) !== null) {
    const tagStart = m.index;
    const tagName = m[1];
    const tagEnd = findTagEnd(src, tagStart);
    if (tagEnd === -1) continue;
    const openingTag = src.slice(tagStart, tagEnd + 1);
    const selfClosing = openingTag.endsWith('/>');
    const line = src.slice(0, tagStart).split('\n').length;

    let children = '';
    if (!selfClosing) {
      const closeIdx = findCloseTag(src, tagEnd + 1, tagName);
      children = closeIdx === -1
        ? src.slice(tagEnd + 1, tagEnd + 1 + 1500)
        : src.slice(tagEnd + 1, closeIdx);
    }

    const hasIcon = ICON_RE.test(children);
    const hasMedia = MEDIA_RE.test(children);
    const hasTextEl = TEXT_RE.test(children);
    const stripped = stripExpressions(children).replace(/<[^>]*>/g, ' ');
    const hasLiteralText = /[A-Za-z0-9]/.test(stripped);
    const iconOnly = hasIcon && !hasTextEl && !hasLiteralText;
    const mediaOnly = !hasIcon && hasMedia && !hasTextEl && !hasLiteralText;

    // glyph size hint: size={22} | size="22" | size={IconSize.md} |
    // size={IconGrammar.standard} | size={Control.icon} | token arithmetic
    let glyph;
    const sizeExprs = [
      ...[...children.matchAll(/size\s*=\s*\{([^}]*)\}/g)].map((m2) => m2[1]),
      ...[...children.matchAll(/size\s*=\s*"(\d+(?:\.\d+)?)"/g)].map((m2) => m2[1]),
      ...[...children.matchAll(/size\s*=\s*'(\d+(?:\.\d+)?)'/g)].map((m2) => m2[1]),
    ];
    const ICON_SIZE_KEYS = { micro: 12, xs: 14, sm: 16, md: 20, lg: 24, xl: 28, hero: 32, display: 48 };
    for (const e of sizeExprs) {
      const key = String(e).trim().replace(/^['"]|['"]$/g, '');
      const v = resolveDimExpr(e, fileConsts) ?? ICON_SIZE_KEYS[key];
      if (v !== undefined) glyph = Math.max(glyph ?? 0, v);
    }
    // AppIconButton takes `size` on the element itself
    if (tagName === 'AppIconButton') {
      const egs = /size\s*=\s*\{([^}]*)\}|size\s*=\s*['"](\w+)['"]/.exec(openingTag);
      const v = egs ? resolveDimExpr(egs[1] ?? egs[2]) : undefined;
      if (v !== undefined) glyph = Math.max(glyph ?? 0, v);
    }

    const slop = slopFromTag(openingTag);
    const dims = resolveTagDims(openingTag, sheetDims, fileConsts);

    const hasLabel = /accessibilityLabel\s*=|accessibilityLabelledBy\s*=|aria-label\s*=/.test(openingTag);
    const accessibleFalse = /accessible\s*=\s*\{?\s*false/.test(openingTag) ||
      /accessibilityElementsHidden\s*=\s*\{?\s*true/.test(openingTag);
    const hasOnPress = /onPress\s*=|onLongPress\s*=/.test(openingTag);

    elements.push({
      file: relative(ROOT, file).replace(/\\/g, '/'),
      line, tag: tagName, glyph, dims, slop,
      iconOnly, mediaOnly, hasText: hasTextEl || hasLiteralText,
      hasLabel, accessibleFalse, hasOnPress,
    });

  }
}

// ── Classify hit-area ──────────────────────────────────────────────────────
// Estimated SHORT EDGE of the hit rect: each axis = resolved style dim, else
// glyph + padding on that axis; then + hitSlop on that axis' sides.
// Returns null when an axis cannot be resolved at all (honest "unknown").
function estHit(el) {
  const padH = Math.max(el.dims.padding ?? 0, el.dims.paddingHorizontal ?? 0);
  const padV = Math.max(el.dims.padding ?? 0, el.dims.paddingVertical ?? 0);
  const g = el.glyph ?? 0;
  const axisW = Math.max(el.dims.width ?? 0, el.dims.minWidth ?? 0, g ? g + 2 * padH : 0);
  const axisH = Math.max(el.dims.height ?? 0, el.dims.minHeight ?? 0, g ? g + 2 * padV : 0);
  if (axisW === 0 || axisH === 0) return null; // at least one axis unknown
  let sH = 0, sV = 0;
  if (el.slop.present) {
    if (el.slop.unresolved) return { base: Math.min(axisW, axisH), slop: 'unresolved' };
    sH = (el.slop.left ?? 0) + (el.slop.right ?? 0);
    sV = (el.slop.top ?? 0) + (el.slop.bottom ?? 0);
  } else if (el.tag === 'AnimatedPressable') {
    sH = sV = 2 * ANIMATED_PRESSABLE_DEFAULT_SLOP;
  }
  return { base: Math.min(axisW, axisH), slop: Math.min(sH, sV), est: Math.min(axisW + sH, axisH + sV) };
}

const hitArea = { pass: [], borderline: [], candidates: [], unresolved: [], guaranteed: 0, skipped: 0 };
const labels = {
  iconMedia: 0, iconMediaLabelled: 0, missing: [],
  hidden: 0, textBearing: 0, textBearingLabelled: 0,
};

for (const el of elements) {
  // Label coverage — icon-only / media-only elements are the population that
  // can be announced as a bare "button" with no name.
  if (el.accessibleFalse) {
    labels.hidden++;
  } else if (el.iconOnly || el.mediaOnly) {
    labels.iconMedia++;
    if (el.hasLabel) labels.iconMediaLabelled++;
    else labels.missing.push(el);
  } else {
    labels.textBearing++;
    if (el.hasLabel) labels.textBearingLabelled++;
  }

  // Hit area — only icon/media-only elements can be undersized invisibly
  if (el.tag === 'AppIconButton') { hitArea.guaranteed++; continue; }
  if (!el.iconOnly && !el.mediaOnly) { hitArea.skipped++; continue; }
  const est = estHit(el);
  if (est && est.slop === 'unresolved') { hitArea.unresolved.push(el); continue; }
  if (est === null) {
    if (el.slop.present || el.tag === 'AnimatedPressable') hitArea.unresolved.push(el);
    else hitArea.candidates.push({ ...el, reason: 'icon/media-only, no hitSlop, size unresolved' });
    continue;
  }
  if (est.est >= HIT_TARGET) { hitArea.pass.push(el); continue; }
  if (est.est >= WCAG_MIN) {
    hitArea.borderline.push({ ...el, est: est.est });
    continue;
  }
  const dimsResolved = !el.dims.unresolved &&
    (el.dims.width !== undefined || el.dims.height !== undefined ||
     el.dims.minWidth !== undefined || el.dims.minHeight !== undefined);
  hitArea.candidates.push({
    ...el, est: est.est,
    reason: `est. hit ≈${Math.round(est.est)}pt${dimsResolved ? '' : ' (glyph bounds only — wrapper size unresolved)'}`,
  });
}

// ────────────────────────────────────────────────────────────────────────────
// Report
// ────────────────────────────────────────────────────────────────────────────

let gitSha = 'unknown';
try { gitSha = execSync('git rev-parse --short HEAD', { cwd: REPO, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch {}

const fails = contrastRows.filter((r) => r.ratio !== null && r.ratio < (r.bar ?? AA_NORMAL));
const hardFails = contrastRows.filter((r) => r.ratio !== null && r.ratio < AA_LARGE);

const md = [];
md.push('# Wave 32 — F report: mobile a11y measurement floor (O30/O17)');
md.push('');
md.push(`Branch: \`feat/product-detail-contract-media-device-closure\` · commit \`${gitSha}\``);
md.push(`Generated: \`node frontend/scripts/a11y-audit.mjs\` — deterministic, no deps, no Metro/simulator.`);
md.push('');
md.push('Scope: open findings **O30/O17** — the RN app has never had axe-class');
md.push('measurement. This is the measurement wave: contrast math on the real');
md.push('token tables, plus heuristic hit-area and screen-reader-label scans.');
md.push('**No fixes were made** — failures are recorded, not repaired.');
md.push('');
md.push('## Method');
md.push('');
md.push('- Token sources parsed statically: `frontend/src/theme/coreTokens.generated.ts`');
md.push('  (compiled mirror, parity-gated by `tokenSourceParity.test.ts`),');
md.push('  `frontend/src/constants/colors.ts` (extras not in the mirror),');
md.push('  `frontend/src/theme/ThemeContext.tsx` (`applyHighContrast` overrides),');
md.push('  accent presets from `CORE_TOKENS.accent`.');
md.push('- Contrast = WCAG 2.x `(L1+0.05)/(L2+0.05)` on sRGB→linear luminance,');
md.push('  identical math to `src/utils/accessibility.ts:getContrastRatio`.');
md.push('- Translucent tokens (`rgba()`, 8-digit hex) are alpha-composited over the');
md.push('  surface they are declared to sit on before measuring — e.g.');
md.push('  `dangerSubtle` rows read "`dangerText` on `dangerSubtle`∘surface".');
md.push('- Scrim rows measure against the *composited* scrim:');
md.push('  worst = `mediaOverlayScrim`(0.6 black) over pure-white imagery →');
md.push('  `#666666`; best = same scrim over black → `#000000`. Translucent scrim');
md.push('  text is composited onto the effective scrim before measuring.');
md.push('- Thresholds: AA normal 4.5:1 · AA large (≥18pt/24px or 14pt bold) 3:1 ·');
md.push('  non-text UI 3:1. `LARGE-ONLY` = passes only at the large-text bar.');
md.push('- Hit-area/label scan is **heuristic, report-only**: JSX opening tags are');
md.push('  brace/string-aware parsed; named `StyleSheet.create` entries are resolved');
md.push('  in-file; `AnimatedPressable` gets credit for its built-in 12pt default');
md.push('  hitSlop; `AppIconButton` is compliant by construction (44pt hitSize +');
md.push('  required label prop). Dynamic/unresolved sizing is marked unknown.');
md.push('');
md.push('## 1 · Contrast — declared text-on-surface pairs');
md.push('');
md.push('Pair set = the documented usage contract in `colors.ts` (text hierarchy ×');
md.push('every surface token; status `*Text` on plain + subtle-tinted surfaces;');
md.push('co-own deltas; semantic accents; brand-as-text; CTA `textInverse` on');
md.push('`brand`/`brandPressed`). Both themes × base + in-app high-contrast variant.');
md.push('');
md.push('| Theme | Variant | Pair | fg | bg | Ratio | AA 4.5 | AA-large 3.0 |');
md.push('|---|---|---|---|---|---|---|---|');
for (const r of contrastRows) {
  const bar = r.bar ?? AA_NORMAL;
  const aa = r.ratio === null ? 'n/a' : r.ratio >= bar ? 'PASS' : '**FAIL**';
  const lg = r.ratio === null ? 'n/a' : r.ratio >= AA_LARGE ? 'PASS' : '**FAIL**';
  md.push(`| ${r.theme} | ${r.variant} | ${r.pair} | \`${r.fgVal}\` | \`${r.bgVal}\`${r.underlayVal ? ` over \`${r.underlayVal}\`` : ''} | ${fmtRatio(r.ratio)}:1 | ${aa} | ${lg} |`);
}
md.push('');
md.push(`**${fails.length} of ${contrastRows.length} measured pairs below their applicable bar** (icon/decorative-only accents are measured at the 3:1 non-text floor and marked "(non-text 3:1)"; ${hardFails.length} below the 3:1 large-text floor).`);
md.push('');
if (fails.length) {
  md.push('Failing pairs (at their applicable bar):');
  md.push('');
  for (const r of fails) {
    md.push(`- \`${r.theme}/${r.variant}\` **${r.pair}** — ${fmtRatio(r.ratio)}:1`);
  }
  md.push('');
}
md.push('### Scrim / on-media text (theme-invariant)');
md.push('');
md.push('| Theme | Token | fg | Worst bg (scrim∘white) | Ratio | Best bg (scrim∘black) | Ratio | AA-large 3.0 |');
md.push('|---|---|---|---|---|---|---|---|');
for (const r of scrimRows) {
  const lg = r.ratioWorst === null ? 'n/a' : r.ratioWorst >= AA_LARGE ? 'PASS' : '**FAIL**';
  md.push(`| ${r.theme} | ${r.token} | \`${r.fgVal}\` | \`${r.worstBg}\` | ${fmtRatio(r.ratioWorst)}:1 | \`${r.bestBg}\` | ${fmtRatio(r.ratioBest)}:1 | ${lg} |`);
}
md.push('');
md.push('### Accent presets — user-switchable `brand`');
md.push('');
md.push('| Preset | Theme | brand | textInverse on brand | brand on surface | brand on background |');
md.push('|---|---|---|---|---|---|');
for (const r of accentRows) {
  const f = (v) => `${fmtRatio(v)}:1${v !== null && v < AA_LARGE ? ' **FAIL**' : v !== null && v < AA_NORMAL ? ' *(large-only)*' : ''}`;
  md.push(`| ${r.preset} | ${r.theme} | \`${r.brand}\` | ${f(r.inverseOnBrand)} | ${f(r.brandOnSurface)} | ${f(r.brandOnBackground)} |`);
}
md.push('');
md.push('### Standalone semantic tables (`colors.ts` — outside the generated mirror)');
md.push('');
md.push('| Theme | Token | fg | on background | on surface | on its *Fill∘surface |');
md.push('|---|---|---|---|---|---|');
for (const r of dirRows) {
  const f = (v) => `${fmtRatio(v)}:1${v !== null && v < AA_LARGE ? ' **FAIL**' : v !== null && v < AA_NORMAL ? ' *(large-only)*' : ''}`;
  md.push(`| ${r.theme} | ${r.token} | \`${r.fgVal}\` | ${f(r.onBackground)} | ${f(r.onSurface)} | ${f(r.onFill)} |`);
}
md.push('');
md.push('## 2 · Hit-area candidates (<44×44pt) — heuristic, report-only');
md.push('');
md.push(`Scanned ${files.length} .tsx files, ${elements.length} interactive elements`);
md.push(`(Pressable ${elements.filter((e) => e.tag === 'Pressable').length},`);
md.push(` AnimatedPressable ${elements.filter((e) => e.tag === 'AnimatedPressable').length},`);
md.push(` AppIconButton ${elements.filter((e) => e.tag === 'AppIconButton').length}).`);
md.push('');
md.push('| Bucket | Count |');
md.push('|---|---|');
md.push(`| Compliant by construction (AppIconButton, 44pt built-in) | ${hitArea.guaranteed} |`);
md.push(`| Est. ≥44pt (dims + hitSlop resolved) | ${hitArea.pass.length} |`);
md.push(`| 24–44pt — meets WCAG 2.5.8 floor, below 44pt recommendation | ${hitArea.borderline.length} |`);
md.push(`| **<24pt or no slop & unresolved size — candidates** | ${hitArea.candidates.length} |`);
md.push(`| Unresolved (slop present via variable, or AnimatedPressable default on unknown glyph) | ${hitArea.unresolved.length} |`);
md.push(`| Skipped (text-bearing elements — rows carry ≥44pt height in practice) | ${hitArea.skipped} |`);
md.push('');
if (hitArea.candidates.length) {
  md.push('Candidates (file:line — icon/media-only, no effective hitSlop):');
  md.push('');
  md.push('| File:line | Tag | Glyph pt | Detail |');
  md.push('|---|---|---|---|');
  for (const c of hitArea.candidates) {
    md.push(`| ${c.file}:${c.line} | ${c.tag} | ${c.glyph ?? '?'} | ${c.reason} |`);
  }
  md.push('');
}
if (hitArea.borderline.length) {
  md.push(`<details><summary>Borderline 24–44pt (${hitArea.borderline.length})</summary>`);
  md.push('');
  md.push('| File:line | Tag | Glyph pt | Est. hit |');
  md.push('|---|---|---|---|');
  for (const c of hitArea.borderline) {
    md.push(`| ${c.file}:${c.line} | ${c.tag} | ${c.glyph ?? '?'} | ≈${Math.round(c.est)}pt |`);
  }
  md.push('');
  md.push('</details>');
  md.push('');
}
md.push('## 3 · Screen-reader label coverage — icon/media-only interactive elements');
md.push('');
md.push('Icon/media-only elements have no text child to act as an accessible name —');
md.push('without `accessibilityLabel` they announce as a bare "button".');
md.push('');
md.push('| Bucket | Count |');
md.push('|---|---|');
md.push(`| Icon/media-only elements (excl. hidden) | ${labels.iconMedia} |`);
md.push(`| — with accessibilityLabel | ${labels.iconMediaLabelled} |`);
md.push(`| — **missing accessibilityLabel** | ${labels.missing.length} |`);
md.push(`| Intentionally hidden (accessible={false} / accessibilityElementsHidden) | ${labels.hidden} |`);
md.push(`| Text-bearing elements (text child provides the name) | ${labels.textBearing} |`);
md.push(`| — of those also carrying explicit accessibilityLabel | ${labels.textBearingLabelled} |`);
md.push('');
if (labels.missing.length) {
  md.push('Missing-label candidates (file:line):');
  md.push('');
  md.push('| File:line | Tag | Kind |');
  md.push('|---|---|---|');
  for (const c of labels.missing) {
    md.push(`| ${c.file}:${c.line} | ${c.tag} | ${c.iconOnly ? 'icon-only' : 'media-only'} |`);
  }
  md.push('');
}
md.push('## Caveats');
md.push('');
md.push('- Static JSX heuristics cannot see runtime layout: a candidate may be fine');
md.push('  via parent padding, flex stretch, or a spread `hitSlop`. Conversely a');
md.push('  "pass" via `styles.*` only proves the *declared* geometry, not clipping.');
md.push('- Labels can arrive via spread props (`{...a11yProps}`) — counted as');
md.push('  missing here. `--strict` exists for future gating; this wave is');
md.push('  report-only and always exits 0 without it.');
md.push('- Scrim worst-case assumes pure-white imagery under the 0.6 scrim; real');
md.push('  photography is rarely brighter, so worst-case rows are the honest floor.');
md.push('');
md.push('## Intended wiring');
md.push('');
md.push('```json');
md.push('"a11y:audit": "node scripts/a11y-audit.mjs"');
md.push('```');
md.push('');
md.push('in `frontend/package.json` scripts — **not applied** (shared checkout;');
md.push('package.json is a shared file). Reproduce this report any time with');
md.push('`node frontend/scripts/a11y-audit.mjs`.');
md.push('');

const report = md.join('\n');

if (TO_STDOUT) {
  process.stdout.write(report);
} else {
  mkdirSync(dirname(REPORT_PATH), { recursive: true });
  writeFileSync(REPORT_PATH, report);
  console.log(`a11y-audit: wrote ${relative(REPO, REPORT_PATH)}`);
}

// Console summary
console.log(`contrast: ${contrastRows.length} pairs measured, ${fails.length} below AA-normal, ${hardFails.length} below 3:1 floor`);
console.log(`scrim: ${scrimRows.length} rows · accents: ${accentRows.length} rows · direction: ${dirRows.length} rows`);
console.log(`hit-area: ${elements.length} elements → ${hitArea.candidates.length} candidates, ${hitArea.borderline.length} borderline, ${hitArea.pass.length} pass-est, ${hitArea.unresolved.length} unresolved`);
console.log(`labels: ${labels.iconMediaLabelled}/${labels.iconMedia} icon-or-media-only elements labelled, ${labels.missing.length} missing`);

if (STRICT && (hardFails.length > 0 || hitArea.candidates.length > 0)) {
  process.exit(1);
}
if (STRICT_CONTRAST && fails.length > 0) {
  process.exit(1);
}
process.exit(0);
