#!/usr/bin/env node
/**
 * Equal-value alias codemod for `Space` arithmetic (Wave-33-A).
 *
 * ── Why (evidence) ─────────────────────────────────────────────────────────
 *   EBAY-002 (.flagship/references/evidence/ebay-2026-11-01.md): eBay's
 *   CoreDimensions ships five named steps and expresses every larger value as a
 *   *named multiple* of a step (x100×2 = x200) rather than re-deriving it at the
 *   call site. Its recommendation (ebay-2026-11-01.md §Recommendations 1) is
 *   "name the composites; kill call-site arithmetic".
 *   DEP-059 / DEP-060 (.flagship/references/evidence/depop-2026-11-01.md):
 *   Depop runs two parallel spacing scales in one build — 326 layouts on
 *   `@dimen/space_*`, 150 on `@dimen/keyline*`, 102 on both, and the newer
 *   family is 1 dp granular (space_5/7/9/11/14/18/22/26…). That is the drift
 *   this codemod prevents: a value that already has a rung name must be written
 *   by its name, or the codebase grows a second, unnamed scale one nudge at a
 *   time.
 *   Fresh census: .flagship/rea-20261101/app-map.md §3 — 1,157 of 1,852
 *   `Space.<rung> <op> …` sites produce a value that already has a name.
 *
 * ── What it does ───────────────────────────────────────────────────────────
 * Replaces ONLY expressions whose numeric result is PROVABLY equal to an
 * existing named rung of `Space` (rung names and values are read live from
 * `src/theme/designTokens.ts`, never hard-coded, so the codemod cannot invent a
 * rung or chase a moved value). Every replacement is value-identical: zero
 * visual change by construction.
 *
 * A pattern is applied only when all of these hold:
 *   1. the left operand is a published `Space` rung name;
 *   2. the right operand is a numeric literal (nested `Space.a + Space.b`
 *      compositions are composition idiom and are left alone);
 *   3. the arithmetic resolves to exactly the value of an existing rung;
 *   4. the pattern's measured frequency across the applied scope is
 *      >= MIN_PATTERN_COUNT (10): a one-off nudge is a decision, not an alias;
 *   5. the site sits in code, not in a comment or a string literal;
 *   6. the surrounding operators cannot regroup the expression, i.e. replacing
 *      the matched pair changes the evaluated value (`2 * Space.sm + 2`,
 *      `Space.sm + 2 * 3`, `-Space.sm - 2`). Such sites are reported with the
 *      operator that made them unsafe, never rewritten.
 *
 * ── Scope ──────────────────────────────────────────────────────────────────
 * `src/**.ts(x)` INCLUDING test files (a test that encodes the same arithmetic
 * keeps the same number). Excluded, deliberately:
 *   - `src/theme/**` — the token layer. It defines the rungs and the computed
 *     helpers (`Space.md * 2` inside the theme is the definition, not a call
 *     site), and this wave must not touch it.
 *   - `*.generated.*` — generated artifacts are rewritten by their generator.
 *
 * ── Usage ──────────────────────────────────────────────────────────────────
 *   node scripts/codemod-space-aliases.mjs             # dry-run (default): measure, print the
 *                                                    # candidate table + file list, write nothing
 *   node scripts/codemod-space-aliases.mjs --apply  # rewrite the files in place
 *   node scripts/codemod-space-aliases.mjs --sites  # also print every site (file:line before -> after)
 *   node scripts/codemod-space-aliases.mjs --debug-mask # per-file raw-vs-masked site census (self-check)
 *   node scripts/codemod-space-aliases.mjs --json   # machine-readable counts
 *
 * Dependency-free, idempotent (a second run finds nothing left to change),
 * Windows/PowerShell-safe.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SRC = join(ROOT, 'src');
const THEME_FILE = join(SRC, 'theme', 'designTokens.ts');

const SCAN_EXTENSIONS = new Set(['.ts', '.tsx']);
const EXCLUDE_DIRS = new Set(['__mocks__', 'node_modules', 'coverage', 'dist']);
/** The token layer: it publishes the rungs and its own computed helpers. */
const EXEMPT_DIRS = ['theme/'];
const GENERATED = /[.]generated[.]/;

