#!/usr/bin/env node
// compile.mjs — @thryft/tokens compiler (packages/tokens/bin/compile.mjs).
//
// Single source of truth: packages/tokens/tokens.json
// Compiled outputs (generated, never hand-edited):
//   1. web/src/app/globals.css      — marked @thryft-tokens regions
//   2. frontend/src/theme/coreTokens.generated.ts — mobile TS mirror
//   3. packages/tokens/dist/        — byte-copies of both, shipped by the package
//
// Drift gates (all must hold for --check to pass):
//   a. every globals.css marked region is byte-identical to regenerated output
//   b. coreTokens.generated.ts is byte-identical to regenerated output
//   c. web/src/lib/motion/tokens.ts hand mirror still holds source values
//   d. mobile hand token tables (colors.ts, designTokens.ts, motionTokens.ts,
//      accentPreference.ts, density.ts) still hold source values
//
// The (c)/(d) legs are the explicit source-vs-hand-file drift check required
// while call sites are not migrated; frontend vitest tokenSourceParity.test.ts
// repeats (d) natively in TS so the mobile suite also fails in place.
//
// Run:   node packages/tokens/bin/compile.mjs          — write generated output
//        node packages/tokens/bin/compile.mjs --check  — verify, no writes (CI)
// Exit:  0 clean/in-sync · 1 drift or schema error
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SRC_FILE = join(ROOT, 'packages', 'tokens', 'tokens.json');
const GLOBALS_CSS = join(ROOT, 'web', 'src', 'app', 'globals.css');
const MOBILE_OUT = join(ROOT, 'frontend', 'src', 'theme', 'coreTokens.generated.ts');
const WEB_MOTION = join(ROOT, 'web', 'src', 'lib', 'motion', 'tokens.ts');
const WEB_COLORS = join(ROOT, 'web', 'src', 'theme', 'tokens.ts');
const MOBILE_FILES = {
  colors: join(ROOT, 'frontend', 'src', 'constants', 'colors.ts'),
  designTokens: join(ROOT, 'frontend', 'src', 'theme', 'designTokens.ts'),
  motionTokens: join(ROOT, 'frontend', 'src', 'theme', 'motionTokens.ts'),
  accentPreference: join(ROOT, 'frontend', 'src', 'theme', 'accentPreference.ts'),
  density: join(ROOT, 'frontend', 'src', 'theme', 'density.ts'),
};
const DIST_DIR = join(ROOT, 'packages', 'tokens', 'dist');
const DIST_CSS = join(DIST_DIR, 'globals.css');
const DIST_TS = join(DIST_DIR, 'coreTokens.generated.ts');

const CHECK = process.argv.includes('--check');
const srcText = readFileSync(SRC_FILE, 'utf8');
const SRC = JSON.parse(srcText);
const HASH = createHash('sha256').update(srcText).digest('hex').slice(0, 16);
const errors = [];

// ── emitters: globals.css regions ────────────────────────────────────────────

const cssDoc = (doc) => `  /* ${doc} */`;

function emitTheme(theme) {
  const lines = [`  color-scheme: ${theme};`];
  for (const t of SRC.color.tokens) {
    const doc = theme === 'dark' ? t.cssDocDark : t.cssDocLight;
    if (doc) lines.push(cssDoc(doc));
    lines.push(`  --${t.css}: ${t[theme]};`);
  }
  lines.push('');
  for (const e of SRC.elevation.tokens) {
    if (e.css === false) continue;
    lines.push(`  --elev-${e.name}: 0 ${e.y}px ${e.blur}px rgba(0, 0, 0, ${e.cssAlpha[theme]});`);
  }
  return lines;
}

function emitColorAliases() {
  return SRC.color.tokens
    .filter((t) => t.alias !== false)
    .map((t) => `  --color-${t.css}: var(--${t.css});`);
}

function emitRadiusBare() {
  const rung = SRC.radius.tokens.find((t) => t.css === SRC.radius.bare);
  return [`  --radius: ${rung.px}px;`];
}

