'use strict';
/**
 * Creator composition schema drift gate (GAP-EDIT-04a).
 *
 * Three surfaces validate the same CreatorDocument contract:
 *
 *   - native authoring: frontend/src/creator/core/projectStore/composition/*
 *   - web authoring:    web/src/lib/creator/document.ts
 *   - API boundary:     backend/api/src/routes/creatorDocuments.ts
 *     (lenient passthrough subset — same vocabularies, wider bounds)
 *
 * packages/domain/creatorCompositionVocabulary.ts is now the single source
 * for every composition-local enum member list and the layer-geometry write
 * bounds; both authoring schemas consume it via `z.enum(CREATOR_*)` /
 * `CREATOR_LAYER_GEOMETRY_LIMITS.*`. The discriminated-union member literals
 * (`type: z.literal('media')`, recipe/effect node discriminants) cannot be
 * `z.enum`'d, so they stay inline — this gate is what keeps them honest.
 *
 * What is asserted, per surface pair:
 *
 *   1. Zero inline `z.enum([...])` literal lists remain in the native and web
 *      schemas — every enum member list must come from a shared const.
 *   2. `z.enum(IDENT)` references resolve to a known shared vocabulary
 *      (domain vocab, thryft-media-export module, or a documented alias) —
 *      an identifier that exists on only one surface fails here.
 *   3. The multiset of every `.min()/.max()/.length()/.int()/.nonnegative()/
 *      .positive()` bound, every `.default(...)` argument, every
 *      `.catch(...)` argument, and every `z.literal('...')` member is
 *      IDENTICAL between the native composition schemas and the web port.
 *      This is the same "verbatim port" invariant the web↔native parity
 *      test enforces behaviourally on fixtures; this enforces it
 *      structurally on the schema source itself.
 *   4. Each layer / recipe-node / effect-node member set equals the canonical
 *      member list in the vocabulary module — on native, web, AND backend. The
 *      API boundary declares the layer contract as a split, `CreatorLayerSchema
 *      = z.union([KnownLayerSchema, OpaqueLayerSchema])`, on purpose: known kinds validate
 *      strictly, an unknown kind is stored as opaque JSONB rather than rejected. The gate reads the
 *      split, asserts the known half equals the vocabulary, asserts the opaque half cannot accept a
 *      known kind, and asserts that guard is derived from the union it guards rather than hand-listed.
 *      A contract the gate cannot see is a contract nobody is checking.
 *   5. Every inline `z.enum([...])` member set in the backend schema is a
 *      subset of the union of all vocabulary member sets — backend may be
 *      narrower but never invent a member.
 *   6. Every `z.literal('...')` arg in the backend schema is a vocabulary
 *      member or a documented non-vocabulary literal ('srgb', 'all').
 *   7. CREATOR_LAYER_GEOMETRY_LIMITS parses to the seven documented fields
 *      and equals the backend's literal BaseLayerSchema bounds — the one
 *      place a fourth, independent copy of the geometry contract lives.
 *   8. Presentation catalogs stay bound to the contract: text-style catalog
 *      ids, drawing-tool catalog ids, sticker shape/layerType literals, and
 *      the shared TEXT_STYLES keys all equal/subset the vocabulary.
 *   9. zod-version API aliases are counted, not silently assumed:
 *      web `z.iso.datetime()`/`z.url()` (zod v4) vs native/backend
 *      `z.string().datetime()`/`z.string().url()` (zod v3-compatible) must
 *      occur the same number of times.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

// Strip comments so doc mentions of `z.enum(...)`/`z.literal(...)` in prose
// cannot be mistaken for schema code. `//` preceded by ':' (URLs) or a quote
// is left alone.
const stripComments = (src) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:"'`])\/\/[^\n]*/g, '$1');

// ── Vocabulary module parsing ──────────────────────────────────────

const VOCAB_PATH = 'packages/domain/creatorCompositionVocabulary.ts';
const vocabSrc = read(VOCAB_PATH);
const vocabCode = stripComments(vocabSrc);

function parseVocabArrays(src) {
  const out = {};
  const re = /export const (\w+)\s*=\s*\[([\s\S]*?)\]\s*as const/g;
  let m;
  while ((m = re.exec(src))) {
    out[m[1]] = [...m[2].matchAll(/'([^']*)'|"([^"]*)"/g)].map((x) => x[1] ?? x[2]);
  }
  return out;
}