/**
 * A pattern must recur at least this often before it gets an alias applied.
 * `--min-count <n>` overrides it for a deliberate burn-down pass: the equal-value
 * guarantee (rule 3) and the regrouping guard (rule 6) are unchanged, so a lower
 * threshold only widens which recurring patterns qualify — it never weakens what
 * a rewrite is allowed to mean. A one-off nudge stays a decision, not an alias.
 */
const argv = process.argv.slice(2);
const minCountFlag = argv.indexOf('--min-count');
const MIN_PATTERN_COUNT = (() => {
  if (minCountFlag < 0) return 10;
  const value = Number(argv[minCountFlag + 1]);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error('codemod-space-aliases: --min-count needs a positive integer');
  }
  return value;
})();

const args = new Set(argv);
const APPLY = args.has('--apply');
const SHOW_SITES = args.has('--sites');
const AS_JSON = args.has('--json');
const DEBUG_MASK = args.has('--debug-mask');

// ── 1. Read the published scale from the token layer ───────────────────────
function stripCommentsForParsing(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, ' '))
    .join('\n');
}

function readSpaceRungs() {
  const themeSource = stripCommentsForParsing(readFileSync(THEME_FILE, 'utf8'));
  const block = /export const Space = \{([\s\S]*?)\} as const;/.exec(themeSource);
  if (!block) {
    throw new Error('codemod-space-aliases: the Space scale could not be read from theme/designTokens.ts');
  }
  const rungs = new Map();
  for (const match of block[1].matchAll(/^\s*([A-Za-z]\w*)\s*:\s*(\d+(?:\.\d+)?)/gm)) {
    rungs.set(match[1], Number(match[2]));
  }
  if (rungs.size < 8) {
    throw new Error(`codemod-space-aliases: only ${rungs.size} Space rungs parsed from the token layer`);
  }
  const byValue = new Map();
  for (const [name, value] of rungs) {
    if (byValue.has(value)) {
      throw new Error(`codemod-space-aliases: two rungs publish ${value} (${byValue.get(value)} and ${name})`);
    }
    byValue.set(value, name);
  }
  return { rungs, byValue };
}

const { rungs: RUNGS, byValue: RUNG_BY_VALUE } = readSpaceRungs();

// ── 2. File walking (same shape as scripts/check-design-tokens.mjs) ─────────
const walk = (dir, files = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!EXCLUDE_DIRS.has(entry.name)) walk(full, files);
      continue;
    }
    if (!SCAN_EXTENSIONS.has(extname(entry.name))) continue;
    if (GENERATED.test(entry.name)) continue;
    files.push(full);
  }
  return files;
};

const toPosix = (filePath) => relative(SRC, filePath).split(sep).join('/');
const isExempt = (relativePath) => EXEMPT_DIRS.some((prefix) => relativePath.startsWith(prefix));

// ── 3. Mask non-code so comments and strings are never rewritten ───────────
// A quote only opens a string where a string can start, so the apostrophe in
// JSX prose ("Don't") does not blank the rest of the file. Blanking keeps the
// length identical, so match indices map back onto the original source.
const startsString = (source, index) => {
  if (index === 0) return true;
  const previous = source[index - 1];
  return !/[\w$)\]'"`]/.test(previous);
};

