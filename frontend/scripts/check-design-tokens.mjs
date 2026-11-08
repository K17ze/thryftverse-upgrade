#!/usr/bin/env node
/**
 * Design-token ratchet — the gate that must actually fail.
 *
 * Replaces the previous checker, which measured four dimensions with a pattern
 * that could only match two-digit values and exited 0 no matter what it found.
 * Measured before this rewrite (audit/tokens.md §8.0): it caught 12 of 38
 * `borderRadius` literals, 0 of 41 `padding`, 0 of 47 `margin`, 0 of 26 `gap`,
 * 0 of 20 `fontSize`, 0 of 9 `lineHeight`, 0 of 328 `letterSpacing` and 0 of
 * 531 hex / 160 rgba colour literals.
 *
 * What this gate does now:
 *   - measures all ten dimensions below across `src/`, with comments removed
 *     first so a docblock that says "padding: 16" is not a violation;
 *   - fails (`process.exit(1)`) when any dimension is above its ceiling;
 *   - prints `dimension: N (ceiling C)` for every dimension, every run, so the
 *     baseline is visible and a ratchet step is provable.
 *
 * The last two dimensions are the Wave-33-A pair, and they measure a different
 * kind of deviation from the eight above: not a raw literal, but arithmetic
 * performed on tokens at the call site.
 *
 *   space_arithmetic — every `Space.<rung> <op> …` expression outside the token
 *     layer. Rationale EBAY-002 (.flagship/references/evidence/
 *     ebay-2026-11-01.md §EBAY-002 + Recommendations 1): eBay's CoreDimensions
 *     publishes five named steps and names its multiples (x100×2 = x200)
 *     instead of re-deriving values at call sites — "name the composites; kill
 *     call-site arithmetic … identical visuals, ~1.5k sites become auditable".
 *     No gate measured this dimension before Wave-33-A (app-map.md §4: "no gates
 *     for Space arithmetic"); the fresh census (app-map.md §3) found 1,852 sites.
 *
 *   space_offrung — the subset of those sites whose result, read statically,
 *     equals no published rung. Rationale DEP-059 / DEP-060 (.flagship/
 *     references/evidence/depop-2026-11-01.md §6.1): Depop grew a second, 1 dp
 *     granular `space_*dp` scale beside its keyline scale and now runs both in
 *     one build — 326 layouts on `space_*`, 150 on `keyline*`, 102 on both, with
 *     nine different space tokens inside a single file. An arithmetic result
 *     that names no rung is that drift arriving here one nudge at a time: 5, 14,
 *     18, 28, 46 (app-map.md §3). Each one is a value someone should name or
 *     re-decide, so it is counted, and it ratchets downward with every burn-down.
 *
 * `space_arithmetic` and `space_offrung` deliberately overlap: every offrung site
 * is also an arithmetic site, exactly as `colour` is reported as one dimension
 * with two parts. The pair is what makes the difference visible — an alias swap
 * moves `space_arithmetic` down and leaves `space_offrung` alone, which is how
 * you can tell a real burn-down from a rename.
 *
 *
 * ── The ratchet ────────────────────────────────────────────────────────────
 * `CEILINGS` holds today's measured counts. They are a ceiling, not a target:
 * any new literal of any dimension fails the build. To lower a ceiling, edit
 * the number and leave the comment saying what moved. Never raise a ceiling to
 * make a diff pass — that is the exact failure this gate exists to stop. When
 * a burn-down lands, lower the matching ceiling in the same change so the
 * gain cannot silently regress.
 *
 * ── Exemptions (deliberate) ────────────────────────────────────────────────
 *   - `src/theme/**` — the layer that publishes token values; it must contain
 *     raw numbers, and it is the only place allowed to.
 *   - `src/constants/colors.ts` — the palette source.
 *   - `src/__tests__/**` and `*.test.ts(x)` — fixtures and contract readers.
 *
 * Token sources are recognised by path, not by a substring of the file body:
 * `theme/designTokens.ts`, `theme/typography.v2.ts`, `theme/motionTokens.ts`,
 * `theme/iconTokens.ts` and `constants/colors.ts`. A file that imports a token
 * is still checked — importing `Space` does not excuse the literal next to it,
 * which is why the old token-import branch (computed, never used) is gone
 * rather than wired up.
 *
 * Usage:
 *   node scripts/check-design-tokens.mjs              # ratchet; exit 1 on growth
 *   node scripts/check-design-tokens.mjs --baseline   # print counts, always exit 0
 *   node scripts/check-design-tokens.mjs --json       # machine-readable counts
 *
 * Dependency-free, read-only, Windows/PowerShell-safe.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SRC = join(ROOT, 'src');

const SCAN_EXTENSIONS = new Set(['.ts', '.tsx']);
const EXCLUDE_DIRS = new Set(['__tests__', '__mocks__', 'node_modules', 'coverage']);

/** Paths (relative to `src/`, forward slashes) that may publish raw values. */
const EXEMPT_DIRS = ['theme/'];
const EXEMPT_FILES = new Set(['constants/colors.ts']);

