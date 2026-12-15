#!/usr/bin/env node
/**
 * Icon grammar checker — R119 audit tooling.
 *
 * Complements the hit-target gate inside check-visual-release-gates.mjs
 * (icon-only Pressable without hitSlop). Hit-targets are already gated; this
 * script audits the *grammar* side that is not yet automatically checked:
 * icon-family consistency and optical-size discipline, which AGENTS.md §4 /
 * §38.2 / §38.6 call out as the "inconsistent primitives" AI tell.
 *
 * Rules enforced (static, heuristic — a review trigger, not a compiler):
 *
 *   1. foreign-icon-family    — any vector icon family other than Ionicons
 *      (MaterialIcons, Feather, FontAwesome, …) or react-native-vector-icons.
 *      The app standard is ONE vector family (Ionicons) plus the custom SVG
 *      glyph layers (AppGlyph / CreatorGlyph). [warn]
 *   2. raw-ionicons-bypass    — <Ionicons> rendered directly in a surface file
 *      instead of the AppIcon / AppIconButton primitives. [warn]
 *   3. mixed-icon-families    — ≥2 distinct icon families rendered in one file.
 *      warn when a foreign vector family is involved; info for the sanctioned
 *      Ionicons + AppGlyph/CreatorGlyph split (verify intent). [warn/info]
 *      A call that reaches a family through a control primitive is counted by the
 *      channel it uses, not by the primitive's name: CreatorToolButton,
 *      CreatorIconButton, CreatorSegmentControl and CreatorPrimaryButton each offer a
 *      `glyph` channel (the department's own nouns) and an `icon` channel (Ionicons),
 *      and a file that passes `icon=` everywhere renders one family. Classifying every
 *      such call as one family hid the two rails that really mix — ContextToolRail and
 *      LookEdgeToolRail — and reported ProductPicker as mixed when it never draws a
 *      custom glyph. A call whose channel comes from data is left with the historical
 *      classification: it is undecidable statically, and saying so is better than
 *      guessing.
 *   4. mixed-icon-primitive   — <AppIcon>/<AppIconButton> and raw <Ionicons>
 *      in the same file. Same family, but the primitive convention is
 *      bypassed right next to where it is followed. [warn]
 *   5. hardcoded-icon-size    — numeric size={N} that exactly matches an
 *      IconSize / IconGrammar token value — should use the token. [warn]
 *   6. off-band-icon-size     — numeric size={N} outside every declared
 *      optical band (12–18 badge/metadata, 20–24 standard, 28–32 hero, 48
 *      display). No band owns these sizes. [warn]
 *   7. banned-icon-glyph      — banned metaphor glyphs per AGENTS.md §38.2
 *      (sparkles-outline, color-wand-outline, rocket-outline). [warn]
 *   8. shield-context-review  — shield-outline is banned outside
 *      protection-program contexts; flagged for human verification. [info]
 *   9. raw-icon-color         — color='#hex'/rgb()/hsl()/'white'/'black' on
 *      AppIcon/AppIconButton/AppGlyph bypasses the role layer: colorRole or a
 *      theme token key resolves through the theme, a literal does not.
 *      (Gestalt's CUSTOM(color, justification) demands a written reason for
 *      exactly this escape hatch.) [warn]
 *  10. icon-color-role-shadow — colorRole and color set together: the role
 *      wins and `color` is dead code. [warn]
 *  11. invalid-icon-color-role — colorRole literal outside the closed role
 *      set declared in theme/iconTokens.ts (IconColorRoleMap). [warn]
 *  12. undeclared-icon-intent  — <AppIcon>/<AppGlyph> with none of
 *      decorative/accessible/accessibilityLabel (and no spread that could
 *      carry them): the icon's accessibility intent is undeclared. Since the
 *      glyph layers made "presentational" the default posture, an undeclared
 *      glyph is hidden rather than announced. [warn]
 *      Ratchet closed 2026-11-10: the last 25 undeclared sites were reviewed
 *      one by one and each was confirmed decorative (labelled control, adjacent
 *      text, or an `accessible={false}` container), or — for the one that was
 *      carrying meaning inside a merged accessible element — moved into that
 *      element's own label (ShareCard). The count is 0, so this rule is warn
 *      level: a new undeclared icon now fails `--strict` instead of joining a
 *      backlog nobody re-reads.
 *      Where a meaning-carrying glyph needed a label, the label came from the
 *      catalogues (`common.trust.verified` is present in all thirteen locales),
 *      not from inline English copy.
 *  13. control-primitive-glyph-weight — a file in the creator control-primitive layer
 *      (src/creator/controls/) that renders BOTH families must give its <CreatorGlyph>
 *      an explicit strokeWidth. The two channels of one control primitive are siblings
 *      in one control group, and a control group carries one optical weight: the
 *      department declares that weight as IONICONS_MATCH_STROKE
 *      (creator/controls/glyphs/glyphShared.ts:36) because Ionicons' own paths are
 *      lighter than the house weight (2.0 — `STROKE_WIDTH` at glyphShared.ts:16), and AGENTS.md §4 forbids mixing 1.5 and 2.0
 *      outlines in one component family. Leaving the choice to each call site is how the
 *      disagreement arrived — measured 2026-11-13, two of the four primitives honoured the
 *      rule (CreatorPrimaryButton, CreatorSegmentControl) and two did not (CreatorToolButton,
 *      the button the tool rails are built on, and CreatorIconButton's glyph channel), while
 *      every human call site that used the glyph channel already passed the constant: 5 of 5.
 *      The rule is warn level and opens at 0 findings: the weight is the primitive's
 *      decision now, so a control primitive that forgets it fails `--strict`. [warn]
 *  14. two-branch-icon-slot-size — one icon slot drawn by two mutually-exclusive branches
 *      (`glyph ? <AppGlyph …/> : icon ? <AppIcon …/>`) draws both branches at one size. Which
 *      family a row draws is a per-row decision; how large the slot is, is not. Measured
 *      2026-11-13: components/settings/SettingsRow.tsx drew its authored branch at IconSize.md
 *      (20pt) and its font branch at IconSize.lg (24pt) inside one 28×28 target, and its 150 call
 *      sites inherited the split — one region with two optical bands and two families, which AGENTS.md
 *      §4 does not allow. Four files contain the shape and all four now pass one value to both
 *      branches, so this opens at 0 findings too. [warn]
 *      The components that offer both channels are derived from their own source, not written down.
 *      Until today this file carried a list naming four control primitives. Measured against the
 *      source, six components have that shape: the four named ones plus
 *      components/settings/SettingsRow.tsx and creator/studio/OverflowMenu.tsx:OverflowItem — the
 *      primitives behind every settings row in the app and every row of the creator overflow menu,
 *      invisible to every rule that keys off dual-channel-ness. That is how one shared row primitive
 *      came to draw 20 authored rows at IconSize.md and 130 font rows at IconSize.lg inside the same
 *      28pt target. A component qualifies through its own props, or through a props type that carries
 *      both channels (CreatorSegmentControl reaches it through `segments: SegmentOption[]`). A call
 *      that selects neither channel is reported as selecting neither: an earlier version of this file
 *      guessed a family there, which counted 20 rows that draw no glyph as authored glyphs. The
 *      counts are printed in the report; `--self-check` runs the two-branch rule against fixtures;
 *      `.flagship/scripts/dual-channel-primitives.cjs` is the independent instrument this detection
 *      was checked against.
 *      Rule 13's scope is a measurement too: read off behaviour it would flag five <CreatorGlyph>
 *      calls in three files whose authored glyph is the only glyph in its group, where the house
 *      weight is the correct weight. The group is not visible to a scan, so the scope stays where one
 *      group provably carries both families and the difference is recorded in the rule itself.
 *  15. creator-glyph-weight-claim — a comment inside the creator glyph family (src/creator/controls/**,
 *      glyphs/glyphShared.ts included) may not name a stroke weight that family's own constants do not
 *      declare. The weights are read from that file's STROKE-named constants, never written into this rule.
 *      check-house-glyph-parity.mjs already holds the two house noun trees to exactly this rule, and the
 *      creator family carries its own numbers with no equivalent check. Measured 2026-11-18:
 *      CreatorIconButton.tsx:68, CreatorToolButton.tsx:224 and this file's own rule-13 text all stated the
 *      house weight as 1.9 while glyphShared.ts:16 declares STROKE_WIDTH = 2.0 — nothing in either tree has
 *      drawn 1.9, so the number existed only in prose, and prose is what the next author copies into a
 *      glyph. Three claim shapes are read: "house weight (N)", "N stroke width|weight|built", and a constant
 *      name followed by a value. Past-tense wording is exempt, a number following a § citation is exempt,
 *      and a claim stated only as a {@link} is invisible to this rule — said rather than hidden. Warn level,
 *      opens at 0 findings; `--self-check` runs both states of the real defect against fixtures. [warn]
 *
 * Enforcement: warn-only by default (exit 0) — a large migration backlog
 * exists, matching check-surface-density.mjs semantics. `--strict` exits 1
 * on any warn-level violation for future CI wiring.
 *
 * Run via: npm run check:icons        (human report)
 *          npm run check:icons -- --json   (machine-readable findings for a work list)
 *          npm run check:icons -- --strict (CI gate: any warn-level finding fails)
 *          npm run check:icons -- --self-check (fixture run: a rule must report the defect it
 *              claims to report, and stay quiet on the corrected shape — no device, no app run)
 */