function maskNonCode(source) {
  const chars = source.split('');
  const length = source.length;
  const blank = (from, to) => {
    for (let k = Math.max(0, from); k < Math.min(to, length); k += 1) {
      if (chars[k] !== '\n') chars[k] = ' ';
    }
  };

  // Stack frames for template literals. `template-text` is prose inside a
  // template (not code); `template-expr` is the inside of `${ … }`, which IS
  // code and may itself open strings, comments and nested templates.
  const stack = [];
  let index = 0;

  while (index < length) {
    const char = source[index];
    const next = source[index + 1];
    const top = stack.at(-1);
    const inTemplateText = top?.kind === 'template-text';

    if (!inTemplateText && char === '/' && next === '/') {
      const start = index;
      while (index < length && source[index] !== '\n') index += 1;
      blank(start, index);
      continue;
    }

    if (!inTemplateText && char === '/' && next === '*') {
      const start = index;
      index += 2;
      while (index < length && !(source[index] === '*' && source[index + 1] === '/')) index += 1;
      index = Math.min(length, index + 2);
      blank(start, index);
      continue;
    }

    if (!inTemplateText && (char === "'" || char === '"') && startsString(source, index)) {
      const quote = char;
      const contentStart = index + 1;
      index += 1;
      while (index < length) {
        const inner = source[index];
        if (inner === '\\') {
          index += 2;
          continue;
        }
        index += 1;
        if (inner === quote || inner === '\n') break;
      }
      blank(contentStart, index - 1);
      continue;
    }

    if (char === '`') {
      if (inTemplateText) {
        blank(top.start, index); // the remaining text of the template body
        stack.pop();
        index += 1;
        continue;
      }
      stack.push({ kind: 'template-text', start: index + 1 });
      index += 1;
      continue;
    }

    if (inTemplateText) {
      if (char === '\\') {
        index += 2;
        continue;
      }
      if (char === '$' && next === '{') {
        blank(top.start, index); // blank the template text up to the hole
        top.kind = 'template-expr';
        top.depth = 1;
        top.start = index + 2;
        index += 2;
        continue;
      }
      index += 1;
      continue;
    }

    if (top?.kind === 'template-expr') {
      if (char === '{') {
        top.depth += 1;
        index += 1;
        continue;
      }
      if (char === '}') {
        top.depth -= 1;
        if (top.depth === 0) {
          top.kind = 'template-text';
          top.start = index + 1;
        }
        index += 1;
        continue;
      }
    }

    index += 1;
  }

  // A template body still open at end of file is still not code.
  for (const frame of stack) {
    if (frame.kind === 'template-text') blank(frame.start, length);
  }
  return chars.join('');
}

// ── 4. The expression shape (same as .flagship/rea-20261101/scratch/composites.mjs) ──
const SPACE_EXPR = /Space\.([A-Za-z]\w*)\s*([*+\-/])\s*(\d+(?:\.\d+)?|[A-Za-z]\w*(?:\.\w+)*)/g;

const evaluate = (left, operator, right) => {
  const a = RUNGS.get(left);
  let b;
  if (/^\d/.test(right)) b = Number(right);
  else if (right.startsWith('Space.')) b = RUNGS.get(right.slice('Space.'.length));
  else b = undefined;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return { a, b, value: undefined };
  let value;
  if (operator === '+') value = a + b;
  else if (operator === '-') value = a - b;
  else if (operator === '*') value = a * b;
  else if (operator === '/' && b !== 0) value = a / b;
  return { a, b, value };
};

/**
 * Operator-regrouping guard. `Space.sm + 2` is only 10 when the `+` really is
 * the operator that binds the pair. Three shapes break that, and each one is
 * rejected rather than rewritten:
 *
 *   `Space.sm + 2 * 3`   higher-precedence operator on the right: the value is
 *                        8 + 6 = 14, not 10, and `*`/`/`/`%`/`**` all bind
 *                        tighter than `+`/`-`.
 *   `2 * Space.sm + 2`   higher-precedence operator on the left: the pair is
 *                        (2·8) + 2 = 18.
 *   `-Space.sm - 2` and
 *   `width - Space.sm - 2`  a minus on the left, unary or binary: the left
 *                        operand of `- 2` is `-Space.sm`, not `Space.sm`, so
 *                        (-8) - 2 = -10 while `-Space.xsSm` would be -6.
 *
 * What is safe and therefore allowed: a `+` on the left (addition associates,
 * `x + (a + b)` = `(x + a) + b`); any operator on the right of a `*`, `/` or
 * `%` site (multiplication and division associate left to right, so
 * `(a · b) / c` and `Space.xl / c` agree); a unary minus on the left of a `*`
 * or `/` site (`(-a) · b` = `-(a · b)`). `**` is the exception: it is
 * right-associative and binds tighter than everything here, so it is unsafe on
 * either side.
 */