function emitRadius() {
  return SRC.radius.tokens
    .filter((t) => t.cssVar !== false)
    .map((t) => `  --radius-${t.css}: ${t.px}px;`);
}

function emitEaseStandard() {
  const e = SRC.motion.easing.find((x) => x.css === 'standard' && x.themeInline);
  return [`  --ease-standard: ${e.value};`];
}

function emitUpx1() {
  const groups = [];
  groups.push([
    cssDoc(SRC.motionCssDocs.duration),
    ...SRC.motion.cssScale.map((t) => `  --motion-duration-${t.css}: ${t.ms}ms; /* ${t.doc} */`),
  ]);
  groups.push([
    cssDoc(SRC.motionCssDocs.easing),
    ...SRC.motion.easing.filter((e) => !e.themeInline).map((e) => `  --ease-${e.css}: ${e.value};`),
    cssDoc(SRC.motionCssDocs.easingTrail),
  ]);
  groups.push([
    cssDoc(SRC.opacityState.cssDoc),
    ...SRC.opacityState.tokens.map((t) => `  --opacity-state-${t.css}: ${t.value};`),
  ]);
  for (const g of SRC.tracking.groups) {
    groups.push([cssDoc(g.cssDoc), ...g.tokens.map((t) => `  --tracking-${t.css}: ${t.value};`)]);
  }
  return groups.flatMap((g, i) => (i === 0 ? g : ['', ...g]));
}

function emitAccents() {
  const keys = ['brand', 'brandPressed', 'brandSubtle', 'brandBorder'];
  const cssName = { brand: 'brand', brandPressed: 'brand-pressed', brandSubtle: 'brand-subtle', brandBorder: 'brand-border' };
  const emit = (p, theme) => keys.map((k) => `  --${cssName[k]}: ${p[theme].web[k]};`);
  const lines = [];
  for (const p of SRC.accent.presets) {
    if (p.css === false) continue;
    lines.push(`[data-accent="${p.id}"] {`, ...emit(p, 'dark'), '}');
  }
  for (const p of SRC.accent.presets) {
    if (p.css === false) continue;
    lines.push(`[data-theme="light"][data-accent="${p.id}"] {`, ...emit(p, 'light'), '}');
  }
  return lines;
}

function emitDensity() {
  const vars = (m) => [
    `  --density-row-height: ${m.rowHeight}px;`,
    `  --density-row-py: ${m.rowVerticalPadding}px;`,
    `  --density-row-gap: ${m.rowGap}px;`,
    `  --density-gutter: ${m.gutter}px;`,
    `  --density-section-gap: ${m.sectionGap}px;`,
  ];
  const regular = SRC.density.modes.find((m) => m.id === 'regular');
  const lines = [':root {', ...vars(regular), '}'];
  for (const m of SRC.density.modes) {
    if (m.id === 'regular') continue;
    lines.push(`:root[data-density="${m.id}"] {`, ...vars(m), '}');
  }
  return lines;
}

const REGIONS = {
  'theme-dark': () => emitTheme('dark'),
  'theme-light': () => emitTheme('light'),
  'color-aliases': emitColorAliases,
  'radius-bare': emitRadiusBare,
  'radius': emitRadius,
  'ease-standard': emitEaseStandard,
  'upx1': emitUpx1,
  'accents': emitAccents,
  'density': emitDensity,
};

// ── splice ────────────────────────────────────────────────────────────────────

const MARK = (id, end) => `/* @thryft-tokens:${end ? 'end' : 'begin'} ${id} */`;