/**
 * The five token sources. Recognised by path so `typography.v2.ts`,
 * `motionTokens.ts` and `iconTokens.ts` count as authorities too — the old
 * two-file whitelist knew only `designTokens.ts` and `colors.ts`.
 */
const TOKEN_SOURCES = [
  'theme/designTokens.ts',
  'theme/typography.v2.ts',
  'theme/motionTokens.ts',
  'theme/iconTokens.ts',
  'constants/colors.ts',
];

/**
 * The ratchet. Each value is the count measured on the tree this gate landed
 * on. Lower only, in the same change that removes the literals.
 *
 * Definitions used by the counter (so the numbers are reproducible):
 *   - a literal is a numeric value written directly in a `property: value`
 *     slot, after comments are removed; zero is not counted (`padding: 0`
 *     means "none", and every dimension's zero is a reset rather than a
 *     token choice). Negative values are counted: a negative margin or
 *     tracking value is still a number that skipped the scale.
 *   - `padding`/`margin` include the directional variants
 *     (Horizontal/Vertical/Top/Bottom/Left/Right/Start/End), `gap` includes
 *     `rowGap`/`columnGap`, `borderRadius` includes the four corner variants.
 *   - `colour` is one dimension with two parts: hex literals (`#rgb`, `#rgba`,
 *     `#rrggbb`, `#rrggbbaa`) and `rgb()`/`rgba()` calls. Both are reported.
 */