const contextAt = (masked, from, step, take = 2) => {
  let out = '';
  let index = from;
  while (index >= 0 && index < masked.length && out.length < take) {
    const char = masked[index];
    if (!/\s/.test(char)) out = step < 0 ? char + out : out + char;
    index += step;
  }
  return out;
};

const regroupingRisk = (masked, start, end, operator) => {
  const before = contextAt(masked, start - 1, -1);
  const after = contextAt(masked, end, +1);
  const additive = operator === '+' || operator === '-';

  if (before.endsWith('**')) return `preceded by "**"`;
  if (additive) {
    const last = before.slice(-1);
    if (last === '-' || last === '*' || last === '/' || last === '%') return `preceded by "${last}"`;
  }

  if (after.startsWith('**')) return `followed by "**"`;
  if (additive) {
    const first = after.slice(0, 1);
    if (first === '*' || first === '/' || first === '%') return `followed by "${first}"`;
  }

  return null;
};

const lineOf = (source, index) => source.slice(0, index).split('\n').length;
const snippet = (source, index) => {
  const lineStart = source.lastIndexOf('\n', index - 1) + 1;
  let lineEnd = source.indexOf('\n', index);
  if (lineEnd === -1) lineEnd = source.length;
  return source.slice(lineStart, lineEnd).trim().slice(0, 140);
};

// ── 5. Pass 1: measure every site ──────────────────────────────────────────
const files = walk(SRC);
const patterns = new Map(); // key -> { key, count, value, target, accepted, rejectedReason, sites: [] }
let sitesInNonCode = 0;
let sitesInTokenLayer = 0;
const maskDeltas = []; // --debug-mask: files where masking hides sites the raw text shows

for (const file of files) {
  const relativePath = toPosix(file);
  if (isExempt(relativePath)) {
    // Counted for the report only: the token layer's own arithmetic is the
    // definition of the scale, and it is never rewritten.
    const exemptSource = readFileSync(file, 'utf8');
    SPACE_EXPR.lastIndex = 0;
    let exemptMatch;
    while ((exemptMatch = SPACE_EXPR.exec(exemptSource)) !== null) sitesInTokenLayer += 1;
    continue;
  }

  const source = readFileSync(file, 'utf8');
  const masked = maskNonCode(source);
  SPACE_EXPR.lastIndex = 0;

  // --debug-mask: compare raw sites with masked sites for this file, so a mask
  // that blanks too much is visible instead of silently shrinking the census.
  let rawSites = 0;
  if (DEBUG_MASK) {
    SPACE_EXPR.lastIndex = 0;
    let rawMatch;
    while ((rawMatch = SPACE_EXPR.exec(source)) !== null) rawSites += 1;
    SPACE_EXPR.lastIndex = 0;
  }
  let maskedSites = 0;

  let match;
  while ((match = SPACE_EXPR.exec(masked)) !== null) {
    const [text, left, operator, right] = match;
    const start = match.index;
    const end = start + text.length;

    // The match must exist in the real source too (masking may have blanked it).
    if (source.slice(start, end) !== text) {
      sitesInNonCode += 1;
      // Keep scanning past the blanked region.
      continue;
    }

    const { a, b, value } = evaluate(left, operator, right);
    const risk = regroupingRisk(masked, start, end, operator);
    const numericOperand = /^\d/.test(right);
    const key = `Space.${left} ${operator} ${right}`;
    maskedSites += 1;

    let entry = patterns.get(key);
    if (!entry) {
      entry = {
        key,
        left,
        operator,
        right,
        leftValue: a,
        rightValue: b,
        count: 0,
        value,
        target: numericOperand && value !== undefined ? RUNG_BY_VALUE.get(value) : undefined,
        sites: [],
      };
      patterns.set(key, entry);
    }
    entry.count += 1;
    entry.sites.push({ file: relativePath, line: lineOf(masked, start), start, end, risk, text: snippet(source, start) });
  }

  if (DEBUG_MASK && rawSites !== maskedSites) maskDeltas.push({ file: relativePath, rawSites, maskedSites });
}