function spliceRegions(css, reportErrors = true) {
  const lines = css.split('\n');
  for (const [id, emit] of Object.entries(REGIONS)) {
    const begin = MARK(id), end = MARK(id, true);
    const bi = lines.findIndex((l) => l.trim() === begin);
    const ei = lines.findIndex((l) => l.trim() === end);
    if (bi < 0 || ei < 0 || ei <= bi) {
      // diffRegions reports this same condition in --check; callers pass
      // reportErrors=false when they only need the expected text (dist leg).
      if (reportErrors) {
        errors.push(`globals.css: marker pair for region "${id}" not found or inverted`);
      }
      continue;
    }
    lines.splice(bi + 1, ei - bi - 1, ...emit().flatMap((l) => l.split('\n')));
  }
  return lines.join('\n');
}

function diffRegions(css) {
  // Per-region diff so a hand-edit is reported precisely.
  const lines = css.split('\n');
  for (const [id, emit] of Object.entries(REGIONS)) {
    const begin = MARK(id), end = MARK(id, true);
    const bi = lines.findIndex((l) => l.trim() === begin);
    const ei = lines.findIndex((l) => l.trim() === end);
    if (bi < 0 || ei < 0 || ei <= bi) {
      errors.push(`globals.css: marker pair for region "${id}" not found or inverted`);
      continue;
    }
    const actual = lines.slice(bi + 1, ei);
    const expected = emit().flatMap((l) => l.split('\n'));
    const max = Math.max(actual.length, expected.length);
    for (let i = 0; i < max; i++) {
      if (actual[i] !== expected[i]) {
        errors.push(
          `globals.css region "${id}" drifted at generated line ${i + 1}:` +
          `\n    expected: ${JSON.stringify(expected[i])}` +
          `\n    actual  : ${JSON.stringify(actual[i])}` +
          `\n    regenerate with: node packages/tokens/bin/compile.mjs`,
        );
        break;
      }
    }
  }
}

// ── emitters: mobile TS mirror ────────────────────────────────────────────────