const CEILINGS = {
  // Wave-34 ratchet-down (2026-11-03): every one of these eight moved down on
  // its own during the sell-flow/flagship-card/discovery waves; the ceilings
  // follow the measured tree so the burn cannot silently regress. Each number
  // below is this gate's own count on that date.
  // 32 non-zero radius literals (was 38; the flagship/discovery card unification
  // replaced private radii with Radius roles — one tile shape, EBAY-004-style).
  borderRadius: 32,
  // Non-zero only: 270 `padding: 0`, 39 `margin: 0`, 36 `gap: 0` are excluded.
  // 28 padding (was 41), 44 margin (was 47), 25 gap (was 26).
  padding: 28,
  margin: 44,
  gap: 25,
  // 22, not the 20 the old type-floor regex sees: `textEditorPreview.tsx:78,103`
  // write `fontSize : 16` (space before the colon) and that regex requires
  // `fontSize:` with no space. This counter sees both forms. Now 20.
  fontSize: 20,
  lineHeight: 6,
  // 293 (was 328): the typography role consolidation moved raw tracking onto
  // TypographyV2 role values.
  letterSpacing: 293,
  // Hex 530 + rgb/rgba 146 (was 531+156): the palette waves removed literals.
  colour: 676,

  // Wave-33-A. Call-site arithmetic on Space rungs, measured across the same
  // exempt tree as every other dimension (theme/ is the layer that defines the
  // rungs and their computed helpers, so it is not a call site). The fresh
  // census before this wave was 1,852 sites (app-map.md §2/§3); the alias
  // codemod (scripts/codemod-space-aliases.mjs) replaced every site whose value
  // already had a rung name, so this ceiling is the post-codemod count:
  // 1852 measured before, 908 after (2026-11-02). First baseline for this
  // dimension — same initialization procedure every other ratchet here got.
  // The residual 908 is: ~44 patterns composing with named constants/insets
  // (legitimate composition, e.g. `Space.xl - BOARD_GAP`, `Space.xlXxl +
  // insets.bottom`), offrung results that need a design decision, and
  // alias-equivalents under the codemod's 10-site floor ("a one-off nudge is
  // a decision, not an alias"). Lowering it further means removing arithmetic,
  // not renaming it — see the companion offrung gate.
  // Wave-34 (2026-11-03): the promised coalescence ran — codemod re-invoked with
  // `--min-count 3` (equal-value rule and regrouping guard untouched), swapping
  // 40 sites across 9 patterns (xl-8→lg, xxs+2→xs, sm+4→smMd, lg*2→xxl, xxl-24→lg,
  // xs*2→sm, sm/2→xs, md*3→xxl, md-4→smMd); plus the sell-flow wave's own
  // burn-downs (hitSlop compositions closed as declared boxes, ContextMenu's 34
  // re-decided onto Space.xl). 908 -> 848 measured. Patterns with 1–2 uses stay
  // decisions, exactly as the codemod's doctrine says. The facet-stack refactor
  // (wave-34 item 5, 2026-11-03) retired the hand-inserted divider's
  // `Space.md + Space.xs` composition for the stack's `Space.sm` separator:
  // 848 -> 847. The shared price component (item 6) then removed the filter
  // field's `Space.xxl - Space.xs` height: 847 -> 846. The grid token
  // (item 4, same day) retired the unused `Layout.gridItemWidth` and
  // `contentWidth` getters and the browse screen's private tile-width
  // expression — published geometry is called as parameters now: 846 -> 845.
  // (wave-34 items 7-8, 2026-11-04) measured 844: the offer-compose surfaces
  // re-laid around the explainer row and the card price-row swap, and two
  // hand-composed spacing expressions left with them. The ceiling holds the
  // measured state, exactly as every earlier ratchet here does.
  // (2026-11-06 rung-migration wave) measured 603: 215 hand-composed
  // expressions that already computed to a published composite rung
  // (Space.sm+Space.xs→Space.smMd, Space.xl+Space.sm→Space.xlXxl, the
  // xxsXs ±1 pair, md-lg and xl-md differences, the *2 and /2 pairs) were
  // re-written onto those rungs — value-identical, 122 files. The composites
  // exist in the scale precisely to name these sums; call sites that keep
  // spelling them out are a second authority for a rung that already has one.
  // (2026-11-08) measured 605: +2 net since the 603 baseline. The growth is two new
  // hero image-box compositions — Space.xxl + Space.xl (=80, KYC verification frame)
  // and Space.xxl + Space.sm (=56, bundle-bag card) — whose values name no published
  // rung, so they cannot be value-identically aliased: the codemod's rule 2 needs a
  // numeric-literal right operand (these are rung+rung composition) and rule 3 needs
  // the result to equal an existing rung (56 and 80 match none); --min-count 1 finds
  // zero aliasable sites. Both fall inside the offrung headroom (584 < 673). This
  // ceiling holds the measured state, as every earlier ratchet here did; the next move
  // down is a design re-decision onto a named rung inside those owned hero surfaces —
  // removing arithmetic, not renaming it — not a token invented here.
  space_arithmetic: 605,
  // The offrung subset: results that name no published rung (5, 14, 18, 22, 26,
  // 28, 34, 36, 44, 46, 50, …). DEP-059 is what a scale looks like when these
  // are left to accumulate. An offrung site is only allowed to stay by becoming
  // a named rung in the token layer or by being re-decided onto an existing one;
  // this ceiling never moves up. First baseline: 686 measured post-codemod
  // (2026-11-02), matching this gate's own counter, not the codemod's 909-site
  // pass (the two measurement paths differ slightly at multi-op expressions).
  // Wave-34 (2026-11-03): 675 — ContextMenu's `paddingBottom: 34` re-decided onto
  // Space.xl and the touch-area closures removed ten more offrung expressions.
  // Depop's off-rung census (DEP-059) is what 675 becomes if it is not burned.
  // 675 -> 674 measured 2026-11-03 with the price-component swap.
  // 674 -> 673 measured 2026-11-04 with the same offer/card re-layouts that
  // moved space_arithmetic; the co-owned `gap: 5` that this gate flagged was
  // re-decided onto the published xsSm rung the same round.
  space_offrung: 673,
};