// ── 6. Decide which patterns qualify ───────────────────────────────────────
const candidates = [...patterns.values()].sort((x, y) => y.count - x.count);

for (const candidate of candidates) {
  const reasons = [];
  if (!Number.isFinite(candidate.leftValue)) reasons.push('left operand is not a published Space rung');
  if (!/^\d/.test(candidate.right)) reasons.push('right operand is not a numeric literal (composition idiom, left alone)');
  else if (!Number.isFinite(candidate.value)) reasons.push('result is not statically resolvable');
  else if (candidate.value !== Math.round(candidate.value)) reasons.push(`result ${candidate.value} is not a whole spacing step`);
  else if (!candidate.target) reasons.push(`result ${candidate.value} names no existing rung (offrung — needs a decision, not an alias)`);
  else if (candidate.count < MIN_PATTERN_COUNT) {
    reasons.push(
      `result ${candidate.value} = Space.${candidate.target}, but the pattern only recurs ${candidate.count}× (< ${MIN_PATTERN_COUNT})`,
    );
  }
  candidate.rejectedReason = reasons[0] ?? null;
  candidate.accepted = candidate.rejectedReason === null && Boolean(candidate.target);
}

// ── 7. Pass 2: rewrite ─────────────────────────────────────────────────────
const byFile = new Map();
for (const candidate of candidates) {
  if (!candidate.accepted) continue;
  for (const site of candidate.sites) {
    if (site.risk) continue;
    let entry = byFile.get(site.file);
    if (!entry) {
      entry = { path: join(SRC, site.file), source: readFileSync(join(SRC, site.file), 'utf8'), edits: [] };
      byFile.set(site.file, entry);
    }
    entry.edits.push({ start: site.start, end: site.end, replacement: `Space.${candidate.target}`, key: candidate.key });
  }
}

const changed = [];
const siteLog = [];
for (const [relativePath, entry] of byFile) {
  // Apply from the end so earlier indices stay valid.
  entry.edits.sort((a, b) => b.start - a.start);
  let next = entry.source;
  for (const edit of entry.edits) {
    next = next.slice(0, edit.start) + edit.replacement + next.slice(edit.end);
    siteLog.push({
      file: relativePath,
      line: lineOf(entry.source, edit.start),
      from: edit.key,
      to: edit.replacement,
      text: snippet(entry.source, edit.start),
    });
  }
  if (next !== entry.source) {
    changed.push({ file: relativePath, edits: entry.edits.length });
    if (APPLY) writeFileSync(entry.path, next, 'utf8');
  }
}

// ── 8. Report ──────────────────────────────────────────────────────────────
const acceptedList = candidates.filter((c) => c.accepted);
const appliedCount = acceptedList.reduce((sum, c) => {
  return sum + c.sites.filter((s) => !s.risk).length;
}, 0);
const guardSkips = acceptedList.reduce((sum, c) => sum + c.sites.filter((s) => s.risk).length, 0);
const allSites = candidates.reduce((sum, c) => sum + c.count, 0);

if (AS_JSON) {
  process.stdout.write(
    `${JSON.stringify(
      {
        apply: APPLY,
        scannedFiles: files.length,
        minPatternCount: MIN_PATTERN_COUNT,
        rungs: Object.fromEntries(RUNGS),
        totalSitesMeasured: allSites,
        sitesInCommentsOrStrings: sitesInNonCode,
        sitesInTokenLayerExcluded: sitesInTokenLayer,
        appliedReplacements: appliedCount,
        skippedByRegroupingGuard: guardSkips,
        filesChanged: changed.length,
        patterns: candidates.map((c) => ({
          pattern: c.key,
          count: c.count,
          result: c.value,
          target: c.target ?? null,
          accepted: c.accepted,
          rejectedReason: c.rejectedReason,
          files: [...new Set(c.sites.map((s) => s.file))].length,
        })),
      },
      null,
      2,
    )}\n`,
  );
  process.exit(0);
}