function emitMobileTs() {
  const q = (v) => `'${v}'`;
  const objLines = (entries, indent) =>
    entries.map(([k, v]) => `${' '.repeat(indent)}${k}: ${typeof v === 'string' ? q(v) : JSON.stringify(v)},`);
  const colorObj = (theme) => {
    const entries = SRC.color.tokens
      .filter((t) => t.mobile)
      .map((t) => [t.mobile, t[`mobile${theme === 'dark' ? 'Dark' : 'Light'}`] ?? t[theme]]);
    return ['    ' + (theme === 'dark' ? 'dark' : 'light') + ': {', ...objLines(entries, 6), '    },'];
  };
  const numObj = (tokens, keyOf, valOf, indent) =>
    tokens.map((t) => `${' '.repeat(indent)}${keyOf(t)}: ${valOf(t)},`);

  const out = [];
  out.push('/**');
  out.push(' * GENERATED FILE — DO NOT EDIT.');
  out.push(` * Compiled by packages/tokens/bin/compile.mjs from tokens/tokens.json (${SRC.meta.name}@${SRC.meta.version}).`);
  out.push(' * Regenerate: npm run tokens:compile (node packages/tokens/bin/compile.mjs) · drift gate: npm run tokens:check (CI: token-drift job).');
  out.push(` * source-content-sha256: ${HASH}`);
  out.push(' *');
  out.push(' * This is the machine-checkable mobile mirror of the compiled token source.');
  out.push(' * src/__tests__/tokenSourceParity.test.ts asserts the hand-authored mobile');
  out.push(' * token tables (colors.ts, designTokens.ts, motionTokens.ts, accentPreference.ts,');
  out.push(' * density.ts) equal these values — edit the JSON source, not the mirrors.');
  out.push(' */');
  out.push('');
  out.push('export const TOKEN_CONTENT_HASH = ' + q(HASH) + ';');
  out.push('');
  out.push('export const CORE_TOKENS = {');
  out.push('  color: {');
  out.push(...colorObj('dark'));
  out.push(...colorObj('light'));
  out.push('  },');
  out.push('  elevation: {');
  for (const e of SRC.elevation.tokens) {
    out.push(`    ${e.name}: { offsetY: ${e.y}, radius: ${e.blur}, opacity: ${e.mobileAlpha} },`);
  }
  out.push('  },');
  out.push('  radius: {');
  out.push(...numObj(SRC.radius.tokens, (t) => t.mobile, (t) => t.px, 4));
  out.push('  },');
  out.push('  space: {');
  out.push(...numObj(SRC.space.tokens, (t) => t.mobile, (t) => t.px, 4));
  out.push('  },');
  out.push('  motion: {');
  out.push('    duration: {');
  out.push(...numObj(SRC.motion.duration.tokens, (t) => t.mobile, (t) => t.ms, 6));
  out.push('    },');
  out.push('    tier: {');
  out.push(...numObj(SRC.motion.tier, (t) => t.mobile, (t) => t.ms, 6));
  out.push('    },');
  out.push('    stagger: {');
  out.push(...numObj(SRC.motion.stagger, (t) => t.mobile, (t) => t.ms ?? t.count, 6));
  out.push('    },');
  out.push('    transitions: {');
  for (const t of SRC.motion.transitions) {
    const fields = [`duration: ${t.duration}`, `easing: '${t.easing}'`];
    if (t.delay !== undefined) fields.splice(1, 0, `delay: ${t.delay}`);
    if (t.translateY !== undefined) fields.push(`translateY: ${t.translateY}`);
    if (t.translateX !== undefined) fields.push(`translateX: ${t.translateX}`);
    // scaleFrom rides with `peek` — a scale-in preset whose start scale is part
    // of the preset. Without this line the mirror would silently drop it.
    if (t.scaleFrom !== undefined) fields.push(`scaleFrom: ${t.scaleFrom}`);
    out.push(`      ${t.mobile}: { ${fields.join(', ')} },`);
  }
  out.push('    },');
  out.push('    gestures: {');
  out.push(...numObj(SRC.motion.gestures, (t) => t.mobile, (t) => t.value, 6));
  out.push('    },');
  out.push('  },');
  out.push('  opacityState: {');
  out.push(...SRC.opacityState.tokens.map((t) => `    ${t.css}: ${t.value},`));
  out.push('  },');
  out.push('  accent: {');
  for (const p of SRC.accent.presets) {
    out.push(`    ${p.id}: {`);
    out.push(`      label: '${p.label}',`);
    for (const theme of ['dark', 'light']) {
      const c = p[theme].mobile;
      out.push(`      ${theme}: { brand: ${q(c.brand)}, brandPressed: ${q(c.brandPressed)}, brandSubtle: ${q(c.brandSubtle)}, brandBorder: ${q(c.brandBorder)} },`);
    }
    out.push('    },');
  }
  out.push('  },');
  out.push('  density: {');
  for (const m of SRC.density.modes) {
    out.push(`    ${m.id}: { rowHeight: ${m.rowHeight}, rowVerticalPadding: ${m.rowVerticalPadding}, rowGap: ${m.rowGap}, gutter: ${m.gutter}, sectionGap: ${m.sectionGap}, mediaAspectRatio: ${m.mediaAspectRatio}, cardRadius: ${m.cardRadius} },`);
  }
  out.push('  },');
  out.push('} as const;');
  out.push('');
  return out.join('\n');
}

// ── literal extraction (source-vs-hand-file drift legs) ──────────────────────
// Locate `<name> = {` / `<name> = [` then balanced-brace match, so nested
// literals survive. Values are looked up per expected key inside the block —
// mobile tables legitimately carry extra keys we do not compile.

// Length-preserving comment strip (same convention as web/scripts/anti-
// patterns.mjs) — keeps indexes/line numbers aligned while making the
// brace matcher immune to apostrophes and braces inside comments.
const stripComments = (s) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, a) => a + m.slice(a.length).replace(/[^\n]/g, ' '));