const VOCAB = parseVocabArrays(vocabCode);

function parseGeometryLimits(src) {
  const block = src.match(/CREATOR_LAYER_GEOMETRY_LIMITS\s*=\s*\{([\s\S]*?)\}\s*as const/);
  assert.ok(block, 'CREATOR_LAYER_GEOMETRY_LIMITS object not found in vocabulary module');
  const out = {};
  const re = /(\w+):\s*\{\s*min:\s*(-?[\d.]+)\s*,\s*max:\s*(-?[\d.]+)\s*\}/g;
  let m;
  while ((m = re.exec(block[1]))) out[m[1]] = { min: Number(m[2]), max: Number(m[3]) };
  return out;
}

const GEOMETRY_LIMITS = parseGeometryLimits(vocabCode);
const GEOMETRY_FIELDS = VOCAB.CREATOR_LAYER_GEOMETRY_FIELDS ?? [];

function parseCanvasAspectLimits(src) {
  const block = src.match(/CREATOR_CANVAS_ASPECT_LIMITS\s*=\s*\{([\s\S]*?)\}\s*as const/);
  assert.ok(block, 'CREATOR_CANVAS_ASPECT_LIMITS object not found in vocabulary module');
  const out = {};
  const re = /(min|max):\s*(-?[\d.]+)/g;
  let m;
  while ((m = re.exec(block[1]))) out[m[1]] = Number(m[2]);
  assert.deepEqual(
    Object.keys(out).sort(),
    ['max', 'min'],
    'CREATOR_CANVAS_ASPECT_LIMITS must declare exactly min and max',
  );
  return out;
}

const CANVAS_ASPECT_LIMITS = parseCanvasAspectLimits(vocabCode);

// ── Schema source extraction ───────────────────────────────────────

const NATIVE_FILES = [
  'frontend/src/creator/core/projectStore/composition/layers.ts',
  'frontend/src/creator/core/projectStore/composition/pages.ts',
  'frontend/src/creator/core/projectStore/composition/metadata.ts',
  'frontend/src/creator/core/projectStore/composition/document.ts',
];
const WEB_SCHEMA = 'web/src/lib/creator/document.ts';
const BACKEND_SCHEMA = 'backend/api/src/routes/creatorDocuments.ts';

const nativeSrc = NATIVE_FILES.map((f) => stripComments(read(f))).join('\n');
const webSrc = stripComments(read(WEB_SCHEMA));
const backendSrc = stripComments(read(BACKEND_SCHEMA));

// ── zod construct extractors ───────────────────────────────────────

function zodLiterals(src) {
  const out = [];
  const re = /z\.literal\(\s*'((?:[^'\\]|\\.)*)'\s*\)|z\.literal\(\s*"((?:[^"\\]|\\.)*)"\s*\)/g;
  let m;
  while ((m = re.exec(src))) out.push(m[1] ?? m[2]);
  return out;
}

// Native re-exports the domain keyframe consts under the historic names —
// normalise so `z.enum(KEYFRAME_PROPERTIES)` and `z.enum(CREATOR_KEYFRAME_PROPERTIES)`
// compare equal (they are the same array object).
const ENUM_IDENT_ALIASES = {
  KEYFRAME_PROPERTIES: 'CREATOR_KEYFRAME_PROPERTIES',
  KEYFRAME_EASINGS: 'CREATOR_KEYFRAME_EASINGS',
};

function zodEnumIdents(src) {
  const out = [];
  const re = /z\.enum\(\s*([A-Za-z_$][\w$]*)\s*\)/g;
  let m;
  while ((m = re.exec(src))) out.push(ENUM_IDENT_ALIASES[m[1]] ?? m[1]);
  return out;
}