const pad = (n) => String(n).padStart(5);
process.stdout.write(
  `codemod-space-aliases: ${APPLY ? 'APPLY' : 'dry-run'} over ${files.length} file(s) in src/ ` +
    `(theme/ and *.generated.* excluded, tests included)\n`,
);
process.stdout.write(
  `Space rungs read from theme/designTokens.ts: ${[...RUNGS.entries()].map(([k, v]) => `${k}=${v}`).join(' ')}\n\n`,
);
process.stdout.write(`Candidate patterns (${candidates.length}) — only accepted rows are rewritten:\n\n`);
process.stdout.write(`  ${'count'.padStart(5)}  pattern                              result  target / reason\n`);
for (const c of candidates) {
  const flag = c.accepted ? 'APPLY' : 'skip ';
  process.stdout.write(
    `  ${pad(c.count)}  ${flag}  ${c.key.padEnd(28)} ${String(c.value ?? 'n/a').padStart(6)}  ` +
      `${c.accepted ? `-> Space.${c.target}` : c.rejectedReason}\n`,
  );
}

const fileCounts = new Map();
for (const candidate of acceptedList) {
  for (const site of candidate.sites) {
    if (site.risk) continue;
    fileCounts.set(site.file, (fileCounts.get(site.file) || 0) + 1);
  }
}

process.stdout.write(
  `\nAccepted patterns: ${acceptedList.length}  (${acceptedList
    .filter((c) => c.count >= MIN_PATTERN_COUNT)
    .map((c) => `${c.key}=${c.count}`)
    .join(', ')})\n`,
);
process.stdout.write(`Sites measured across all patterns: ${allSites}\n`);
process.stdout.write(`Sites inside comments/strings (not code): ${sitesInNonCode}\n`);
process.stdout.write(`Sites inside the exempt token layer (not rewritten): ${sitesInTokenLayer}\n`);
process.stdout.write(`Sites skipped by the operator-regrouping guard: ${guardSkips}\n`);
if (guardSkips > 0) {
  process.stdout.write('  (reported, not rewritten — the value of these sites is not the pattern value):\n');
  for (const candidate of acceptedList) {
    for (const site of candidate.sites) {
      if (!site.risk) continue;
      process.stdout.write(
        `    ${site.file}:${site.line}  ${candidate.key} (${site.risk})  ${site.text}\n`,
      );
    }
  }
}
if (DEBUG_MASK) {
  process.stdout.write(`\n--debug-mask: files where masked sites < raw sites (${maskDeltas.length}):\n`);
  for (const delta of maskDeltas.sort((a, b) => (b.rawSites - b.maskedSites) - (a.rawSites - a.maskedSites)).slice(0, 25)) {
    process.stdout.write(`  raw ${String(delta.rawSites).padStart(4)}  masked ${String(delta.maskedSites).padStart(4)}  ${delta.file}\n`);
  }
}
process.stdout.write(
  `${APPLY ? 'Files rewritten' : 'Files that would change'}: ${changed.length}  ` +
    `(replacements ${appliedCount})\n`,
);
for (const [file, count] of [...fileCounts.entries()].sort((a, b) => b[1] - a[1])) {
  process.stdout.write(`  ${String(count).padStart(4)}  ${file}\n`);
}

if (SHOW_SITES) {
  process.stdout.write('\nSites:\n');
  for (const site of siteLog.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)) {
    process.stdout.write(`  ${site.file}:${site.line}  ${site.from} -> ${site.to}   ${site.text}\n`);
  }
}

process.stdout.write(
  `\n${APPLY ? 'Applied.' : 'Dry-run: nothing written. Re-run with --apply.'} ` +
    `Re-run it again after a burn-down; it is idempotent.\n`,
);
process.exit(0);
