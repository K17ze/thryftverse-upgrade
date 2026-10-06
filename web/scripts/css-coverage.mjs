// css-coverage.mjs — does the built stylesheet contain every utility the
// component tree asks for?
//
// Why this exists. globals.css pins Tailwind's build boundary explicitly
// (`@import "tailwindcss" source(none)` + `@source "../"`) so the compiler
// reads the component tree and nothing else — no markdown, no scripts, no
// documentation. That made the stylesheet 8,843 bytes smaller, and the honest
// question afterwards is: did those bytes describe anything we render?
//
// The visual gate answers that indirectly (a dropped utility changes pixels).
// This answers it directly, from source: parse the components, collect the class
// tokens they actually apply, build the selector Tailwind would emit for each,
// and check that selector exists in the generated CSS. A token with no rule is
// either a scanner false positive or a class that silently does nothing in the
// browser — and the second case is exactly what a source boundary could
// introduce, so it gets listed even when the count is uncomfortable.
//
// Parsing goes through the TypeScript AST rather than a regex over file text,
// because comments are where prose lives and prose is not a class source: the
// docstring at scripts/anti-patterns.mjs:388 is what made the old auto
// detection compile a sentence into CSS.
//
// Limits, stated plainly: this proves a rule exists, not that it is visible,
// un-overridden or applied to the right element. Class names assembled from
// fragments are reported as UNRESOLVABLE rather than counted as passing. It is
// not a substitute for the visual gate or the a11y gate.
//
//   npm run build
//   node scripts/css-coverage.mjs [--report=../research/audit-views/css-coverage] [--strict]
//
// Exit codes: 2 — no built CSS in .next/static/css (run `npm run build`
// first); 1 — --strict and at least one applied class token has no rule in
// the generated CSS; 0 — otherwise. Without --strict the script reports
// missing tokens but still exits 0, so CI must pass the flag to enforce.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const srcDir = path.join(root, 'src');
const cssDir = path.join(root, '.next', 'static', 'css');
const outDir = path.resolve(
  process.argv.find((a) => a.startsWith('--report='))?.split('=')[1] ??
    path.join(root, '..', 'research', 'audit-views', 'css-coverage'),
);
const strict = process.argv.includes('--strict');

// Attribute and helper names the house uses to carry class lists. Anything the
// scanner reads has to be named like a class position, not just look like one.
const CLASS_ATTR = /^(class|className|class[A-Z]\w*|ring\w*|press\w*|rowClass|tileClass|chipClass|overlay\w*)$/;
const CLASS_HELPER = /^(cn|clsx|cx|combine|join|cls)$/;
// Local constants holding a shared grammar (`const rowClass = '…'`,
// `const inputCls = '…'`, `const CORNER_ACTION = '…'`). The convention is
// a class-carrier SUFFIX on any noun — matching the noun prefix instead
// swept hundreds of data variables (`const base`, `const rows`,
// `const activeTab`) into class positions and reported prose words like
// "Pre-bid could not be placed" as missing utilities.
const CLASS_VARIABLE = /^class[A-Za-z0-9]*$|^[a-z][A-Za-z0-9]*(?:Classes?|ClassNames?|Cls|Cn|Grammar|Styles?|Actions?|Rows?|Tiles?|Chips?)$|^[A-Z][A-Z0-9_]*(?:CLASS|GRAMMAR|ACTION|ROW|TILE|CHIP)[A-Z0-9_]*$/;

// Base-utility grammar — the segment after every `variant:` prefix. Leading
// `-` (negative utilities like `-mx-2`) and `.` inside rungs (`mt-1.5`,
// `max-w-107.5`) are real utility characters, not prose. Bracketed
// arbitrary values still resolve elsewhere, not through this check.
const TOKEN = /^-?[a-zA-Z][a-zA-Z0-9]*(?:-[a-zA-Z0-9.]+)*(?:\/[a-zA-Z0-9.\[\]()%#]+)?$/;
const NON_UTILITY = new Set([
  'sr-only', 'hidden', 'block', 'inline', 'inline-block', 'contents', 'static',
  'fixed', 'absolute', 'relative', 'sticky', 'default', 'return', 'string',
  'number', 'boolean', 'true', 'false', 'null', 'undefined',
  // CSS-wide keywords and color names that surface as fragments inside
  // arbitrary values (`[mask-image:linear-gradient(to_bottom,transparent,…)]`)
  // — never standalone utilities in this grammar.
  'transparent', 'current', 'currentcolor', 'inherit', 'initial', 'unset',
  'none', 'auto', 'black', 'white',
]);

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      out.push(...walk(full));
    } else if (/\.(tsx|jsx|ts)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      out.push(full);
    }
  }
  return out;
}