function extractBlock(src, marker, open = '{', close = '}') {
  const mi = src.indexOf(marker);
  if (mi < 0) return null;
  // marker may itself end with the opening brace — include that last char
  // so `duration: {` finds its own brace, not the next nested one.
  const oi = src.indexOf(open, mi + marker.length - 1);
  if (oi < 0) return null;
  let depth = 0;
  for (let i = oi; i < src.length; i++) {
    const c = src[i];
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return src.slice(oi + 1, i);
    } else if (c === "'" || c === '"') {
      // skip string literals so braces inside strings don't unbalance
      const q2 = c;
      i++;
      while (i < src.length && src[i] !== q2) i += src[i] === '\\' ? 2 : 1;
    }
  }
  return null;
}

function lookupStr(block, key) {
  const m = block.match(new RegExp(`\\b${key}:\\s*'([^']*)'`));
  return m ? m[1] : null;
}

function lookupNum(block, key) {
  const frac = block.match(new RegExp(`\\b${key}:\\s*(\\d+)\\s*\\/\\s*(\\d+)`));
  if (frac) return Number(frac[1]) / Number(frac[2]);
  const m = block.match(new RegExp(`\\b${key}:\\s*(-?[\\d.]+)`));
  return m ? Number(m[1]) : null;
}

// Resolves a `field: CONST_NAME` member indirection — e.g. mobile Motion
// declares `duration: DURATION` / `spring: SPRINGS` via named consts above
// the exported object rather than inline blocks. Falls back to the literal
// `field: {` block first, then extracts the referenced const's inner block
// from the file scope.
function resolveConstBlock(scopeSrc, containerBlock, field) {
  const direct = extractBlock(containerBlock, `${field}: {`);
  if (direct) return direct;
  const ref = containerBlock.match(new RegExp(`\\b${field}:\\s*([A-Za-z_$][\\w$]*)`));
  if (!ref) return null;
  return extractBlock(scopeSrc, `${ref[1]} = {`);
}

// lookupNum that also resolves `key: CONST.inner` aliases — e.g.
// Motion.tier entries are `instant: DURATION.instant`, so the number lives
// in the named const's block, not the literal position.
function lookupNumRef(block, key, scopeSrc) {
  const lit = lookupNum(block, key);
  if (lit !== null) return lit;
  const ref = block.match(new RegExp(`\\b${key}:\\s*([A-Za-z_$][\\w$]*)\\.([A-Za-z_$][\\w$]*)`));
  if (!ref) return null;
  const inner = extractBlock(scopeSrc, `${ref[1]} = {`);
  return inner ? lookupNum(inner, ref[2]) : null;
}

function checkEq(label, expected, actual) {
  if (expected !== actual) {
    errors.push(`${label}: expected ${JSON.stringify(expected)}, found ${JSON.stringify(actual)}`);
  }
}