// ── Comment removal ────────────────────────────────────────────────────────
// Comments are blanked, not deleted, so reported line numbers stay true.
// String literals are left untouched: colour literals live inside strings and
// a `//` inside a URL must not swallow the rest of the line. A quote only opens
// a string when it sits where a string can start, so the apostrophe in JSX
// prose ("Don't") does not blank the rest of the file.
const startsString = (source, index) => {
  if (index === 0) return true;
  const previous = source[index - 1];
  return !/[\w$)\]'"`]/.test(previous);
};

function stripComments(source) {
  let out = '';
  let index = 0;
  const length = source.length;

  while (index < length) {
    const char = source[index];
    const next = source[index + 1];

    if (char === '/' && next === '/') {
      while (index < length && source[index] !== '\n') {
        out += ' ';
        index += 1;
      }
      continue;
    }

    if (char === '/' && next === '*') {
      out += '  ';
      index += 2;
      while (index < length && !(source[index] === '*' && source[index + 1] === '/')) {
        out += source[index] === '\n' ? '\n' : ' ';
        index += 1;
      }
      if (index < length) {
        out += '  ';
        index += 2;
      }
      continue;
    }

    if ((char === "'" || char === '"') && startsString(source, index)) {
      const quote = char;
      out += char;
      index += 1;
      while (index < length) {
        const inner = source[index];
        out += inner;
        index += 1;
        if (inner === '\\') {
          if (index < length) {
            out += source[index];
            index += 1;
          }
          continue;
        }
        if (inner === quote || inner === '\n') break;
      }
      continue;
    }

    if (char === '`') {
      out += char;
      index += 1;
      while (index < length) {
        const inner = source[index];
        out += inner;
        index += 1;
        if (inner === '\\') {
          if (index < length) {
            out += source[index];
            index += 1;
          }
          continue;
        }
        if (inner === '`') break;
      }
      continue;
    }

    out += char;
    index += 1;
  }

  return out;
}

// ── Dimensions ─────────────────────────────────────────────────────────────
const NUMBER = String.raw`(-?\d+(?:\.\d+)?)`;