import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, rmSync } from 'fs';
import { join, resolve, extname, relative } from 'path';

const ROOT = resolve(import.meta.dirname, '..');
const SRC = join(ROOT, 'src');

const SCAN_EXTENSIONS = new Set(['.tsx']);
const EXCLUDE_DIRS = new Set(['__tests__', 'node_modules', '__mocks__']);

// ─── Icon primitives that are ALLOWED to render raw vector glyphs ────────────
// These files are the convention itself — everything else should consume them.
const PRIMITIVE_FILES = new Set([
  'src/components/common/AppIcon.tsx', // the primitive — wraps Ionicons
  'src/components/common/HouseGlyphs.tsx', // the nouns this product draws; AppIcon consults this first
  'src/components/agents/AgentIcon.tsx', // dynamic glyphMap resolver primitive
  'src/creator/controls/CreatorIconButton.tsx', // renders CreatorGlyph OR Ionicons
]);

// ─── Files that OWN a sanctioned icon layer ──────────────────────────────────
// Rule 1 exempts the sanctioned layers ('appglyph', 'creatorglyph') by family,
// but a layer's owner file must import its family to implement it. These files
// are that ownership; the exemption is per-file and per-family, so the same
// family imported anywhere else is still a foreign-family violation.
const SANCTIONED_FAMILY_OWNERS = {
  // The appglyph layer: a semantic-name registry (APP_GLYPH_REGISTRY) over
  // MaterialCommunityIcons — the second sanctioned family, documented here and
  // in theme/iconTokens.ts's state-grammar notes.
  'src/components/common/AppGlyph.tsx': ['MaterialCommunityIcons'],
};

// ─── Optical size system ─────────────────────────────────────────────────────
// IconSize (theme/iconTokens.ts): micro:12 xs:14 sm:16 compact:18 md:20 standard:22 lg:24 xl:28 hero:32 xxl:40 display:48
// IconGrammar (theme/designTokens.ts): badge:12 metadata:16 standard:22 hero:28
const ICON_SIZE_TOKENS = new Map([
  [12, 'IconSize.micro / IconGrammar.badge'],
  [14, 'IconSize.xs'],
  [16, 'IconSize.sm / IconGrammar.metadata'],
  [18, 'IconSize.compact'],
  [20, 'IconSize.md'],
  [22, 'IconSize.standard / IconGrammar.standard'],
  [24, 'IconSize.lg'],
  [28, 'IconSize.xl / IconGrammar.hero'],
  [32, 'IconSize.hero'],
  [40, 'IconSize.xxl'],
  [48, 'IconSize.display'],
]);

// Declared optical bands — a numeric size is "off-band" when no band owns it.
// badge 12–14 + metadata 14–18 merge to 12–18; standard 20–24; hero 28–32;
// state 40 exactly; display 48 exactly.
const OPTICAL_BANDS = [
  { min: 12, max: 18, label: 'badge/metadata' },
  { min: 20, max: 24, label: 'standard' },
  { min: 28, max: 32, label: 'hero' },
  { min: 40, max: 40, label: 'state' },
  { min: 48, max: 48, label: 'display' },
];

function inOpticalBand(n) {
  return OPTICAL_BANDS.some((b) => n >= b.min && n <= b.max);
}

// ─── Icon families ───────────────────────────────────────────────────────────
// Foreign vector families — anything other than Ionicons violates the
// one-family rule outright.
const FOREIGN_VECTOR_FAMILIES = [
  'MaterialIcons',
  'MaterialCommunityIcons',
  'FontAwesome',
  'FontAwesome5',
  'FontAwesome6',
  'Feather',
  'Entypo',
  'AntDesign',
  'Octicons',
  'Foundation',
  'Fontisto',
  'SimpleLineIcons',
  'EvilIcons',
  'Zocial',
];

// JSX element name → canonical family. AppIcon/AppIconButton render Ionicons
// underneath, so they belong to the 'ionicons' family; the raw/primitive
// distinction is handled by the mixed-icon-primitive rule, not here.
const ELEMENT_FAMILY = new Map([
  ['Ionicons', 'ionicons'],
  ['AppIcon', 'ionicons'],
  ['AppIconButton', 'ionicons'],
  ['AgentIcon', 'ionicons'],
  ['AppGlyph', 'appglyph'],
  ['CreatorGlyph', 'creatorglyph'],
  ['CreatorIconButton', 'creatorglyph'],
  ...FOREIGN_VECTOR_FAMILIES.map((f) => [f, f]),
]);