function checkMobileParity() {
  const colors = stripComments(readFileSync(MOBILE_FILES.colors, 'utf8'));
  for (const theme of ['dark', 'light']) {
    const block = extractBlock(colors, `${theme.toUpperCase()}_COLORS = {`);
    if (!block) { errors.push(`colors.ts: ${theme.toUpperCase()}_COLORS block not found`); continue; }
    for (const t of SRC.color.tokens) {
      if (!t.mobile) continue;
      const expected = t[`mobile${theme === 'dark' ? 'Dark' : 'Light'}`] ?? t[theme];
      checkEq(`colors.ts ${theme.toUpperCase()}_COLORS.${t.mobile}`, expected, lookupStr(block, t.mobile));
    }
  }

  const dt = stripComments(readFileSync(MOBILE_FILES.designTokens, 'utf8'));
  const radiusBlock = extractBlock(dt, 'export const Radius = {');
  for (const t of SRC.radius.tokens) checkEq(`designTokens.ts Radius.${t.mobile}`, t.px, lookupNum(radiusBlock ?? '', t.mobile));
  const spaceBlock = extractBlock(dt, 'export const Space = {');
  for (const t of SRC.space.tokens) checkEq(`designTokens.ts Space.${t.mobile}`, t.px, lookupNum(spaceBlock ?? '', t.mobile));
  const elevBlock = extractBlock(dt, 'export const Elevation = {');
  for (const e of SRC.elevation.tokens) {
    const sub = elevBlock ? extractBlock(elevBlock, `${e.name}: {`) : null;
    if (!sub) { errors.push(`designTokens.ts Elevation.${e.name} not found`); continue; }
    checkEq(`designTokens.ts Elevation.${e.name}.shadowRadius`, e.blur, lookupNum(sub, 'shadowRadius'));
    checkEq(`designTokens.ts Elevation.${e.name}.shadowOpacity`, e.mobileAlpha, lookupNum(sub, 'shadowOpacity'));
    const off = extractBlock(sub, 'shadowOffset: {');
    checkEq(`designTokens.ts Elevation.${e.name}.shadowOffset.height`, e.y, off ? lookupNum(off, 'height') : null);
  }

  const mt = stripComments(readFileSync(MOBILE_FILES.motionTokens, 'utf8'));
  const motion = extractBlock(mt, 'export const Motion = {');
  if (!motion) { errors.push('motionTokens.ts: Motion block not found'); return; }
  const dur = resolveConstBlock(mt, motion, 'duration');
  for (const t of SRC.motion.duration.tokens) checkEq(`motionTokens.ts Motion.duration.${t.mobile}`, t.ms, lookupNum(dur ?? '', t.mobile));
  const tier = extractBlock(motion, 'tier: {');
  for (const t of SRC.motion.tier) checkEq(`motionTokens.ts Motion.tier.${t.mobile}`, t.ms, lookupNumRef(tier ?? '', t.mobile, mt));
  const stag = extractBlock(motion, 'stagger: {');
  for (const t of SRC.motion.stagger) checkEq(`motionTokens.ts Motion.stagger.${t.mobile}`, t.ms ?? t.count, lookupNum(stag ?? '', t.mobile));
  checkTransitions(motion, 'motionTokens.ts Motion.transitions');
  const ges = extractBlock(motion, 'gestures: {');
  for (const t of SRC.motion.gestures) checkEq(`motionTokens.ts Motion.gestures.${t.mobile}`, t.value, lookupNum(ges ?? '', t.mobile));

  const ap = stripComments(readFileSync(MOBILE_FILES.accentPreference, 'utf8'));
  const presets = extractBlock(ap, 'ACCENT_PRESETS: AccentPresetDefinition[] = [', '[', ']') ??
    extractBlock(ap, 'ACCENT_PRESETS = [', '[', ']');
  if (!presets) { errors.push('accentPreference.ts: ACCENT_PRESETS not found'); return; }
  for (const p of SRC.accent.presets) {
    const pi = presets.indexOf(`id: '${p.id}'`);
    if (pi < 0) { errors.push(`accentPreference.ts: preset "${p.id}" not found`); continue; }
    checkEq(`accentPreference.ts ${p.id}.label`, p.label, lookupStr(presets.slice(pi), 'label'));
    for (const theme of ['dark', 'light']) {
      const tb = extractBlock(presets.slice(pi), `${theme}: {`);
      for (const k of ['brand', 'brandPressed', 'brandSubtle', 'brandBorder']) {
        checkEq(`accentPreference.ts ${p.id}.${theme}.${k}`, p[theme].mobile[k], tb ? lookupStr(tb, k) : null);
      }
    }
  }

  const den = stripComments(readFileSync(MOBILE_FILES.density, 'utf8'));
  const dconf = extractBlock(den, 'DENSITY_CONFIGS');
  for (const m of SRC.density.modes) {
    const mb = dconf ? extractBlock(dconf, `${m.id}: {`) : null;
    if (!mb) { errors.push(`density.ts: mode "${m.id}" not found`); continue; }
    for (const k of ['rowHeight', 'rowVerticalPadding', 'rowGap', 'gutter', 'sectionGap', 'mediaAspectRatio', 'cardRadius']) {
      checkEq(`density.ts ${m.id}.${k}`, m[k], lookupNum(mb, k));
    }
  }
}