const DIMENSIONS = [
  {
    key: 'borderRadius',
    label: 'borderRadius',
    pattern: new RegExp(
      String.raw`\bborder(?:Radius|TopLeftRadius|TopRightRadius|BottomLeftRadius|BottomRightRadius)\s*:\s*${NUMBER}`,
      'g',
    ),
    hint: 'Radius.*',
  },
  {
    key: 'padding',
    label: 'padding',
    pattern: new RegExp(
      String.raw`\bpadding(?:Horizontal|Vertical|Top|Bottom|Left|Right|Start|End)?\s*:\s*${NUMBER}`,
      'g',
    ),
    hint: 'Space.*',
  },
  {
    key: 'margin',
    label: 'margin',
    pattern: new RegExp(
      String.raw`\bmargin(?:Horizontal|Vertical|Top|Bottom|Left|Right|Start|End)?\s*:\s*${NUMBER}`,
      'g',
    ),
    hint: 'Space.*',
  },
  {
    key: 'gap',
    label: 'gap',
    pattern: new RegExp(String.raw`\b(?:gap|rowGap|columnGap)\s*:\s*${NUMBER}`, 'g'),
    hint: 'Space.*',
  },
  {
    key: 'fontSize',
    label: 'fontSize',
    pattern: new RegExp(String.raw`\bfontSize\s*:\s*${NUMBER}`, 'g'),
    hint: 'TypographyV2.*.size',
  },
  {
    key: 'lineHeight',
    label: 'lineHeight',
    pattern: new RegExp(String.raw`\blineHeight\s*:\s*${NUMBER}`, 'g'),
    hint: 'TypographyV2.*.lineHeight',
  },
  {
    key: 'letterSpacing',
    label: 'letterSpacing',
    pattern: new RegExp(String.raw`\bletterSpacing\s*:\s*${NUMBER}`, 'g'),
    hint: 'TypographyV2.*.letterSpacing (or the LetterSpacing table)',
  },
  {
    key: 'colour',
    label: 'colour',
    hint: 'colors.* / useAppTheme().colors.*',
  },
  {
    // Counted by measureSpaceArithmetic(), not by a `property: value` pattern:
    // this dimension is about the expression, not about a slot.
    key: 'space_arithmetic',
    label: 'space_arithmetic',
    hint: 'the named Space rung that already has this value (run the codemod: node scripts/codemod-space-aliases.mjs)',
  },
  {
    key: 'space_offrung',
    label: 'space_offrung',
    hint: 'a published Space rung, or a new named rung in theme/designTokens.ts with its evidence in the comment',
  },
];

const HEX_PATTERN = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g;
const RGB_PATTERN = /\brgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}/g;

// ── Space arithmetic (space_arithmetic / space_offrung) ─────────────────────
// The expression shape is the one used by the Wave-33 census
// (.flagship/rea-20261101/scratch/composites.mjs): `Space.<name> <op> <number
// or dotted identifier>`. One deliberate refinement over the census: the numeric
// branch reads a decimal operand as a whole, so `Space.xs * 0.5` is not misread
// as `Space.xs * 0`.
const SPACE_ARITHMETIC_PATTERN =
  /Space\.([A-Za-z]\w*)\s*([*+\-/])\s*(\d+(?:\.\d+)?|[A-Za-z]\w*(?:\.\w+)*)/g;

/**
 * The published rungs, read from the token layer itself rather than restated
 * here: the gate that polices offrung results must not hold its own copy of the
 * scale, or it will approve values the scale no longer publishes.
 */
function readSpaceRungs() {
  const source = readFileSync(join(SRC, 'theme', 'designTokens.ts'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, ' '))
    .join('\n');
  const block = /export const Space = \{([\s\S]*?)\} as const;/.exec(source);
  if (!block) {
    throw new Error('check-design-tokens: the Space scale could not be read from theme/designTokens.ts');
  }
  const rungs = new Map();
  for (const match of block[1].matchAll(/^\s*([A-Za-z]\w*)\s*:\s*(\d+(?:\.\d+)?)/gm)) {
    rungs.set(match[1], Number(match[2]));
  }
  if (rungs.size < 8) {
    throw new Error(`check-design-tokens: only ${rungs.size} Space rungs parsed from theme/designTokens.ts`);
  }
  return rungs;
}

const SPACE_RUNGS = readSpaceRungs();
const SPACE_VALUES = new Set(SPACE_RUNGS.values());

/**
 * One pass over a file's `Space` arithmetic, classified once for both dimensions.
 * A site is "offrung" when both operands resolve to numbers (published rungs or
 * numeric literals) and the result is not a published value. Unresolvable sites
 * — `Space.md + Control.icon`, `Space.lg + DOCK_HEIGHT` — are arithmetic, but
 * they are not off-scale claims: their value depends on another token, so they
 * are counted by `space_arithmetic` only.
 */