// ─── Components that offer both icon channels, derived from the source ────────
// Which family a call draws is decided by the prop that call uses — `glyph` for the department's
// own nouns, `icon` for a universal action — not by the component's name. Until 2026-11-13 this
// file carried a written list of four control primitives. A class named by example is only found
// where someone already wrote the example down: measured against the source, six components offer
// both channels and the list named four. `SettingsRow` (every settings row in the app) and
// `OverflowItem` (every row of the creator overflow menu) were invisible to every rule that keys off
// dual-channel-ness, which is how one shared row primitive came to draw its two families at 20pt and
// 24pt in the same 28pt slot. Detection is structural now: a component qualifies when its own
// parameter list, or the props type it consumes, declares both channels, and its own file renders
// both families. The authored family recorded for it is the family that file actually renders, so a
// call is classified as accurately as the primitive it calls.
const CHANNEL_DECLARATION = {
  authored: /\b(?:glyph|glyphName|noun|houseGlyph)\b/,
  font: /\b(?:icon|iconName|iconNameKey)\b/,
};
const CHANNEL_CALL = { authored: /\bglyph\s*=/, font: /\bicon\s*=/ };
const COMPONENT_DECLARATION =
  /export\s+(?:async\s+)?function\s+([A-Z][A-Za-z0-9_]*)|export\s+const\s+([A-Z][A-Za-z0-9_]*)\s*=\s*(?:React\.memo\(\s*)?function\s+([A-Z][A-Za-z0-9_]*)/g;

/** Walk a bracketed region from `start` (the index of `open`) to its matching `close`. */
function bracketEnd(src, start, open, close) {
  let depth = 0;
  for (let i = start; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      i += 1;
      while (i < src.length && src[i] !== quote) {
        if (src[i] === '\\') i += 1;
        i += 1;
      }
      continue;
    }
    if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** The types in this file that declare both channels, by name. A component whose props carry one of
 *  these selects the family from data, row by row — the decision is still the component's. */
function dualChannelTypes(src) {
  const names = new Set();
  const declaration = /(?:interface|type)\s+([A-Za-z][A-Za-z0-9_]*)\b[^{;]*\{/g;
  let m;
  while ((m = declaration.exec(src)) !== null) {
    const bodyEnd = bracketEnd(src, src.indexOf('{', m.index), '{', '}');
    if (bodyEnd === -1) continue;
    const body = src.slice(m.index, bodyEnd + 1);
    if (CHANNEL_DECLARATION.authored.test(body) && CHANNEL_DECLARATION.font.test(body)) names.add(m[1]);
  }
  return names;
}

/** A component declaration's own parameter list, the props type it consumes, and the props whose type
 *  is a dual-channel type (the data half of a two-channel surface). */
function componentSurface(src, declIndex, dualTypes) {
  const open = src.indexOf('(', declIndex);
  if (open === -1) return null;
  const close = bracketEnd(src, open, '(', ')');
  if (close === -1) return null;
  const params = src.slice(open, close + 1);
  // The props type a component consumes, in the three forms this codebase writes it: a destructure
  // annotated after the closing brace, a named parameter annotated directly, or React.FC<Props>.
  const typeMatch =
    params.match(/\}\s*:\s*([A-Za-z][A-Za-z0-9_]*)\s*\)/) ||
    params.match(/\(\s*[A-Za-z][A-Za-z0-9_]*\s*:\s*([A-Za-z][A-Za-z0-9_]*)\s*\)/) ||
    params.match(/React\.FC<\s*([A-Za-z][A-Za-z0-9_]*)\s*>/);
  const typeName = typeMatch ? typeMatch[1] : null;
  let body = params;
  if (typeName) {
    const decl = new RegExp(`(?:interface|type)\\s+${typeName}\\b[^{]*\\{`).exec(src);
    if (decl) {
      const bodyEnd = bracketEnd(src, src.indexOf('{', decl.index), '{', '}');
      if (bodyEnd !== -1) body += `\n${src.slice(decl.index, bodyEnd + 1)}`;
    }
  }
  const dataChannels = new Set();
  for (const dualType of dualTypes) {
    const member = new RegExp(
      `\\b([a-zA-Z][A-Za-z0-9_]*)\\s*\\??\\s*:\\s*(?:readonly\\s+)?${dualType}\\b`,
      'g',
    );
    let mm;
    while ((mm = member.exec(body)) !== null) dataChannels.add(mm[1]);
  }
  return { body, dataChannels };
}

/** @returns {Map<string, {rel: string, authoredFamily: string, dataChannels: string[]}>} */
function detectDualChannelControls(files) {
  const found = new Map();
  for (const file of files) {
    const rel = relPath(file);
    const src = readFileSync(file, 'utf-8');
    // The families this file renders, read from the primitive elements themselves.
    let authoredFamily = null;
    let rendersFont = false;
    for (const [element, family] of ELEMENT_FAMILY) {
      if (!(family === 'appglyph' || family === 'creatorglyph' || family === 'ionicons')) continue;
      if (!new RegExp(`<${element}\\b`).test(src)) continue;
      if (family === 'ionicons') rendersFont = true;
      else authoredFamily = family;
    }
    if (!authoredFamily || !rendersFont) continue;
    const dualTypes = dualChannelTypes(src);
    COMPONENT_DECLARATION.lastIndex = 0;
    let m;
    while ((m = COMPONENT_DECLARATION.exec(src)) !== null) {
      const name = m[1] || m[2] || m[3];
      const surface = componentSurface(src, m.index, dualTypes);
      if (!surface) continue;
      const declaresBoth =
        (CHANNEL_DECLARATION.authored.test(surface.body) && CHANNEL_DECLARATION.font.test(surface.body)) ||
        surface.dataChannels.size > 0;
      if (!declaresBoth) continue;
      found.set(name, { rel, authoredFamily, dataChannels: [...surface.dataChannels] });
    }
  }
  return found;
}

let dualChannelControls = new Map();

/** @returns {string[]} the families this call renders; empty when the call selects no channel. */
function familiesRenderedBy(element, tag) {
  const dual = dualChannelControls.get(element);
  if (dual) {
    const out = [];
    const selectsAuthored =
      CHANNEL_CALL.authored.test(tag) ||
      dual.dataChannels.some((prop) => new RegExp(`\\b${prop}\\s*=`).test(tag));
    if (selectsAuthored) out.push(dual.authoredFamily);
    if (CHANNEL_CALL.font.test(tag)) out.push('ionicons');
    // A call that selects neither channel — `{...spread}`, or no icon at all — draws nothing this
    // scan can name. Guessing a family there is how a rule invented findings: SettingsRow's rows
    // without an icon draw no glyph, and an earlier version of this file counted every one of them
    // as an authored glyph.
    return out;
  }
  const single = ELEMENT_FAMILY.get(element);
  return single ? [single] : [];
}

// Built after the scan that derives the dual-channel primitives, so their calls are classified too.
let ICON_ELEMENTS = [];
function buildIconElementMatcher() {
  ICON_ELEMENTS = [
    ...ELEMENT_FAMILY.keys(),
    ...[...dualChannelControls.keys()].filter((n) => !ELEMENT_FAMILY.has(n)),
  ];
  ELEMENT_OPEN = new RegExp(`<(${ICON_ELEMENTS.join('|')})\\b`, 'g');
}

// Raw vector elements that bypass the AppIcon convention when rendered
// directly in a surface file.
const RAW_VECTOR_ELEMENTS = new Set(['Ionicons', ...FOREIGN_VECTOR_FAMILIES]);

// Elements whose `size` prop is a glyph size (AppIconButton.size is the glyph;
// its hit target is `hitSize` — deliberately NOT scanned).
// The dual-family control primitives are not size-scanned: their glyph size is decided inside the
// primitive (CreatorToolButton draws at IconSize.lg whatever the caller asks), so the optical band
// belongs where the glyph is drawn. They are detected only so rule 3 can read their channels.
const SIZE_SCAN_ELEMENTS = new Set(ELEMENT_FAMILY.keys());
// An explicit stroke weight on a custom glyph — any value, including a variable the primitive
// defaults. Rule 13 asks whether the weight was declared, not which number was chosen: the number
// is an optical decision (AGENTS.md §29), the silence is the defect.
const STROKE_WEIGHT_PROP = /\bstrokeWidth\s*=/;

// The size a call asks for, as written: a token member (IconSize.lg), a named constant
// (ICON_SLOT_SIZE), or a number. Rule 14 compares how two branches of one slot answer that question,
// which needs the expression the author wrote, not the number it evaluates to.
const SIZE_VALUE = /\bsize\s*=\s*(?:\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}|'([^']*)'|"([^"]*)")/;

// One slot, two mutually-exclusive branches: the conditional chain that chooses which family a single
// leading-icon target draws. This is the shape in which "which family, at which size" is one decision.
// Sizes elsewhere in the same file may belong to other slots — a trailing disclosure chevron is not
// the leading target — and are not this rule's business.
const TWO_BRANCH_ICON_SLOT =
  /\b(?:glyph|glyphName|noun|houseGlyph)\s*\?[\s\S]{0,700}?<(?:AppGlyph|CreatorGlyph)[\s\S]{0,900}?\)\s*:\s*[\s\S]{0,160}?\b(?:icon|iconName)\s*\?[\s\S]{0,900}?<(?:AppIcon|AppIconButton|Ionicons)[\s\S]{0,700}?(?:\/>|>)/g;

// ─── Banned glyphs (AGENTS.md §38.2) ─────────────────────────────────────────
// Hard bans: flagged wherever the quoted literal appears.
const BANNED_GLYPH_LITERALS = new Map([
  ['sparkles-outline', { replacement: "concept='sparkle' (→ bulb-outline)", reason: 'AI/magic metaphor banned' }],
  ['color-wand-outline', { replacement: 'color-filter-outline', reason: 'magic metaphor banned' }],
  ['rocket-outline', { replacement: 'trending-up-outline', reason: 'novelty boost metaphor banned' }],
]);
// Bare glyph names — only flagged inside an icon name/icon/glyph prop where
// the value is passed through as a raw glyph (raw vector elements). AppIcon's
// semantic name 'sparkles' resolves to bulb-outline via SemanticIconMap and
// is legitimate.
const BANNED_BARE_GLYPHS = new Map([
  ['sparkles', { replacement: "concept='sparkle'", reason: 'AI/magic metaphor banned' }],
  ['color-wand', { replacement: 'color-filter', reason: 'magic metaphor banned' }],
  ['rocket', { replacement: 'trending-up', reason: 'novelty boost metaphor banned' }],
]);
// shield-outline is banned OUTSIDE protection-program contexts — info-level
// human review, cannot be decided statically.
const REVIEW_GLYPHS = new Map([
  ['shield', 'resolves to shield-outline — verify protection-program context (AGENTS.md §38.2)'],
  ['shield-outline', 'verify protection-program context (AGENTS.md §38.2)'],
  ['shield-half-outline', 'verify protection-program context (AGENTS.md §38.2)'],
]);