function checkTransitions(containerBlock, label) {
  const tr = containerBlock ? extractBlock(containerBlock, 'transitions: {') : null;
  if (!tr) { errors.push(`${label}: transitions block not found`); return; }
  for (const t of SRC.motion.transitions) {
    const tb = extractBlock(tr, `${t.mobile}: {`);
    if (!tb) { errors.push(`${label}.${t.mobile} not found`); continue; }
    checkEq(`${label}.${t.mobile}.duration`, t.duration, lookupNum(tb, 'duration'));
    checkEq(`${label}.${t.mobile}.easing`, t.easing, lookupStr(tb, 'easing'));
    if (t.translateY !== undefined) checkEq(`${label}.${t.mobile}.translateY`, t.translateY, lookupNum(tb, 'translateY'));
    if (t.translateX !== undefined) checkEq(`${label}.${t.mobile}.translateX`, t.translateX, lookupNum(tb, 'translateX'));
    if (t.scaleFrom !== undefined) checkEq(`${label}.${t.mobile}.scaleFrom`, t.scaleFrom, lookupNum(tb, 'scaleFrom'));
  }
}

function checkWebMotionParity() {
  const src = stripComments(readFileSync(WEB_MOTION, 'utf8'));
  const motion = extractBlock(src, 'export const MOTION = {');
  if (!motion) { errors.push('web/src/lib/motion/tokens.ts: MOTION block not found'); return; }
  const dur = resolveConstBlock(src, motion, 'duration');
  for (const t of SRC.motion.duration.tokens.filter((x) => x.web !== false)) {
    checkEq(`web MOTION.duration.${t.mobile}`, t.ms, lookupNum(dur ?? '', t.mobile));
  }
  const tier = extractBlock(motion, 'tier: {');
  for (const t of SRC.motion.tier) checkEq(`web MOTION.tier.${t.mobile}`, t.ms, lookupNumRef(tier ?? '', t.mobile, src));
  const stag = extractBlock(motion, 'stagger: {');
  for (const t of SRC.motion.stagger) checkEq(`web MOTION.stagger.${t.mobile}`, t.ms ?? t.count, lookupNum(stag ?? '', t.mobile));
  checkTransitions(motion, 'web MOTION.transitions');
  const ges = extractBlock(motion, 'gestures: {');
  for (const t of SRC.motion.gestures.filter((x) => x.web !== false)) {
    checkEq(`web MOTION.gestures.${t.mobile}`, t.value, lookupNum(ges ?? '', t.mobile));
  }
}