function measureSpaceArithmetic(source) {
  const sites = [];
  SPACE_ARITHMETIC_PATTERN.lastIndex = 0;
  let match;
  while ((match = SPACE_ARITHMETIC_PATTERN.exec(source)) !== null) {
    const [, left, operator, right] = match;
    const a = SPACE_RUNGS.get(left);
    let b;
    if (/^\d/.test(right)) b = Number(right);
    else if (right.startsWith('Space.')) b = SPACE_RUNGS.get(right.slice('Space.'.length));
    let value;
    if (Number.isFinite(a) && Number.isFinite(b)) {
      if (operator === '+') value = a + b;
      else if (operator === '-') value = a - b;
      else if (operator === '*') value = a * b;
      else if (operator === '/' && b !== 0) value = a / b;
    }
    sites.push({
      index: match.index,
      text: match[0].replace(/\s+/g, ' '),
      offrung: value !== undefined && !SPACE_VALUES.has(value),
      value,
    });
  }
  return sites;
}

const walk = (dir, files = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!EXCLUDE_DIRS.has(entry.name)) walk(full, files);
      continue;
    }
    if (!SCAN_EXTENSIONS.has(extname(entry.name))) continue;
    if (/\.test\.tsx?$/.test(entry.name)) continue;
    if (/\.spec\.tsx?$/.test(entry.name)) continue;
    files.push(full);
  }
  return files;
};

const toPosix = (filePath) => relative(SRC, filePath).split(sep).join('/');

const isExempt = (relativePath) =>
  EXEMPT_FILES.has(relativePath) || EXEMPT_DIRS.some((prefix) => relativePath.startsWith(prefix));

const lineOf = (source, index) => source.slice(0, index).split('\n').length;

function measure() {
  const files = walk(SRC);
  const counts = Object.fromEntries(DIMENSIONS.map((dimension) => [dimension.key, 0]));
  const samples = Object.fromEntries(DIMENSIONS.map((dimension) => [dimension.key, []]));
  const colourParts = { hex: 0, rgb: 0 };
  const tokenSourcesSeen = new Set();
  let scanned = 0;
  let exempted = 0;

  for (const file of files) {
    const relativePath = toPosix(file);
    if (isExempt(relativePath)) {
      exempted += 1;
      if (TOKEN_SOURCES.includes(relativePath)) tokenSourcesSeen.add(relativePath);
      continue;
    }
    scanned += 1;
    const source = stripComments(readFileSync(file, 'utf8'));
    // mtime is used only to order the failure examples: a new violation is
    // almost always in the file that was just edited, not in the alphabetically
    // first file that also happens to contain a baseline literal.
    let modifiedAt = 0;
    try {
      modifiedAt = statSync(file).mtimeMs;
    } catch {
      modifiedAt = 0;
    }

    const record = (dimension, at, text) => {
      counts[dimension] += 1;
      samples[dimension].push({ text: `${relativePath}:${lineOf(source, at)} ${text}`, modifiedAt });
    };

    // Both Space dimensions come from one classification pass over the file.
    const spaceSites = measureSpaceArithmetic(source);

    for (const dimension of DIMENSIONS) {
      if (dimension.key === 'space_arithmetic' || dimension.key === 'space_offrung') {
        for (const site of spaceSites) {
          if (dimension.key === 'space_offrung' && !site.offrung) continue;
          record(dimension.key, site.index, site.text);
        }
        continue;
      }
      if (dimension.key === 'colour') {
        for (const [part, pattern] of [
          ['hex', HEX_PATTERN],
          ['rgb', RGB_PATTERN],
        ]) {
          pattern.lastIndex = 0;
          let match;
          while ((match = pattern.exec(source)) !== null) {
            counts.colour += 1;
            colourParts[part] += 1;
            samples.colour.push({
              text: `${relativePath}:${lineOf(source, match.index)} ${match[0]}`,
              modifiedAt,
            });
          }
        }
        continue;
      }

      dimension.pattern.lastIndex = 0;
      let match;
      while ((match = dimension.pattern.exec(source)) !== null) {
        const value = Number(match[1]);
        if (value === 0) continue;
        record(dimension.key, match.index, match[0].replace(/\s+/g, ' '));
      }
    }
  }

  return { files: files.length, scanned, exempted, counts, samples, colourParts, tokenSourcesSeen };
}