// ─── File walking ────────────────────────────────────────────────────────────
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

function relPath(filePath) {
  return relative(ROOT, filePath).replace(/\\/g, '/');
}

/**
 * Find the end of a JSX opening tag, skipping {expressions}, strings and comments.
 * Returns the index of the closing '>' (or '/' of '/>').
 *
 * Comments are text, not code, and they must be skipped before '>' is tested. A `//` line
 * written between attributes — the ordinary place to explain why a prop exists — contains
 * prose, and prose contains apostrophes: "the semantic pair's filled variant" opened a
 * string here that ran on to the next apostrophe in the file, desynchronised the brace
 * count, and made this resolver return -1. The caller then fell back to a 400-character
 * window that stopped before the `decorative` prop a few lines later, and reported a real
 * accessibility declaration as `undeclared-icon-intent` (components/notifications/
 * NotificationHeaderActions.tsx:42-52). A '>' inside a comment ('// arrow =>') truncates a
 * tag for the same reason. This resolver skipped no comments at all; its sibling in
 * check-visual-release-gates.mjs skipped them only inside {braces}, which is the same gap
 * one step narrower — the comment between two attributes is the one a reviewer writes.
 * Adapted from check-visual-release-gates.mjs.
 */
function findTagEnd(src, startPos) {
  let i = startPos;
  const len = src.length;
  while (i < len && /[a-zA-Z0-9_.]/.test(src[i])) i++;
  let braceDepth = 0;
  while (i < len) {
    const ch = src[i],
      next = src[i + 1];
    if (ch === '/' && next === '/') {
      while (i < len && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (ch === '/' && next === '>' && braceDepth === 0) return i;
    if (ch === '>' && braceDepth === 0) return i;
    if (ch === '"' || ch === "'") {
      i++;
      while (i < len && src[i] !== ch) {
        if (src[i] === '\\') i++;
        i++;
      }
      i++;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      i++;
      continue;
    }
    if (ch === '}') {
      braceDepth--;
      i++;
      continue;
    }
    i++;
  }
  return -1;
}

let ELEMENT_OPEN = null; // built by buildIconElementMatcher() once the scan has derived the elements
const VECTOR_IMPORT =
  /import\s*\{([^}]+)\}\s*from\s*['"](@expo\/vector-icons|react-native-vector-icons)['"]/g;
const SIZE_NUMERIC = /\bsize\s*=\s*\{?\s*(\d+(?:\.\d+)?)\s*\}?/;
const NAME_PROP = /\b(name|icon|glyph|concept)\s*=\s*['"]([^'"]+)['"]/g;
// color='…' / color="…" / color={'…'} — a literal only; `color={expr}` cannot
// be judged statically and is skipped. `\bcolor` does not match `colorRole`
// or `indicatorColor` (no boundary before 'R'/'C').
const COLOR_LITERAL = /\bcolor\s*=\s*(?:\{\s*)?['"`]([^'"`]+)['"`]/;
const ANY_COLOR_PROP = /\bcolor\s*=\s*[\{'"]/;
const COLOR_ROLE_ANY = /\bcolorRole\s*=/;
const COLOR_ROLE_LITERAL = /\bcolorRole\s*=\s*['"]([^'"]+)['"]/;
// Raw literal colors: hex, rgb()/hsl() functions, and the two bare names that
// are always a scrim or a debug hack — theme keys are camelCase and can never
// collide with these.
const RAW_COLOR_VALUE =
  /^(#[0-9a-f]{3,8}|white|black|rgba?\(.*|hsla?\(.*)$/i;
// The closed role set — mirrors IconColorRoleMap in theme/iconTokens.ts.
// Keeping the list here is deliberate: a literal `colorRole='…'` typo should
// fail loudly at the audit, not silently at runtime.
const ICON_COLOR_ROLES = new Set([
  'default', 'subtle', 'disabled', 'inverse', 'brand', 'danger', 'warning',
  'success', 'info', 'recommendation', 'verified', 'scrim', 'scrimMuted',
]);
// Primitives whose color prop honours the role/token contract.
const COLOR_ROLE_ELEMENTS = new Set(['AppIcon', 'AppIconButton', 'AppGlyph']);
// Primitives expected to declare accessibility intent themselves.
// React's shorthand boolean form (`decorative`, `accessible`) declares intent exactly
// like `decorative={true}` does — AppIcon.tsx:245 renders it that way — so the shorthand
// must count. Requiring an `=` made the primitive's own correct usage read as undeclared.
const A11Y_INTENT_PROP = /\b(?:decorative|accessible|accessibilityLabel)\b/;
const SPREAD_PROP = /\{\s*\.\.\./;
const A11Y_INTENT_ELEMENTS = new Set(['AppIcon', 'AppGlyph']);

function lineOf(src, index) {
  return src.slice(0, index).split('\n').length;
}

function checkFile(filePath) {
  const rel = relPath(filePath);
  const src = readFileSync(filePath, 'utf-8');
  const violations = [];
  const usages = []; // { element, family, line, size?, name? }
  const importedForeign = new Set();

  // Imported vector families (for foreign-family detection — catches
  // `import { Feather }` even when the JSX scan misses a render path).
  let m;
  VECTOR_IMPORT.lastIndex = 0;
  while ((m = VECTOR_IMPORT.exec(src)) !== null) {
    const imported = m[1]
      .split(',')
      .map((s) => s.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim())
      .filter(Boolean);
    for (const name of imported) {
      if (FOREIGN_VECTOR_FAMILIES.includes(name)) importedForeign.add(name);
      // Ionicons imported from react-native-vector-icons is also foreign —
      // the app sources it from @expo/vector-icons via AppIcon.
      if (name === 'Ionicons' && m[2] === 'react-native-vector-icons') {
        importedForeign.add('Ionicons(react-native-vector-icons)');
      }
    }
  }

  // Icon JSX elements
  ELEMENT_OPEN.lastIndex = 0;
  while ((m = ELEMENT_OPEN.exec(src)) !== null) {
    const element = m[1];
    const tagEnd = findTagEnd(src, m.index + 1);
    const tag =
      tagEnd === -1 ? src.slice(m.index, m.index + 400) : src.slice(m.index, tagEnd + 1);
    const sizeMatch = tag.match(SIZE_NUMERIC);
    const sizeValue = tag.match(SIZE_VALUE);
    const names = [];
    NAME_PROP.lastIndex = 0;
    let nm;
    while ((nm = NAME_PROP.exec(tag)) !== null) names.push(nm[2]);
    const colorLiteral = tag.match(COLOR_LITERAL);
    const colorRoleLiteral = tag.match(COLOR_ROLE_LITERAL);
    usages.push({
      element,
      family: ELEMENT_FAMILY.get(element),
      families: familiesRenderedBy(element, tag),
      line: lineOf(src, m.index),
      size: sizeMatch ? parseFloat(sizeMatch[1]) : undefined,
      sizeExpression: sizeValue
        ? String(sizeValue[1] ?? sizeValue[2] ?? sizeValue[3] ?? '')
            .replace(/\s+/g, ' ')
            .trim() || undefined
        : undefined,
      names,
      declaresStrokeWeight: STROKE_WEIGHT_PROP.test(tag),
      hasColor: ANY_COLOR_PROP.test(tag),
      rawColor:
        colorLiteral && RAW_COLOR_VALUE.test(colorLiteral[1].trim())
          ? colorLiteral[1].trim()
          : undefined,
      hasColorRole: COLOR_ROLE_ANY.test(tag),
      colorRole: colorRoleLiteral ? colorRoleLiteral[1] : undefined,
      declaresA11yIntent: A11Y_INTENT_PROP.test(tag) || SPREAD_PROP.test(tag),
    });
  }

  const isPrimitive = PRIMITIVE_FILES.has(rel);
  const renderedFamilies = new Set(usages.flatMap((u) => u.families));
  const rendersAppIcon = usages.some(
    (u) => u.element === 'AppIcon' || u.element === 'AppIconButton'
  );
  const rawUsages = usages.filter((u) => RAW_VECTOR_ELEMENTS.has(u.element));

  // Rule 1: foreign icon family imported or rendered
  const foreignRendered = [...renderedFamilies].filter(
    (f) => f !== 'ionicons' && f !== 'appglyph' && f !== 'creatorglyph'
  );
  const foreignAll = new Set([...importedForeign, ...foreignRendered]);
  // A file that OWNS a sanctioned layer is not a violation of the one-family
  // rule by implementing it. This rule's own message sanctions "AppGlyph /
  // CreatorGlyph SVG layers", and the family map records `AppGlyph` as the
  // sanctioned 'appglyph' family — but the file that implements that layer
  // (components/common/AppGlyph.tsx, a semantic-name registry over
  // MaterialCommunityIcons, consumed by 150+ SettingsRow call sites) was
  // flagged for importing the very family it exists to wrap. That is the
  // audit tool contradicting its own stated policy, not a grammar breach:
  // the exemption is the owner file and nothing else — a surface file
  // importing MaterialCommunityIcons is still flagged.
  if (SANCTIONED_FAMILY_OWNERS[rel]) {
    for (const family of SANCTIONED_FAMILY_OWNERS[rel]) foreignAll.delete(family);
  }
  if (foreignAll.size > 0) {
    violations.push({
      level: 'warn',
      rule: 'foreign-icon-family',
      line: usages.find((u) => foreignAll.has(u.family))?.line ?? 1,
      message: `Foreign icon family ${[...foreignAll].join(', ')} — one-family rule: Ionicons via AppIcon (+ AppGlyph/CreatorGlyph SVG layers) only`,
    });
  }

  // Rule 2: raw <Ionicons> bypassing the AppIcon convention
  if (!isPrimitive) {
    const rawIonicons = rawUsages.filter((u) => u.element === 'Ionicons');
    if (rawIonicons.length > 0) {
      violations.push({
        level: 'warn',
        rule: 'raw-ionicons-bypass',
        line: rawIonicons[0].line,
        message: `${rawIonicons.length} raw <Ionicons> usage(s) — route through <AppIcon>/<AppIconButton> (semantic name + IconSize token)`,
      });
    }
  }

  // Rule 3: multiple icon families in one file (primitives like
  // CreatorIconButton are designed to bridge layers — exempt)
  if (!isPrimitive && renderedFamilies.size > 1) {
    const hasForeign = foreignAll.size > 0;
    violations.push({
      level: hasForeign ? 'warn' : 'info',
      rule: 'mixed-icon-families',
      line: 1,
      message: `${renderedFamilies.size} icon families in one file (${[...renderedFamilies].join(' + ')})${
        hasForeign
          ? ' — foreign family mixed into the Ionicons surface'
          : ' — sanctioned Ionicons / custom-SVG split. If the two families render inside one control group, the custom glyph must draw at the weight that group carries (IONICONS_MATCH_STROKE, creator/controls/glyphs/glyphShared.ts:36); separate regions are correct as they stand.'
      }`,
    });
  }

  // Rule 4: AppIcon primitive and raw Ionicons side by side
  if (!isPrimitive && rendersAppIcon && rawUsages.some((u) => u.element === 'Ionicons')) {
    violations.push({
      level: 'warn',
      rule: 'mixed-icon-primitive',
      line: usages.find((u) => u.element === 'Ionicons')?.line ?? 1,
      message: `<AppIcon> and raw <Ionicons> in the same file — inconsistent primitive usage`,
    });
  }

  // Rules 5+6: numeric size literals
  for (const u of usages) {
    if (!SIZE_SCAN_ELEMENTS.has(u.element) || u.size === undefined) continue;
    const token = ICON_SIZE_TOKENS.get(u.size);
    if (token) {
      violations.push({
        level: 'warn',
        rule: 'hardcoded-icon-size',
        line: u.line,
        message: `<${u.element}> size={${u.size}} matches ${token} — use the token, not the literal`,
      });
    } else if (!inOpticalBand(u.size)) {
      violations.push({
        level: 'warn',
        rule: 'off-band-icon-size',
        line: u.line,
        message: `<${u.element}> size={${u.size}} is outside every optical band (12–18, 20–24, 28–32, 48) — no band owns this size`,
      });
    }
    // Numeric literal inside a declared band but not on a token value
    // (e.g. 15, 18, 21) — tolerated: the band grammar allows it, though a
    // token is preferred. Not flagged to keep signal-to-noise sane.
  }

  // Rules 9–11: color discipline — the role layer now exists, so raw literals
  // and dead `color` props are audit findings, not neutral choices.
  for (const u of usages) {
    if (!COLOR_ROLE_ELEMENTS.has(u.element)) continue;
    if (u.hasColorRole && u.hasColor) {
      violations.push({
        level: 'warn',
        rule: 'icon-color-role-shadow',
        line: u.line,
        message: `<${u.element}> sets both colorRole and color — colorRole wins; drop the dead color prop`,
      });
    }
    if (u.colorRole !== undefined && !ICON_COLOR_ROLES.has(u.colorRole)) {
      violations.push({
        level: 'warn',
        rule: 'invalid-icon-color-role',
        line: u.line,
        message: `<${u.element}> colorRole='${u.colorRole}' is not in the closed role set (IconColorRoleMap in theme/iconTokens.ts)`,
      });
    }
    if (u.rawColor && !u.hasColorRole) {
      violations.push({
        level: 'warn',
        rule: 'raw-icon-color',
        line: u.line,
        message: `<${u.element}> color='${u.rawColor}' bypasses the role layer — use colorRole='…' or a theme token key`,
      });
    }
    if (A11Y_INTENT_ELEMENTS.has(u.element) && !u.declaresA11yIntent) {
      violations.push({
        level: 'warn',
        rule: 'undeclared-icon-intent',
        line: u.line,
        message: `<${u.element}> declares no accessibility intent — add decorative inside labelled controls, or accessibilityLabel when the icon carries meaning`,
      });
    }
  }

  // Rule 7: banned metaphor glyphs — hard bans fire on any quoted literal
  for (const [glyph, info] of BANNED_GLYPH_LITERALS) {
    const re = new RegExp(`['"\`]${glyph}['"\`]`, 'g');
    let gm;
    while ((gm = re.exec(src)) !== null) {
      violations.push({
        level: 'warn',
        rule: 'banned-icon-glyph',
        line: lineOf(src, gm.index),
        message: `Banned glyph '${glyph}' (${info.reason}, AGENTS.md §38.2) — use ${info.replacement}`,
      });
    }
  }
  // Bare banned names — only as raw glyph props on non-semantic elements
  // (AppIcon name="sparkles" resolves to bulb-outline via SemanticIconMap and
  // is legitimate). shield-* review applies to every element — the glyph is
  // banned outside protection-program contexts whichever primitive renders it.
  for (const u of usages) {
    for (const n of u.names) {
      if (RAW_VECTOR_ELEMENTS.has(u.element) && BANNED_BARE_GLYPHS.has(n)) {
        const info = BANNED_BARE_GLYPHS.get(n);
        violations.push({
          level: 'warn',
          rule: 'banned-icon-glyph',
          line: u.line,
          message: `Banned glyph '${n}' on raw <${u.element}> (${info.reason}, AGENTS.md §38.2) — use ${info.replacement}`,
        });
      }
      if (REVIEW_GLYPHS.has(n)) {
        violations.push({
          level: 'info',
          rule: 'shield-context-review',
          line: u.line,
          message: `'${n}' on <${u.element}> — ${REVIEW_GLYPHS.get(n)}`,
        });
      }
    }
  }

  // Rule 13: a control primitive that renders both families must declare the optical weight of
  // its custom glyph. Its `glyph` and `icon` channels are siblings in one control group, so the
  // group's weight is decided once, in the primitive — not left to whatever each caller happened
  // to remember. The header records how the disagreement was found and why this is warn level.
  //
  // Why the scope is still this directory. Measured 2026-11-13, the same rule read off behaviour
  // instead of a path: 36 files draw an authored family and the font in one file, and 28 authored
  // call sites carry no declared weight. 22 of those 28 are calls to a dual-channel primitive
  // (`SettingsRow glyph="…"`, `CreatorToolButton glyph="…"`) where the primitive declares the weight
  // — correct behaviour, and the entire point of this rule. Five are `<CreatorGlyph>` in three files
  // outside this directory (creator/surfaces/cutoutPreview/CutoutOnboarding.tsx:52,
  // creator/tools/drawing/DrawingPaletteBar.tsx:234 +255 +283, creator/tools/effects/AIEffectGrid.tsx:327)
  // and in every one of those five the authored glyph is the only glyph in its group: a palette bar
  // whose own comment says its row holds swatches and three custom nouns and no Ionicon-backed
  // control, a 28pt onboarding mark, a 32pt empty-state mark. There the house weight is the correct
  // weight and stays (AGENTS.md §4). The discriminator is the group, not the file, and a scan cannot
  // see groups. Widening this rule to files would print three false warnings and teach the next
  // reader to distrust the gate, so the scope stays where one group provably carries both families
  // and the difference is recorded instead of hidden.
  // `.flagship/scripts/creator-glyph-weight-declaration.cjs` prints the measurement.
  if (rel.startsWith('src/creator/controls/') && renderedFamilies.size > 1) {
    const undeclared = usages.filter(
      (u) => u.element === 'CreatorGlyph' && !u.declaresStrokeWeight,
    );
    if (undeclared.length > 0) {
      violations.push({
        level: 'warn',
        rule: 'control-primitive-glyph-weight',
        line: undeclared[0].line,
        message: `${undeclared.length} <CreatorGlyph> in a control primitive that also renders Ionicons-backed controls declares no strokeWidth — a control group carries one optical weight: pass IONICONS_MATCH_STROKE (glyphShared.ts:36), or the house weight with a reason (AGENTS.md §4 stroke grammar, §29)`,
      });
    }
  }

  // Rule 14: one icon slot drawn by two mutually-exclusive branches draws at one size.
  // `glyph ? <AppGlyph …/> : icon ? <AppIcon …/>` is one target with two families behind it. Which
  // family that row draws is a per-row decision; how large the slot is, is not. Writing the size
  // twice is how a shared row primitive handed its own region two optical bands: measured 2026-11-13,
  // components/settings/SettingsRow.tsx drew its authored branch at IconSize.md (20pt) and its font
  // branch at IconSize.lg (24pt) inside one 28×28 target, and 150 call sites inherited that split —
  // four files put the two families in directly adjacent rows, one of them `glyph="theme-palette"`
  // above `icon="color-palette-outline"`. The shape is detected from the source here rather than from
  // a list of component names: four files contain it today (SettingsRow, CreatorIconButton,
  // CreatorPrimaryButton, CreatorToolButton) and all four pass one value to both branches, so this
  // opens at 0 findings and a two-branch slot that splits the band fails `--strict` the day it is
  // added. AGENTS.md §4: one region, one icon family, one optical size band, and the shared primitive
  // is corrected first.
  violations.push(...twoBranchIconSlotFindings(src, usages));

  return { rel, usages, violations };
}

/** Rule 14, kept as a function so `--self-check` can run it against a fixture without a device. */
function twoBranchIconSlotFindings(src, usages) {
  const findings = [];
  TWO_BRANCH_ICON_SLOT.lastIndex = 0;
  let slotMatch;
  while ((slotMatch = TWO_BRANCH_ICON_SLOT.exec(src)) !== null) {
    const fromLine = lineOf(src, slotMatch.index);
    const toLine = lineOf(src, slotMatch.index + slotMatch[0].length);
    const inSlot = usages.filter((u) => u.line >= fromLine && u.line <= toLine);
    const authored = inSlot.filter((u) => u.families.some((f) => f === 'appglyph' || f === 'creatorglyph'));
    const font = inSlot.filter((u) => u.families.includes('ionicons'));
    if (!authored.length || !font.length) continue;
    const bands = new Set([...authored, ...font].map((u) => u.sizeExpression ?? '<no size prop>'));
    if (bands.size > 1) {
      findings.push({
        level: 'warn',
        rule: 'two-branch-icon-slot-size',
        line: authored[0].line,
        message: `one icon slot (lines ${authored[0].line} and ${font[0].line}) draws its two families at ${[...bands].join(' and ')} — a two-branch slot has one size: resolve it once and name it`,
      });
    }
  }
  return findings;
}

// ─── Rule 15: the creator glyph family's own weight claims ─────────────────────
// check-house-glyph-parity.mjs already holds the two house noun trees to this one rule: a comment may
// not name a number that is not the constant its wording names. The creator family carries its own
// numbers — STROKE_WIDTH and IONICONS_MATCH_STROKE in glyphs/glyphShared.ts — and had no equivalent
// check. That is how "the house weight (1.9)" reached CreatorIconButton.tsx:68, CreatorToolButton.tsx:224
// and this file's own rule-13 text: no constant in either tree has ever drawn 1.9, so the number lived
// only in prose, which the next author then copied into a glyph.
// The family is read from its own files, .ts included: the walk in main() reads icon elements, and the
// constants this rule compares against render nothing.

const GLYPH_FAMILY_DIR = join(SRC, 'creator', 'controls');
const GLYPH_FAMILY_DIR_REL = ['src', 'creator', 'controls'].join('/');
const GLYPH_GRAMMAR_REL = ['src', 'creator', 'controls', 'glyphs', 'glyphShared.ts'].join('/');

/** The stroke weights the family declares, read from its STROKE-named constants, never written here.
 *  The name is matched as an identifier and then tested for STROKE, because the pattern that reads
 *  `IONICONS_MATCH_STROKE` cannot read `STROKE_WIDTH`: the literal would have to start the name. */
function declaredStrokeWeights(src) {
  const weights = new Map(); // declared value -> constant name
  for (const m of src.matchAll(/export const ([A-Z][A-Z0-9_]*) = (\d+(?:\.\d+)?);/g)) {
    if (!m[1].includes('STROKE')) continue;
    weights.set(m[2], m[1]);
  }
  return weights;
}

function glyphFamilyFiles(dir = GLYPH_FAMILY_DIR, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDE_DIRS.has(entry.name)) continue;
      glyphFamilyFiles(full, out);
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

/** Comment spans only: block comments — including the JSX block-comment form a control group's reason
 *  lives in — and line comments. */
function commentSpans(src) {
  const out = [];
  for (const m of src.matchAll(/\/\*[\s\S]*?\*\//g)) out.push({ line: lineOf(src, m.index), text: m[0] });
  for (const m of src.matchAll(/\/\/[^\n]*/g)) out.push({ line: lineOf(src, m.index), text: m[0] });
  return out;
}

// A constant name that contains STROKE, including one that begins with it.
const STROKE_CONSTANT = '(?:[A-Z0-9_]+_)*STROKE[A-Z0-9_]*';
const WEIGHT_CLAIM_SHAPES = [
  // "the house weight (1.9)", "optical weight of 1.9", "matching weight = 1.9"
  { re: new RegExp(`\\b(?:house|optical|matching|department|custom|authored)\\s+weight[^\\S\\n]{0,3}(?:\\(\\s*|\\b(?:of|is|:)\\s*)(\\d+(?:\\.\\d+)?)`, 'gi'), value: 1 },
  // "2.0 stroke width", "2.0 stroke built outlines"
  { re: /(\d+(?:\.\d+)?)\s+stroke(?:\s+(?:width|weight|built|outlines?|paths?))?/gi, value: 1 },
  // "IONICONS_MATCH_STROKE (1.5)", "`STROKE_WIDTH` = 1.9" — the constant is named, so its value must match it
  { re: new RegExp(`\\b(${STROKE_CONSTANT})[^\\S\\n]{0,2}(?:\\(\\s*|=\\s*|\\bis\\s+|\\bof\\s+)(\\d+(?:\\.\\d+)?)`, 'g'), value: 2, constant: 1 },
];
// Wording about how something used to read is not a claim about the current weight.
const WEIGHT_CLAIM_PAST = /\bwas\b|\bwere\b|\bused to\b|\bpreviously\b|\buntil\b|\bearlier\b|\bbefore\b/i;

/** Rule 15 over one file. Kept as a function so `--self-check` can run both states of the defect. */
function glyphWeightClaimFindings(src, weights) {
  const findings = [];
  const byName = new Map(); // constant name -> declared value
  for (const [value, name] of weights) byName.set(name, value);
  const declared = [...weights.entries()].map(([value, name]) => `${name} = ${value}`).join(', ');

  for (const span of commentSpans(src)) {
    // Wrapped claims are the same claim: newlines and comment continuations become spaces, and the
    // substitution is length-preserving so a match's offset still maps back to a real line.
    const flat = span.text.replace(/[^\S\n]*\n[^\S\n]*/g, (m) => ' '.repeat(m.length));
    for (const shape of WEIGHT_CLAIM_SHAPES) {
      shape.re.lastIndex = 0;
      let m;
      while ((m = shape.re.exec(flat)) !== null) {
        const value = m[shape.value];
        const constant = shape.constant ? m[shape.constant] : null;
        // A number after a § citation is a document reference, not a weight.
        if (/[§#]$/.test(flat.slice(Math.max(0, m.index - 2), m.index))) continue;
        if (WEIGHT_CLAIM_PAST.test(flat.slice(Math.max(0, m.index - 160), m.index + 160))) continue;
        if (constant ? byName.get(constant) === value : weights.has(value)) continue;
        findings.push({
          level: 'warn',
          rule: 'creator-glyph-weight-claim',
          line: span.line + (span.text.slice(0, m.index).match(/\n/g) || []).length,
          message:
            `a comment states ${constant ? `\`${constant}\` = ${value}` : `a stroke weight of ${value}`}, ` +
            `and ${GLYPH_GRAMMAR_REL} declares ${declared}. The value an author writes here is the value the ` +
            `next author draws; name the constant the family carries, or do not name a weight.`,
        });
      }
    }
  }
  return findings;
}

/** Rule 15 across the family. A grammar file that declares no weight cannot anchor any claim, and that
 *  is reported rather than left as a rule that quietly checks nothing. */
function glyphWeightClaimResults() {
  const grammarRel = GLYPH_GRAMMAR_REL;
  let grammarSrc;
  try {
    grammarSrc = readFileSync(join(ROOT, grammarRel), 'utf-8');
  } catch {
    return { weights: new Map(), files: 0, results: [{ file: grammarRel, violations: [{ level: 'warn', rule: 'creator-glyph-weight-claim', line: 1, message: 'the rule reads this file for the weights the creator glyph family declares, and it is not there' }] }] };
  }
  const weights = declaredStrokeWeights(grammarSrc);
  if (weights.size === 0) {
    return { weights, files: 0, results: [{ file: grammarRel, violations: [{ level: 'warn', rule: 'creator-glyph-weight-claim', line: 1, message: `this file declares no STROKE-named weight constant, so no comment in ${GLYPH_FAMILY_DIR_REL} can be checked against it` }] }] };
  }
  const files = glyphFamilyFiles();
  const results = [];
  for (const file of files) {
    const violations = glyphWeightClaimFindings(readFileSync(file, 'utf-8'), weights);
    if (violations.length) results.push({ file: relPath(file), violations });
  }
  return { weights, files: files.length, results };
}

// ─── Self-check ───────────────────────────────────────────────────────────────
// A rule that reports nothing today is indistinguishable from a rule that cannot report anything.
// These two fixtures are the two states of the real defect: the shape components/settings/SettingsRow.tsx
// carried until 2026-11-13 (authored branch at IconSize.md, font branch at IconSize.lg, one 28×28
// target) and the shape it carries now (one named constant, both branches). The gate is only trusted
// at 0 findings if it demonstrably fires on the first and stays quiet on the second.
const SELF_CHECK_FIXTURES = [
  {
    name: 'split-band slot (must be reported)',
    expect: 1,
    // The shape components/settings/SettingsRow.tsx carried until 2026-11-13, written the way that
    // file writes it: one leading-icon target, an authored branch, an icon branch, a no-icon branch.
    source: `
export function RowProbe({ glyph, icon, title }) {
  return (
    <View>
      {glyph ? (
        <AppGlyph
          name={glyph}
          size={IconSize.md}
          decorative
        />
      ) : icon ? (
        <AppIcon
          name={icon}
          size={IconSize.lg}
          decorative
        />
      ) : (
        <Text>{title}</Text>
      )}
    </View>
  );
}
`,
  },
  {
    name: 'resolved slot (must not be reported)',
    expect: 0,
    // The shape it carries now: the size resolved once, named, and passed to both branches.
    source: `
const ICON_SLOT_SIZE = IconSize.lg;

export function RowProbe({ glyph, icon, title }) {
  return (
    <View>
      {glyph ? (
        <AppGlyph
          name={glyph}
          size={ICON_SLOT_SIZE}
          decorative
        />
      ) : icon ? (
        <AppIcon
          name={icon}
          size={ICON_SLOT_SIZE}
          decorative
        />
      ) : (
        <Text>{title}</Text>
      )}
    </View>
  );
}
`,
  },
  {
    name: 'slot that states no size (limit of this rule, must not be reported)',
    expect: 0,
    // Both branches inherit their own family's default. Whether those defaults agree is a rendering
    // question; this rule compares what the author wrote, so it stays quiet and says so.
    source: `
export function RowProbe({ glyph, icon, title }) {
  return (
    <View>
      {glyph ? (
        <AppGlyph
          name={glyph}
          decorative
        />
      ) : icon ? (
        <AppIcon
          name={icon}
          decorative
        />
      ) : (
        <Text>{title}</Text>
      )}
    </View>
  );
}
`,
  },
];

// Rule 15's two states, taken from the two files that carried the defect until 2026-11-18: the claim as it
// was written (a weight no constant in either tree draws) and the claim as it now reads (the constant's own
// value). The third fixture is the rule's limit: a § citation is not a weight claim and must not be read
// as one, because AGENTS.md §4 sits in the same sentence as the number 4.
const WEIGHT_CLAIM_FIXTURES = [
  {
    name: 'weight claim the family does not declare (must be reported)',
    expect: 1,
    source: `
/**
 * Stroke weight for the custom glyph path. Defaults to
 * \`IONICONS_MATCH_STROKE\` (1.5), not the house weight (1.9): a control group carries one weight.
 */
export function Probe() { return null; }
`,
  },
  {
    name: 'the same claim naming the declared weight (must not be reported)',
    expect: 0,
    source: `
/**
 * Stroke weight for the custom glyph path. Defaults to
 * \`IONICONS_MATCH_STROKE\` (1.5), not the house weight (2.0): a control group carries one weight.
 */
export function Probe() { return null; }
`,
  },
  {
    name: 'a § citation beside the word stroke (limit of this rule, must not be reported)',
    expect: 0,
    source: `
// Grammar per AGENTS.md §4 stroke grammar and §29 optical compensation: a group that carries Ionicons
// lowers the authored drawing to the matching weight; a group that does not keeps the house weight.
export function Probe() { return null; }
`,
  },
];

function selfCheck() {
  const dir = join(ROOT, 'scripts', '__icon-fixtures__');
  mkdirSync(dir, { recursive: true });
  let failed = 0;
  for (const fixture of SELF_CHECK_FIXTURES) {
    const file = join(dir, `${fixture.name.replace(/[^a-z]+/gi, '-').toLowerCase()}.tsx`);
    writeFileSync(file, fixture.source, 'utf-8');
    const { usages, violations } = checkFile(file);
    const got = violations.filter((v) => v.rule === 'two-branch-icon-slot-size').length;
    const ok = got === fixture.expect;
    if (!ok) failed += 1;
    console.log(
      `${ok ? '✓' : '✗'} ${fixture.name}: expected ${fixture.expect} finding(s), got ${got} (scanned ${usages.length} icon element(s))`,
    );
    for (const v of violations.filter((x) => x.rule === 'two-branch-icon-slot-size')) {
      console.log(`      [${v.level}] ${v.rule} @${v.line}: ${v.message}`);
    }
  }
  // Rule 15 checks prose against constants, so its fixtures need no file on disk — but the constants are
  // the real ones, read from glyphs/glyphShared.ts, not values written into the fixtures.
  let grammarSrc = '';
  try {
    grammarSrc = readFileSync(join(ROOT, GLYPH_GRAMMAR_REL), 'utf-8');
  } catch {
    /* left empty: a rule with no grammar file cannot anchor a claim, and the fixtures below will show it */
  }
  const weights = declaredStrokeWeights(grammarSrc);
  for (const fixture of WEIGHT_CLAIM_FIXTURES) {
    const got = glyphWeightClaimFindings(fixture.source, weights).length;
    const ok = got === fixture.expect;
    if (!ok) failed += 1;
    console.log(`${ok ? '✓' : '✗'} ${fixture.name}: expected ${fixture.expect} finding(s), got ${got}`);
  }
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* the fixture directory is scratch; leaving it is not a failure */
  }
  if (failed > 0) {
    console.error(`✗ icon-grammar self-check: ${failed} fixture(s) did not behave as expected`);
    process.exit(1);
  }
  console.log(
    '✓ icon-grammar self-check: the two-branch rule reports the split band and stays quiet on the resolved one; '
      + 'the weight-claim rule reports a number the family does not declare and stays quiet on the declared one and on a § citation.',
  );
  process.exit(0);
}

function main() {
  const strict = process.argv.includes('--strict');
  const json = process.argv.includes('--json');

  // `--self-check` proves the rule can report what it claims to report, without a device or a run.
  if (process.argv.includes('--self-check')) {
    buildIconElementMatcher();
    selfCheck();
    return;
  }

  const files = walk(SRC);

  // Classify before scanning. Which components offer both icon channels is derived from their own
  // source, so the scan that follows can read a `glyph=` call as the family that primitive renders
  // instead of ignoring the call because no one wrote the component's name into a list.
  // `--no-derived-channels` turns that classification off, for one reason only: to let a maintainer
  // measure what the classification contributes, instead of being told.
  const derivedOff = process.argv.includes('--no-derived-channels');
  dualChannelControls = derivedOff ? new Map() : detectDualChannelControls(files);
  buildIconElementMatcher();
  if (derivedOff) {
    console.log('diagnostic: dual-channel detection disabled — findings below are what this gate sees without reading component props.');
  }

  const channelUsage = new Map(); // component -> { authored, font, unknown, authoredBy }
  for (const name of dualChannelControls.keys()) {
    channelUsage.set(name, { authored: 0, font: 0, unknown: 0, authoredBy: new Map() });
  }

  const results = [];
  const sizeHistogram = new Map(); // size -> count
  let totalUsages = 0;

  for (const file of files) {
    const { rel, usages, violations } = checkFile(file);
    totalUsages += usages.length;
    for (const u of usages) {
      if (u.size !== undefined) {
        sizeHistogram.set(u.size, (sizeHistogram.get(u.size) ?? 0) + 1);
      }
      const counts = channelUsage.get(u.element);
      if (counts) {
        if (u.families.includes('ionicons')) {
          counts.font += 1;
        }
        if (u.families.some((f) => f === 'appglyph' || f === 'creatorglyph')) {
          counts.authored += 1;
          counts.authoredBy.set(rel, (counts.authoredBy.get(rel) ?? 0) + 1);
        }
        if (u.families.length === 0) counts.unknown += 1;
      }
    }
    if (violations.length > 0) results.push({ file: rel, violations });
  }

  // Rule 15 reads the glyph family's own files, .ts included: the walk above reads icon elements, and the
  // constants that rule compares against render nothing.
  const glyphClaims = glyphWeightClaimResults();
  for (const r of glyphClaims.results) results.push(r);

  const all = results.flatMap((r) => r.violations.map((v) => ({ ...v, file: r.file })));
  const warnCount = all.filter((v) => v.level === 'warn').length;
  const infoCount = all.filter((v) => v.level === 'info').length;

  // `--json` — machine-readable findings, so a work list is built from this gate itself
  // rather than from a second scanner that has to be kept in step with it.
  if (json) {
    console.log(
      JSON.stringify(
        {
          scanned: files.length,
          usages: totalUsages,
          warn: warnCount,
          info: infoCount,
          dual_channel_primitives: [...channelUsage.entries()].map(([name, counts]) => ({
            component: name,
            file: dualChannelControls.get(name).rel,
            authored_family: dualChannelControls.get(name).authoredFamily,
            data_channels: dualChannelControls.get(name).dataChannels,
            authored_channel_calls: counts.authored,
            font_channel_calls: counts.font,
            no_channel_calls: counts.unknown,
            authored_channel_called_in: Object.fromEntries(counts.authoredBy),
          })),
          findings: all,
        },
        null,
        2,
      ),
    );
    process.exit(0);
  }

  console.log(
    `icon-grammar: scanned ${files.length} .tsx files, ${totalUsages} icon element usages\n`
  );

  // Size histogram — the optical-band picture the charter expects to cluster
  if (sizeHistogram.size > 0) {
    console.log('Numeric size histogram (size → usages):');
    const entries = [...sizeHistogram.entries()].sort((a, b) => b[1] - a[1]);
    const parts = entries.map(([size, count]) => {
      const token = ICON_SIZE_TOKENS.get(size);
      const band = inOpticalBand(size);
      const mark = token ? '=' : band ? '~' : '✗';
      return `  ${mark} ${size}pt × ${count}${token ? `  (${token})` : band ? '  (in-band, no token)' : '  (OFF-BAND)'}`;
    });
    console.log(parts.join('\n'));
    console.log('');
  }

  // Which components offer both icon channels, and what their call sites ask each channel for.
  // Printed because the classification is now derived from the source rather than from a written list
  // of component names: "does this region hold one family?" is a question the counts answer, and a
  // list answers it only for the names someone already thought of. Until 2026-11-13 the list named
  // four control primitives; the source contains six components of that shape.
  const dualEntries = [...channelUsage.entries()];
  console.log(`Dual-channel primitives, derived from source: ${dualEntries.length}`);
  for (const [name, counts] of dualEntries) {
    const info = dualChannelControls.get(name);
    console.log(
      `  ${name} (${info.rel}) — authored channel (${info.authoredFamily}): ${counts.authored} call(s), font channel: ${counts.font} call(s), ` +
        `no channel selected: ${counts.unknown} call(s)` +
        (info.dataChannels.length ? `, data channel via props: ${info.dataChannels.join(', ')}` : ''),
    );
    for (const [file, n] of [...counts.authoredBy.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`      authored channel called in ${file}: ${n}`);
    }
  }
  console.log('');

  // Rule 15's denominator, printed for the same reason the dual-channel counts are printed: a rule that
  // reads a family and reports nothing is only trustworthy if it says what it read and against what.
  console.log(
    `Creator glyph family weights, read from ${GLYPH_GRAMMAR_REL}: ` +
      (glyphClaims.weights.size
        ? [...glyphClaims.weights.entries()].map(([value, name]) => `${name} = ${value}`).join(', ')
        : 'none declared') +
      ` — checked ${glyphClaims.files} file(s) under ${GLYPH_FAMILY_DIR_REL}, claims that do not match: ` +
      `${glyphClaims.results.reduce((n, r) => n + r.violations.length, 0)}\n`,
  );

  if (all.length === 0) {
    console.log('✓ icon-grammar: no violations — one family, one optical band.');
    process.exit(0);
  }

  // Per-rule summary
  const byRule = new Map();
  for (const v of all) byRule.set(v.rule, (byRule.get(v.rule) ?? 0) + 1);
  console.log(`⚠ icon-grammar: ${warnCount} warning(s), ${infoCount} info note(s) across ${results.length} files\n`);
  console.log('By rule:');
  for (const [rule, count] of [...byRule.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${rule}: ${count}`);
  }
  console.log('');

  // Top offending files
  const TOP = 25;
  const sorted = results.sort((a, b) => b.violations.length - a.violations.length);
  console.log(`Top offending files (of ${results.length}):\n`);
  for (const r of sorted.slice(0, TOP)) {
    console.log(`  ${r.file} — ${r.violations.length} violation(s)`);
    for (const v of r.violations.slice(0, 8)) {
      console.log(`    [${v.level}] ${v.rule} @${v.line}: ${v.message}`);
    }
    if (r.violations.length > 8) {
      console.log(`    … and ${r.violations.length - 8} more`);
    }
    console.log('');
  }
  if (sorted.length > TOP) {
    console.log(`  … and ${sorted.length - TOP} more files with violations\n`);
  }

  if (strict && warnCount > 0) {
    console.error(`✗ icon-grammar: ${warnCount} warning-level violation(s) (--strict)`);
    process.exit(1);
  }

  // Report-only default — a migration backlog exists; this is a review
  // trigger like check-surface-density.mjs, not a hard gate yet.
  process.exit(0);
}

main();