// web/src/theme/tokens.ts is the JS-side copy of the palette for values a
// component needs as data, so a hex here that differs from the source is one
// token rendering two colours depending on which path asked for it. Only hex
// rungs are compared: the mirror writes rgba() in its own spacing, and a
// formatting difference is not a colour difference. Keys the mirror does not
// carry are skipped — it is a subset by design, not a generated mirror.
function checkWebColorParity() {
  if (!existsSync(WEB_COLORS)) return;
  const src = stripComments(readFileSync(WEB_COLORS, 'utf8'));
  for (const theme of ['dark', 'light']) {
    const block = extractBlock(src, `${theme.toUpperCase()}_COLORS = {`);
    if (!block) { errors.push(`web/src/theme/tokens.ts: ${theme.toUpperCase()}_COLORS block not found`); continue; }
    for (const t of SRC.color.tokens) {
      if (!t.mobile) continue;
      const expected = t[theme];
      if (!/^#[0-9a-f]{6}$/i.test(expected)) continue;
      const actual = lookupStr(block, t.mobile);
      if (actual == null) continue;
      if (!/^#[0-9a-f]{6}$/i.test(actual)) continue;
      checkEq(
        `web/src/theme/tokens.ts ${theme.toUpperCase()}_COLORS.${t.mobile}`,
        expected.toUpperCase(),
        actual.toUpperCase(),
      );
    }
  }
}

// ── run ───────────────────────────────────────────────────────────────────────

// Line-ending tolerance: generated artefacts are LF by contract (.gitattributes
// pins the mirrors), but a Windows checkout may feed this script CRLF content.
// Normalise before comparing so the gate judges content, not checkout hygiene.
const normLf = (s) => s.replace(/\r\n/g, '\n');

const expectedMobileTs = emitMobileTs();
const currentCss = normLf(readFileSync(GLOBALS_CSS, 'utf8'));

if (CHECK) {
  diffRegions(currentCss);
  const actualTs = existsSync(MOBILE_OUT) ? normLf(readFileSync(MOBILE_OUT, 'utf8')) : null;
  if (actualTs === null) {
    errors.push(`${MOBILE_OUT} missing — run node packages/tokens/bin/compile.mjs`);
  } else if (actualTs !== expectedMobileTs) {
    const a = actualTs.split('\n'), e = expectedMobileTs.split('\n');
    const i = a.findIndex((l, n) => l !== e[n]);
    errors.push(
      `coreTokens.generated.ts drifted at line ${i + 1}:` +
      `\n    expected: ${JSON.stringify(e[i])}` +
      `\n    actual  : ${JSON.stringify(a[i])}` +
      `\n    regenerate with: node packages/tokens/bin/compile.mjs`,
    );
  }
  // dist legs — the package ships byte-copies of both generated outputs.
  // spliceRegions(reportErrors=false) yields the expected css without
  // re-reporting marker violations diffRegions already collected.
  const expectedCss = spliceRegions(currentCss, false);
  const distCss = existsSync(DIST_CSS) ? normLf(readFileSync(DIST_CSS, 'utf8')) : null;
  if (distCss === null) {
    errors.push(`${DIST_CSS} missing — run node packages/tokens/bin/compile.mjs`);
  } else if (distCss !== expectedCss) {
    errors.push(
      'packages/tokens/dist/globals.css drifted from web/src/app/globals.css compiled output:' +
      '\n    regenerate with: node packages/tokens/bin/compile.mjs',
    );
  }
  const distTs = existsSync(DIST_TS) ? normLf(readFileSync(DIST_TS, 'utf8')) : null;
  if (distTs === null) {
    errors.push(`${DIST_TS} missing — run node packages/tokens/bin/compile.mjs`);
  } else if (distTs !== expectedMobileTs) {
    errors.push(
      'packages/tokens/dist/coreTokens.generated.ts drifted from compiled output:' +
      '\n    regenerate with: node packages/tokens/bin/compile.mjs',
    );
  }
  checkWebMotionParity();
  checkWebColorParity();
  checkMobileParity();

  if (errors.length) {
    console.error(`@thryft/tokens drift check FAILED — ${errors.length} violation(s):`);
    for (const e of errors) console.error(`\n  ✗ ${e}`);
    console.error('\nSource of truth: packages/tokens/tokens.json · fix by editing the source and regenerating.');
    process.exit(1);
  }
  console.log('@thryft/tokens drift check passed — all compiled regions and platform mirrors in sync.');
} else {
  const next = spliceRegions(currentCss);
  if (errors.length) {
    for (const e of errors) console.error(`  ✗ ${e}`);
    process.exit(1);
  }
  writeFileSync(GLOBALS_CSS, next);
  writeFileSync(MOBILE_OUT, expectedMobileTs);
  mkdirSync(DIST_DIR, { recursive: true });
  writeFileSync(DIST_CSS, next);
  writeFileSync(DIST_TS, expectedMobileTs);
  console.log(`@thryft/tokens compiled (source sha256:${HASH})`);
  console.log(`  → web/src/app/globals.css — ${Object.keys(REGIONS).length} generated regions spliced`);
  console.log(`  → frontend/src/theme/coreTokens.generated.ts`);
  console.log(`  → packages/tokens/dist/{globals.css,coreTokens.generated.ts}`);
}