/** The selector Tailwind must emit for this class name — every character
    outside the ident set is escaped, matching the compiler's output for
    variants and arbitrary variant names (`hover:bg-x` → `.hover\:bg-x`,
    `[&_p]:mt-2` → `.\[\&_p\]\:mt-2`, `data-[state=open]:` → `\=` inside
    the bracket). */
function cssEscape(name) {
  const escaped = name.replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
  // An ident can't open with a digit — the compiler hex-escapes it with a
  // trailing space, so `2xl:grid-cols-3` emits `.\32 xl\:grid-cols-3`.
  const lead = name.match(/^-?\d/);
  if (lead) {
    const i = lead[0].length - 1;
    return `${i ? '-' : ''}\\${name.charCodeAt(i).toString(16)} ${escaped.slice(lead[0].length)}`;
  }
  return escaped;
}

/** Split `variant:variant:base` into leading variant segments and the base
    utility. ':' inside brackets doesn't split (`min-[400px]:`, `[&_p]:`,
    `group-[&_x]:` are single segments). Returns null when a leading segment
    is empty (`::`, trailing colon) — not a class token at all. */
function splitClassToken(token) {
  const segments = [];
  let depth = 0;
  let current = '';
  for (const ch of token) {
    if (ch === '[') depth += 1;
    else if (ch === ']') depth = Math.max(0, depth - 1);
    if (ch === ':' && depth === 0) {
      segments.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  const base = current;
  if (segments.some((s) => !s)) return null;
  return base;
}

const files = walk(srcDir);
const tokens = new Map(); // utility segment -> Set<relative file>
const unresolvable = new Map(); // `prefix*` -> Set<relative file>

function addToken(token, rel) {
  // The checkable name is the FULL class token — the emitted selector for a
  // variant-prefixed utility is the escaped whole (`.\sm\:hover\:bg-x`),
  // so stripping to the base would report variant-only usages as missing.
  // The base is what the utility grammar validates, so a prose fragment
  // like `aspect:video` still gets rejected by TOKEN.
  const utility = splitClassToken(token);
  if (utility === null || !TOKEN.test(utility)) return;
  if (utility.length < 2 || NON_UTILITY.has(utility)) return;
  if (!tokens.has(token)) tokens.set(token, new Set());
  tokens.get(token).add(rel);
}

function addLiteral(text, rel) {
  for (const raw of text.split(/[\s,`'"]+/)) {
    if (!raw) continue;
    // A `${}` hole means the name is assembled at runtime: report the prefix,
    // never pretend the rule was confirmed.
    if (/\$\{|\}\$/.test(raw) || raw.includes('*')) {
      const prefix = raw.replace(/\$\{[^}]*\}?/g, '').replace(/\}?\\\$\{/, '');
      const utility = splitClassToken(prefix) ?? '';
      if (utility.length >= 2) {
        const key = `${utility}*`;
        if (!unresolvable.has(key)) unresolvable.set(key, new Set());
        unresolvable.get(key).add(rel);
      }
      continue;
    }
    addToken(raw.replace(/^\\+|\\+$/g, ''), rel);
  }
}

function collectFromClassPosition(node, rel) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    addLiteral(node.text, rel);
    return;
  }
  if (ts.isTemplateExpression(node)) {
    addLiteral(node.head.text, rel);
    for (const span of node.templateSpans) addLiteral(span.text ?? '', rel);
    return;
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    collectFromClassPosition(node.left, rel);
    collectFromClassPosition(node.right, rel);
    return;
  }
  if (ts.isCallExpression(node)) {
    const callee = node.expression.getText();
    if (CLASS_HELPER.test(callee.split('.').pop() ?? '')) {
      for (const arg of node.arguments) collectFromClassPosition(arg, rel);
      return;
    }
  }
  // Ternaries and logical chains inside a class position.
  if (ts.isConditionalExpression(node)) {
    collectFromClassPosition(node.whenTrue, rel);
    collectFromClassPosition(node.whenFalse, rel);
    return;
  }
  if (ts.isLogicalBinOp?.(node) ?? false) {
    collectFromClassPosition(node.left, rel);
    collectFromClassPosition(node.right, rel);
  }
}

// Selectors authored inside component-local <style> blocks / style template
// literals (`.foo { … }`). A class defined there resolves at runtime even
// though it never reaches the Tailwind bundle — report it separately rather
// than as missing.
const localSelectors = new Set();

const sourceFiles = [];
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  if (text.length > 400_000) continue;
  const rel = path.relative(root, file).replace(/\\/g, '/');
  sourceFiles.push(rel);
  for (const m of text.matchAll(/\.([a-zA-Z][\w-]*)\s*\{/g)) localSelectors.add(m[1]);
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true,
    file.endsWith('.tsx') || file.endsWith('.jsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

  const visit = (node) => {
    if (ts.isJsxAttribute(node)) {
      const name = node.name.getText();
      if (CLASS_ATTR.test(name)) {
        const init = node.initializer;
        if (init) collectFromClassPosition(ts.isJsxExpression(init) && init.expression ? init.expression : init, rel);
      }
    }
    if ((ts.isPropertyAssignment(node) || ts.isJsxSpreadAttribute(node)) && CLASS_ATTR.test(node.getName?.() ?? '')) {
      collectFromClassPosition(node.initializer, rel);
    }
    if (ts.isVariableDeclaration(node) && node.initializer && CLASS_VARIABLE.test(node.name.getText())) {
      collectFromClassPosition(node.initializer, rel);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

const cssFiles = existsSync(cssDir)
  ? readdirSync(cssDir).filter((f) => f.endsWith('.css')).map((f) => path.join(cssDir, f))
  : [];
if (cssFiles.length === 0) {
  console.error('no built CSS in .next/static/css — run `npm run build` first');
  process.exit(2);
}
const css = cssFiles.map((f) => readFileSync(f, 'utf8')).join('\n');

const present = [];
const local = [];
const missing = [];
for (const [token, foundIn] of tokens) {
  if (css.includes(`.${cssEscape(token)}`)) present.push(token);
  else if (localSelectors.has(token)) local.push({ token, files: [...foundIn].slice(0, 3) });
  else missing.push({ token, files: [...foundIn].slice(0, 3) });
}
missing.sort((a, b) => a.token.localeCompare(b.token));
local.sort((a, b) => a.token.localeCompare(b.token));
const dyn = [...unresolvable.entries()].sort((a, b) => a[0].localeCompare(b[0]));

const report = {
  generatedAt: new Date().toISOString(),
  cssFiles: cssFiles.map((f) => path.relative(root, f).replace(/\\/g, '/')),
  cssBytes: css.length,
  sourceFiles: sourceFiles.length,
  tokensChecked: tokens.size,
  present: present.length,
  missingCount: missing.length,
  localCount: local.length,
  unresolvableCount: dyn.length,
  missing,
  local,
  unresolvable: dyn.map(([token, foundIn]) => ({ token, files: [...foundIn].slice(0, 3) })),
};

console.log(`built CSS: ${css.length} bytes from ${cssFiles.length} file(s) · ${sourceFiles.length} source files parsed`);
console.log(`class tokens the tree applies: ${tokens.size}`);
console.log(`  rule found:   ${present.length}`);
console.log(`  component-local <style> rule: ${local.length}`);
console.log(`  no rule found: ${missing.length}`);
console.log(`  assembled at runtime, not checkable: ${dyn.length}`);
if (local.length > 0) {
  console.log('\n── tokens resolved by a component-local <style> block ──');
  for (const item of local) console.log(`  ${item.token.padEnd(34)} ${item.files.join(', ')}`);
}
if (missing.length > 0) {
  console.log('\n── tokens with no rule in the generated CSS ──');
  for (const item of missing) console.log(`  ${item.token.padEnd(34)} ${item.files.join(', ')}`);
}
if (dyn.length > 0) {
  console.log('\n── names built from fragments (Tailwind only sees the literal prefix) ──');
  for (const [token, foundIn] of dyn.slice(0, 30)) {
    console.log(`  ${token.padEnd(34)} ${[...foundIn].slice(0, 2).join(', ')}`);
  }
  if (dyn.length > 30) console.log(`  … ${dyn.length - 30} more`);
}

mkdirSync(outDir, { recursive: true });
const jsonPath = path.join(outDir, 'css-coverage.json');
writeFileSync(jsonPath, JSON.stringify({ ...report, tokens: [...tokens.keys()].sort() }, null, 2));
console.log(`\nreport: ${path.relative(process.cwd(), jsonPath)}`);

if (strict && missing.length > 0) {
  console.error(`\ncss-coverage --strict: ${missing.length} applied class token(s) have no rule in the generated CSS`);
  process.exit(1);
}