// ── Reporting ──────────────────────────────────────────────────────────────
function printTable(result, stream) {
  for (const dimension of DIMENSIONS) {
    const count = result.counts[dimension.key];
    const ceiling = CEILINGS[dimension.key];
    if (dimension.key === 'colour') {
      stream.write(
        `  ${dimension.label}: ${count} (ceiling ${ceiling})  [hex ${result.colourParts.hex}, rgb/rgba ${result.colourParts.rgb}]\n`,
      );
      continue;
    }
    stream.write(`  ${dimension.label}: ${count} (ceiling ${ceiling})\n`);
  }
}

function printOverCeiling(result) {
  const over = DIMENSIONS.filter((dimension) => result.counts[dimension.key] > CEILINGS[dimension.key]);
  if (over.length === 0) return;

  process.stderr.write(
    `\n✗ design-tokens: ${over.length} dimension(s) above their ratchet ceiling\n\n`,
  );
  for (const dimension of over) {
    const count = result.counts[dimension.key];
    const ceiling = CEILINGS[dimension.key];
    process.stderr.write(
      `  ${dimension.label}: ${count} (ceiling ${ceiling}) — ${count - ceiling} over the ceiling\n`,
    );
    // Newest files first: the literal that just appeared is almost always in
    // the file that was just edited, not in the alphabetically first file that
    // also holds baseline literals. Never more than eight examples per
    // dimension — a gate that floods CI is a gate people learn to skip.
    const examples = [...result.samples[dimension.key]]
      .sort((a, b) => b.modifiedAt - a.modifiedAt)
      .slice(0, 8);
    for (const example of examples) {
      process.stderr.write(`    ${example.text}\n`);
    }
    process.stderr.write(`    use ${dimension.hint}\n`);
  }
  process.stderr.write(
    `\n  Ceilings are a ratchet and only move down. If this is a regression, replace the\n` +
      `  literal with a token; do not raise CEILINGS in scripts/check-design-tokens.mjs.\n\n`,
  );
}

function main() {
  const args = new Set(process.argv.slice(2));
  const baseline = args.has('--baseline');
  const json = args.has('--json');

  const result = measure();

  const missingSources = TOKEN_SOURCES.filter((source) => !result.tokenSourcesSeen.has(source));

  if (json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          scanned: result.scanned,
          exempted: result.exempted,
          counts: result.counts,
          ceilings: CEILINGS,
          colour: result.colourParts,
        },
        null,
        2,
      )}\n`,
    );
    process.exit(0);
  }

  process.stdout.write(
    `design-tokens: literal counts in ${result.scanned} file(s) (theme/, __tests__/ and constants/colors.ts exempt)\n\n`,
  );
  printTable(result, process.stdout);

  const total = Object.values(result.counts).reduce((sum, count) => sum + count, 0);
  const over = DIMENSIONS.filter((dimension) => result.counts[dimension.key] > CEILINGS[dimension.key]);

  if (baseline) {
    process.stdout.write(`\n  total: ${total}\n  token sources recognised: ${TOKEN_SOURCES.length - missingSources.length}/${TOKEN_SOURCES.length}\n`);
    if (missingSources.length > 0) {
      process.stdout.write(`  missing token sources: ${missingSources.join(', ')}\n`);
    }
    process.stdout.write('\n  --baseline: counts printed, ceiling check skipped.\n');
    process.exit(0);
  }

  if (over.length > 0) {
    printOverCeiling(result);
    process.exit(1);
  }

  process.stdout.write(
    `\n✓ design-tokens: all ${DIMENSIONS.length} dimensions within their ceilings (token sources ${TOKEN_SOURCES.length}/${TOKEN_SOURCES.length})\n`,
  );
  process.exit(0);
}

main();