function zodInlineEnumLists(src) {
  const out = [];
  const re = /z\.enum\(\s*\[([\s\S]*?)\]\s*\)/g;
  let m;
  while ((m = re.exec(src))) {
    out.push([...m[1].matchAll(/'([^']*)'|"([^"]*)"/g)].map((x) => x[1] ?? x[2]));
  }
  return out;
}

// Shared-module consts whose VALUES are inlined as bounds — normalise the
// identifier to its literal so `.min(SPEED_MIN)` and `.min(0.25)` compare
// equal (semantic equality, not syntactic).
const BOUND_VALUE_ALIASES = {
  SPEED_MIN: '0.25',
  SPEED_MAX: '4',
  FREEZE_SPEED: '0.01',
  GRID_LAYOUT_MIN_SIZE: '2',
  GRID_LAYOUT_MAX_SIZE: '8',
  GRID_LAYOUT_MAX_INTRO_MS: '5000',
  MAX_TEXT_COLOR_RANGES: '2048',
  MAX_LUT_DATA_CHARS: '262144',
};

function normBoundArg(arg) {
  const raw = arg.trim();
  if (BOUND_VALUE_ALIASES[raw] !== undefined) return BOUND_VALUE_ALIASES[raw];
  const t = raw.replace(/_/g, '');
  if (/^-?[\d.]+$/.test(t)) return String(Number(t));
  return t;
}

function boundMultiset(src) {
  const out = [];
  const re = /\.(min|max|length)\(\s*([^()]*?)\s*\)|\.(int|nonnegative|positive)\(\)/g;
  let m;
  while ((m = re.exec(src))) {
    out.push(m[1] ? `${m[1]}(${normBoundArg(m[2])})` : m[3]);
  }
  return out;
}

function normDefaultArg(arg) {
  const t = arg.replace(/\s+/g, '');
  // POSTER_DEFAULT_BACKGROUND resolves to '#1a1a1a' on both surfaces.
  if (t === 'POSTER_DEFAULT_BACKGROUND') return "'#1a1a1a'";
  return t;
}

function defaultMultiset(src) {
  const out = [];
  const re = /\.default\(\s*((?:[^()]|\([^()]*\))*)\s*\)/g;
  let m;
  while ((m = re.exec(src))) out.push(normDefaultArg(m[1]));
  return out;
}

function catchMultiset(src) {
  const out = [];
  const re = /\.catch\(\s*([^()]*?)\s*\)/g;
  let m;
  while ((m = re.exec(src))) out.push(m[1].replace(/\s+/g, ''));
  return out;
}

function unionMemberSet(src, unionName) {
  const marker = `${unionName} = z.discriminatedUnion('type', [`;
  const start = src.indexOf(marker);
  const split = splitUnionParts(src, unionName);
  assert.ok(
    start >= 0,
    split.length
      ? `${unionName} is not a discriminated union on this surface — it is z.union([${split.join(', ')}]). Read the named part instead.`
      : `${unionName} discriminated union not found`,
  );
  const end = src.indexOf('\n]);', start);
  assert.ok(end > start, `${unionName} union body not terminated`);
  const body = src.slice(start, end);
  const members = [...body.matchAll(/type:\s*z\.literal\(\s*'([^']+)'\s*\)/g)].map((m) => m[1]);
  return new Set(members);
}

/**
 * The members of a `z.union([A, B])` alias, when a surface builds a contract out of named parts
 * instead of one inline union. Returns the part names in declaration order, or [] if the name is not
 * a split union. The API boundary uses this shape on purpose (see
 * backend/api/src/routes/creatorDocuments.ts:402-424): known layer kinds validate strictly, an
 * unknown kind is preserved as opaque JSONB rather than rejected.
 */
function splitUnionParts(src, unionName) {
  const m = src.match(new RegExp(`const ${unionName} = z\\.union\\(\\[([^\\]]*)\\]`, 's'));
  if (!m) return [];
  return m[1].split(',').map((part) => part.trim()).filter(Boolean);
}

function multisetDiff(a, b) {
  const count = (arr) => arr.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());
  const ca = count(a);
  const cb = count(b);
  const diffs = [];
  for (const k of new Set([...ca.keys(), ...cb.keys()])) {
    const da = ca.get(k) ?? 0;
    const db = cb.get(k) ?? 0;
    if (da !== db) diffs.push(`${JSON.stringify(k)}: ${da} vs ${db}`);
  }
  return diffs;
}

function assertSameMultiset(actual, expected, label) {
  const diffs = multisetDiff(actual, expected);
  assert.deepEqual(diffs, [], `${label} drifted:\n${diffs.join('\n')}`);
}

function setOf(arr) {
  return new Set(arr);
}

function assertSetEqual(actual, expected, label) {
  const a = setOf(actual);
  const e = setOf(expected);
  const missing = [...e].filter((x) => !a.has(x));
  const extra = [...a].filter((x) => !e.has(x));
  assert.deepEqual({ missing, extra }, { missing: [], extra: [] }, `${label} drifted`);
}

// ── Known enum identifiers ─────────────────────────────────────────
// Every `z.enum(IDENT)` on either authoring surface must resolve to one of
// these — the domain vocabulary, a shared thryft-media-export module, or a
// documented alias. An identifier that exists on only one surface cannot
// appear here without failing the native↔web multiset comparison anyway;
// this list makes the failure message actionable.

const KNOWN_ENUM_IDENTS = new Set([
  // packages/domain/creatorCompositionVocabulary.ts
  ...Object.keys(VOCAB),
  // thryft-media-export shared modules
  'SPEED_CURVE_EASINGS',
  'TEXT_TREATMENT_IDS',
  'TEXT_ANIMATION_IDS',
  'MOTION_EFFECT_IDS',
  // native-only re-export aliases (normalised above)
  'KEYFRAME_PROPERTIES',
  'KEYFRAME_EASINGS',
]);

// Non-vocabulary z.literal members that are legitimately not enum fields:
// colour space tag and the 'all' clips sentinel.
const NON_VOCAB_LITERALS = new Set(['srgb', 'all']);

// ── Tests ──────────────────────────────────────────────────────────

test('vocabulary module parses to the documented member lists', () => {
  const expected = {
    CREATOR_LAYER_TYPES: 20,
    CREATOR_RECIPE_NODE_TYPES: 7,
    CREATOR_EFFECT_NODE_TYPES: 4,
    CREATOR_TEXT_STYLE_IDS: 10,
    CREATOR_TEXT_EFFECT_IDS: 5,
    CREATOR_TEXT_BACKGROUND_STYLES: 2,
    CREATOR_TEXT_ALIGNMENTS: 4,
    CREATOR_TEXT_ENTRANCE_ANIMATIONS: 5,
    CREATOR_MEDIA_TYPES: 2,
    CREATOR_CONTENT_FITS: 3,
    CREATOR_KEYFRAME_PROPERTIES: 6,
    CREATOR_KEYFRAME_EASINGS: 5,
    CREATOR_DRAW_TOOL_IDS: 13,
    CREATOR_DECORATIVE_SHAPES: 8,
    CREATOR_PRODUCT_AVAILABILITIES: 3,
    CREATOR_TIME_FORMATS: 3,
    CREATOR_DOCUMENT_TYPES: 2,
    CREATOR_BACKGROUND_TYPES: 4,
    CREATOR_CHROME_THEMES: 2,
    CREATOR_VISIBILITIES: 3,
    CREATOR_LAYER_GEOMETRY_FIELDS: 7,
  };
  for (const [name, count] of Object.entries(expected)) {
    assert.ok(Array.isArray(VOCAB[name]), `${name} missing from vocabulary module`);
    assert.equal(VOCAB[name].length, count, `${name} member count drifted`);
    assert.equal(new Set(VOCAB[name]).size, count, `${name} has duplicate members`);
  }
});

test('geometry limits table is complete, ordered, and sane', () => {
  assertSetEqual(Object.keys(GEOMETRY_LIMITS), GEOMETRY_FIELDS, 'geometry limits fields');
  for (const field of GEOMETRY_FIELDS) {
    const { min, max } = GEOMETRY_LIMITS[field];
    assert.ok(Number.isFinite(min) && Number.isFinite(max), `${field} bounds not numeric`);
    assert.ok(min < max, `${field} min must be < max`);
  }
});

test('native and web schemas contain zero inline z.enum([...]) literal lists', () => {
  for (const [label, src] of [['native', nativeSrc], ['web', webSrc]]) {
    const inline = zodInlineEnumLists(src);
    assert.deepEqual(
      inline,
      [],
      `${label} schema still declares inline z.enum([...]) lists — move members to ` +
        'packages/domain/creatorCompositionVocabulary.ts:\n' +
        inline.map((list) => `  [${list.join(', ')}]`).join('\n'),
    );
  }
});

test('every z.enum(IDENT) resolves to a known shared vocabulary', () => {
  for (const [label, src] of [['native', nativeSrc], ['web', webSrc], ['backend', backendSrc]]) {
    const unknown = [...new Set(zodEnumIdents(src))].filter((id) => !KNOWN_ENUM_IDENTS.has(id));
    assert.deepEqual(unknown, [], `${label} z.enum() references unknown identifier(s): ${unknown.join(', ')}`);
  }
});

test('native ↔ web schema constructs are identical (literals, bounds, defaults, catches)', () => {
  assertSameMultiset(zodLiterals(nativeSrc), zodLiterals(webSrc), 'z.literal members');
  assertSameMultiset(boundMultiset(nativeSrc), boundMultiset(webSrc), 'numeric/string bounds');
  assertSameMultiset(defaultMultiset(nativeSrc), defaultMultiset(webSrc), '.default() arguments');
  assertSameMultiset(catchMultiset(nativeSrc), catchMultiset(webSrc), '.catch() arguments');
  assertSameMultiset(zodEnumIdents(nativeSrc), zodEnumIdents(webSrc), 'z.enum() identifier references');
});

test('discriminated-union member sets equal the vocabulary on all three surfaces', () => {
  const unions = [
    ['CreatorLayerSchema', VOCAB.CREATOR_LAYER_TYPES],
    ['RecipeNodeSchema', VOCAB.CREATOR_RECIPE_NODE_TYPES],
    ['EffectNodeSchema', VOCAB.CREATOR_EFFECT_NODE_TYPES],
  ];
  for (const [unionName, expected] of unions) {
    // Native: all unions live in layers.ts (part of nativeSrc aggregate).
    assertSetEqual(
      [...unionMemberSet(nativeSrc, unionName)],
      expected,
      `native ${unionName} members`,
    );
    // Web document.ts carries the same three unions.
    assertSetEqual(
      [...unionMemberSet(webSrc, unionName)],
      expected,
      `web ${unionName} members`,
    );
  }
  // Backend is a lenient subset — it declares the layer union and the
  // effect-node union but no recipe-node union. The layer union is not one inline
  // discriminated union here: it is the documented known|opaque split, and each half has its own
  // contract, so the gate reads both halves instead of insisting on a shape that does not exist.
  const backendLayerParts = splitUnionParts(backendSrc, 'CreatorLayerSchema');
  assert.deepEqual(
    backendLayerParts,
    ['KnownLayerSchema', 'OpaqueLayerSchema'],
    'backend CreatorLayerSchema is no longer the documented known|opaque split',
  );
  assertSetEqual(
    [...unionMemberSet(backendSrc, 'KnownLayerSchema')],
    VOCAB.CREATOR_LAYER_TYPES,
    'backend KnownLayerSchema members',
  );
  // The escape hatch is only safe while a known kind cannot take it. This is what stops a malformed
  // `text` layer from being stored as unvalidated JSONB instead of failing strict validation.
  assert.match(
    backendSrc,
    /const OpaqueLayerSchema[\s\S]{0,400}?type:\s*z\.string\(\)\.refine\(\s*\(t\)\s*=>\s*!KNOWN_LAYER_TYPES\.has\(t\)/,
    'backend OpaqueLayerSchema no longer refuses a known layer type',
  );
  // And the guard is only trustworthy while it is derived from the union it guards. A hand-maintained
  // copy of the layer list here would drift from the schema two lines above it.
  assert.match(
    backendSrc,
    /const KNOWN_LAYER_TYPES = new Set\(\s*KnownLayerSchema\.options\.map/,
    'backend KNOWN_LAYER_TYPES is not derived from KnownLayerSchema',
  );
  for (const [unionName, expected] of [
    ['EffectNodeSchema', VOCAB.CREATOR_EFFECT_NODE_TYPES],
  ]) {
    assertSetEqual(
      [...unionMemberSet(backendSrc, unionName)],
      expected,
      `backend ${unionName} members`,
    );
  }
});

test('backend inline enum lists never invent members outside the vocabulary', () => {
  // Union of every vocabulary member set — backend enums must land inside it.
  const allowed = new Set(Object.values(VOCAB).flat());
  for (const list of zodInlineEnumLists(backendSrc)) {
    for (const member of list) {
      assert.ok(
        allowed.has(member),
        `backend z.enum([...]) member ${JSON.stringify(member)} is not in any vocabulary set`,
      );
    }
  }
});

test('backend z.literal args are vocabulary members or documented non-vocabulary literals', () => {
  const allowed = new Set([...Object.values(VOCAB).flat(), ...NON_VOCAB_LITERALS]);
  for (const member of zodLiterals(backendSrc)) {
    assert.ok(
      allowed.has(member),
      `backend z.literal(${JSON.stringify(member)}) is not a vocabulary member`,
    );
  }
});

test('CREATOR_LAYER_GEOMETRY_LIMITS equals the backend literal BaseLayerSchema bounds', () => {
  // The backend keeps literal .min()/.max() on its BaseLayerSchema — the one
  // remaining independent copy of the geometry write contract. Parse its
  // per-field bounds and require them to equal the shared table.
  const baseStart = backendSrc.indexOf('const BaseLayerSchema = z.object({');
  assert.ok(baseStart >= 0, 'backend BaseLayerSchema not found');
  const baseEnd = backendSrc.indexOf('\n});', baseStart);
  const body = backendSrc.slice(baseStart, baseEnd);
  const backendBounds = {};
  const re = /(\w+):\s*z\.number\(\)\s*\.min\(\s*(-?[\d.]+)\s*\)\s*\.max\(\s*(-?[\d.]+)\s*\)/g;
  let m;
  while ((m = re.exec(body))) {
    backendBounds[m[1]] = { min: Number(m[2]), max: Number(m[3]) };
  }
  for (const field of GEOMETRY_FIELDS) {
    assert.deepEqual(
      backendBounds[field],
      GEOMETRY_LIMITS[field],
      `backend BaseLayerSchema.${field} bounds drifted from CREATOR_LAYER_GEOMETRY_LIMITS`,
    );
  }
});

test('both authoring schemas consume the shared geometry-limits table', () => {
  for (const [label, src] of [['native', nativeSrc], ['web', webSrc]]) {
    const uses = (src.match(/CREATOR_LAYER_GEOMETRY_LIMITS\./g) ?? []).length;
    // 7 fields × (min + max) = 14 bound references.
    assert.equal(uses, 14, `${label} schema must reference CREATOR_LAYER_GEOMETRY_LIMITS 14 times (got ${uses})`);
  }
});

// The canvas format bounds have four copies in the shipped code: the native document schema, the web
// document schema, the route that accepts a document, and the two renderers that clamp a ratio while
// painting one. The first two are caught by the port-parity test above; the last two would only ever
// show up as a published frame quietly painted at a ratio its author did not ask for. All of them are
// pinned to the one table here.
test('CREATOR_CANVAS_ASPECT_LIMITS equals every remaining copy of the canvas-format bounds', () => {
  const canvas = webSrc.match(
    /aspectRatio:\s*z\s*\.number\(\)\s*\.min\(CREATOR_CANVAS_ASPECT_LIMITS\.min\)\s*\.max\(CREATOR_CANVAS_ASPECT_LIMITS\.max\)/,
  );
  const native = nativeSrc.match(
    /aspectRatio:\s*z\s*\.number\(\)\s*\.min\(CREATOR_CANVAS_ASPECT_LIMITS\.min\)\s*\.max\(CREATOR_CANVAS_ASPECT_LIMITS\.max\)/,
  );
  assert.ok(canvas, 'web canvas schema does not take its aspect bounds from CREATOR_CANVAS_ASPECT_LIMITS');
  assert.ok(native, 'native canvas schema does not take its aspect bounds from CREATOR_CANVAS_ASPECT_LIMITS');

  const route = backendSrc.match(/aspectRatio:\s*z\.number\(\)\s*\.min\((-?[\d.]+)\)\s*\.max\((-?[\d.]+)\)/);
  assert.ok(route, 'backend route does not declare canvas aspectRatio bounds');
  assert.equal(Number(route[1]), CANVAS_ASPECT_LIMITS.min, 'backend accepted aspect ratio floor drifted');
  assert.equal(Number(route[2]), CANVAS_ASPECT_LIMITS.max, 'backend accepted aspect ratio ceiling drifted');

  const renderer = stripComments(read('backend/api/src/lib/media/compositionRenderer.ts'));
  const sequence = stripComments(read('backend/api/src/lib/media/compositionVideoSequence.ts'));
  const clamps = [
    renderer.match(/clamp\(\s*doc\.canvas\.aspectRatio,\s*(-?[\d.]+),\s*(-?[\d.]+)\s*\)/),
    sequence.match(/numberInRange\(\s*canvas\['aspectRatio'\]\s*,\s*-?[\d.]+,\s*(-?[\d.]+),\s*(-?[\d.]+)\s*\)/),
  ];
  for (const clamp of clamps) {
    assert.ok(clamp, 'a backend canvas renderer no longer clamps the aspect ratio to the shared bounds');
    assert.equal(Number(clamp[1]), CANVAS_ASPECT_LIMITS.min, 'backend renderer clamps below the shared floor');
    assert.equal(Number(clamp[2]), CANVAS_ASPECT_LIMITS.max, 'backend renderer clamps above the shared ceiling');
  }
});

test('presentation catalogs stay bound to the contract vocabulary', () => {
  const catalogsSrc = stripComments(read('packages/domain/creatorCatalogs.ts'));
  const typographySrc = stripComments(read('frontend/modules/thryft-media-export/src/textTypography.ts'));

  // Text-style catalog ids === textStyle enum members === TEXT_STYLES keys.
  const catalogIds = [...catalogsSrc.matchAll(/\{\s*id:\s*'([^']+)'[^}]*category:\s*'(?:neutral-sans|condensed-display|high-contrast-serif|hand-script|rounded-display|vintage-display)'/g)].map((m) => m[1]);
  // Fall back to the dedicated export if the category regex misses.
  const textStyleBlock = catalogsSrc.match(/CREATOR_TEXT_STYLE_CATALOG\s*=\s*\[([\s\S]*?)\]\s*as const/);
  assert.ok(textStyleBlock, 'CREATOR_TEXT_STYLE_CATALOG not found');
  const styleIds = [...textStyleBlock[1].matchAll(/id:\s*'([^']+)'/g)].map((m) => m[1]);
  assertSetEqual(styleIds, VOCAB.CREATOR_TEXT_STYLE_IDS, 'text-style catalog ids');
  void catalogIds;

  const textStylesBlock = typographySrc.match(/TEXT_STYLES\s*=\s*\{([\s\S]*?)\}\s*as const/);
  assert.ok(textStylesBlock, 'TEXT_STYLES not found');
  const styleKeys = [...textStylesBlock[1].matchAll(/^\s*(\w+):\s*\{\s*fontId/gm)].map((m) => m[1]);
  assertSetEqual(styleKeys, VOCAB.CREATOR_TEXT_STYLE_IDS, 'TEXT_STYLES keys');

  // Drawing-tool catalog ids === draw-stroke tool enum members.
  const toolBlock = catalogsSrc.match(/CREATOR_DRAWING_TOOL_CATALOG\s*=\s*\[([\s\S]*?)\]\s*as const/);
  assert.ok(toolBlock, 'CREATOR_DRAWING_TOOL_CATALOG not found');
  const toolIds = [...toolBlock[1].matchAll(/id:\s*'([^']+)'/g)].map((m) => m[1]);
  assertSetEqual(toolIds, VOCAB.CREATOR_DRAW_TOOL_IDS, 'drawing-tool catalog ids');

  // Sticker shapes/layerTypes must be vocabulary members.
  const shapeMembers = new Set(VOCAB.CREATOR_DECORATIVE_SHAPES);
  const layerMembers = new Set(VOCAB.CREATOR_LAYER_TYPES);
  for (const m of catalogsSrc.matchAll(/shape:\s*'([^']+)'/g)) {
    assert.ok(shapeMembers.has(m[1]), `sticker shape ${JSON.stringify(m[1])} not in CREATOR_DECORATIVE_SHAPES`);
  }
  for (const m of catalogsSrc.matchAll(/layerType:\s*'([^']+)'/g)) {
    assert.ok(layerMembers.has(m[1]), `sticker layerType ${JSON.stringify(m[1])} not in CREATOR_LAYER_TYPES`);
  }
});

test('zod-version API aliases occur with matching frequency', () => {
  // web runs zod v4 (`z.iso.datetime()`, `z.url()`); native and backend run
  // the v3-compatible spellings. Same validator, different spelling — count
  // them so a field added on one surface cannot silently skip the alias.
  const count = (src, re) => (src.match(re) ?? []).length;
  assert.equal(
    count(webSrc, /z\.iso\.datetime\(\)/g),
    count(nativeSrc, /z\.string\(\)\.datetime\(\)/g),
    'z.iso.datetime() (web) vs z.string().datetime() (native) count drift',
  );
  assert.equal(
    count(webSrc, /z\.url\(\)/g),
    count(nativeSrc, /z\.string\(\)\.url\(\)/g),
    'z.url() (web) vs z.string().url() (native) count drift',
  );
});

test('both authoring schemas import the shared thryft-media-export vocabularies', () => {
  for (const [label, src] of [['native', nativeSrc], ['web', webSrc]]) {
    for (const mod of ['speedCurve', 'textTreatments', 'motionEffects', 'gridLayout', 'textColorRanges']) {
      assert.ok(
        src.includes(`thryft-media-export/src/${mod}`),
        `${label} schema must import the shared ${mod} vocabulary`,
      );
    }
  }
});

// ── Object-schema field-set parity (the audioMix class) ────────────
// Every bounds/literal/union assertion above compares schema *values*, but
// none compared the set of field NAMES a `z.object` declares. That gap let
// `audioMix` live in the API contract (backend export reads it; the server
// passthrough preserves it) while BOTH authoring schemas omitted it — every
// native parse→resave silently stripped the user's mix. This extractor
// pulls the depth-1 keys of each `const NAME = z.object({...})` so the gate
// fails the moment the two authoring surfaces disagree on a field name.
// `.extend()` union members and inline `z.object` fields are out of scope —
// they are covered by the discriminated-union and bounds assertions.

function extractObjectSchemaFields(src) {
  const out = {};
  const re = /(?:export\s+)?const\s+(\w+)\s*=\s*z\.object\(\s*\{/g;
  let m;
  while ((m = re.exec(src))) {
    const name = m[1];
    const open = src.indexOf('{', m.index + m[0].length - 1);
    assert.ok(open > 0, `z.object brace not found for ${name}`);
    let depth = 0;
    let end = -1;
    let str = null;
    for (let i = open; i < src.length; i++) {
      const ch = src[i];
      if (str) {
        if (ch === str && src[i - 1] !== '\\') str = null;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') { str = ch; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    assert.ok(end > open, `unterminated z.object for ${name}`);
    const body = src.slice(open + 1, end);
    const keys = [];
    let d = 0;
    let s2 = null;
    for (let j = 0; j < body.length; j++) {
      const ch = body[j];
      if (s2) {
        if (ch === s2 && body[j - 1] !== '\\') s2 = null;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') { s2 = ch; continue; }
      if (ch === '{' || ch === '[' || ch === '(') { d++; continue; }
      if (ch === '}' || ch === ']' || ch === ')') { d--; continue; }
      if (d === 0 && /[A-Za-z_$]/.test(ch)) {
        const km = /^[A-Za-z_$][\w$]*\s*:/.exec(body.slice(j));
        if (km) {
          keys.push(km[0].slice(0, km[0].indexOf(':')).trim());
          j += km[0].length - 1;
        }
      }
    }
    out[name] = keys.sort();
  }
  return out;
}

// Documented port-shape differences that are NOT field drift:
//  - web names the keyframe record CreatorKeyframeSchema; native names it
//    KeyframeSchema (same fields — the alias normalises the name only).
//  - native declares SpeedCurveSchema/SpeedCurvePointSchema as named consts
//    (one definition shared with the projector); web inlines the identical
//    shape inside MediaLayerPayloadSchema. Their field bounds are still
//    covered by the bounds/literals multiset assertions — only the name
//    comparison is waived here.
const SCHEMA_NAME_ALIASES = { CreatorKeyframeSchema: 'KeyframeSchema' };
const NATIVE_ONLY_SCHEMA_NAMES = new Set([
  'SpeedCurvePointSchema',
  'SpeedCurveSchema',
]);

test('object-schema field names are identical between native and web authoring schemas', () => {
  const nativeSchemas = extractObjectSchemaFields(nativeSrc);
  const webSchemas = extractObjectSchemaFields(webSrc);
  const webNorm = {};
  for (const [name, fields] of Object.entries(webSchemas)) {
    webNorm[SCHEMA_NAME_ALIASES[name] ?? name] = fields;
  }
  const nativeNorm = {};
  for (const [name, fields] of Object.entries(nativeSchemas)) {
    if (!NATIVE_ONLY_SCHEMA_NAMES.has(name)) nativeNorm[name] = fields;
  }
  const nativeNames = Object.keys(nativeNorm).sort();
  const webNames = Object.keys(webNorm).sort();
  assert.deepEqual(
    webNames,
    nativeNames,
    'z.object schema const name sets differ between authoring surfaces',
  );
  for (const name of nativeNames) {
    assert.deepEqual(
      webNorm[name],
      nativeNorm[name],
      `${name} declares different field names on web vs native`,
    );
  }
});
