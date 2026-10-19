#!/usr/bin/env node
/**
 * Import-usage checker — a codemod safety gate.
 *
 * Why this exists: the detail-surface primitive migration (hand-drawn rows ->
 * AppIcon / Space / Control / IconSize) ran as a sweep, and a sweep can delete
 * an import line while the identifiers are still referenced in the file body —
 * in type annotations (`keyof typeof Ionicons.glyphMap`) and in JSX
 * (`<AppIcon size={IconSize.lg}>`). The file then no longer compiles, and
 * every downstream check — typecheck, jest, expo start — fails on the same
 * names, which is indistinguishable from "nothing works".
 *
 * Rule: every guarded identifier referenced in code must be imported in that
 * file or declared locally. No heuristics about intent — pure usage lookup.
 *
 * Run: node scripts/check-import-usage.mjs [--json]
 * Exit: 0 when clean, 1 on any missing import.
 */

import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative, resolve, extname } from 'path';

const ROOT = resolve(import.meta.dirname, '..');
const SRC = join(ROOT, 'src');

const EXT = new Set(['.ts', '.tsx']);
const EXCLUDE_DIRS = new Set(['node_modules', '__mocks__']);

// Identifiers that only exist once imported. This is the primitive surface the
// detail-screen migration touched, plus the core names a codemod tends to cut.
const GUARDED = [
  'AppIcon', 'AppIconButton', 'AppGlyph', 'CreatorGlyph', 'HouseGlyphs',
  'Control', 'Space', 'PressScale', 'HitSlop', 'GlyphShadow', 'Motion', 'Radius',
  'IconSize', 'IconGrammar', 'TypographyV2', 'FontFamily',
  'Ionicons', 'Reanimated', 'Animated', 'React',
  'Pressable', 'View', 'Text', 'Image', 'StyleSheet', 'ScrollView', 'FlatList',
  'SectionList', 'ActivityIndicator', 'Modal', 'Linking', 'Platform', 'Dimensions',
  'useAppTheme', 'useReducedMotion', 'useSafeAreaInsets',
  'useState', 'useEffect', 'useCallback', 'useMemo', 'useRef',
];

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (EXCLUDE_DIRS.has(entry.name)) continue;
      yield* walk(join(dir, entry.name));
    } else if (EXT.has(extname(entry.name))) {
      yield join(dir, entry.name);
    }
  }
}

// Drop comments and string literals so usage checks only see code.
// Docblocks name these identifiers all the time ("a `hitSlop` on a row…").
function codeOnly(src) {
  // Blank out comment/string text, but keep every newline and column so a
  // reported line number still names the real line.
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  return src
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + blank(m.slice(p1.length)))
    .replace(/`(?:[^`\\]|\\.)*`/gs, blank)
    .replace(/'(?:[^'\\\n]|\\.)*'/g, blank)
    .replace(/"(?:[^"\\\n]|\\.)*"/g, blank);
}

// Everything the file actually brings in scope from its import statements.
function importedNames(src) {
  const names = new Set();
  // A statement begins at a line start. Docblocks contain the word "import"
  // ("update the import and the hook body…"); a search that isn't anchored
  // starts inside prose and swallows the real import statement.
  const importRe = /^[ \t]*import\b([\s\S]*?)\s+from\s*['"][^'"]+['"]/gm;
  let m;
  while ((m = importRe.exec(src)) !== null) {
    const clause = m[1];
    const ns = clause.match(/\*\s*as\s+([A-Za-z_$][\w$]*)/);
    if (ns) names.add(ns[1]);
    const braces = clause.match(/\{([\s\S]*?)\}/);
    if (braces) {
      for (const part of braces[1].split(',')) {
        const spec = part.trim();
        if (!spec) continue;
        const as = spec.match(/\bas\s+([A-Za-z_$][\w$]*)\s*$/);
        if (as) { names.add(as[1]); continue; }
        const name = spec.replace(/^type\s+/, '').match(/^([A-Za-z_$][\w$]*)/);
        if (name) names.add(name[1]);
      }
    }
    const head = clause.match(/^\s*([A-Za-z_$][\w$]*)/);
    if (head) names.add(head[1]);
  }
  // Dynamic imports put names in scope too: `const { Linking } = await import('react-native')`.
  const dyn = /(?:const|let|var)\s+\{([^}]*)\}\s*=\s*(?:await\s+)?import\(/g;
  let d;
  while ((d = dyn.exec(src)) !== null) {
    for (const part of d[1].split(',')) {
      const name = part.trim().match(/([A-Za-z_$][\w$]*)\s*(?:as\s+([A-Za-z_$][\w$]*))?$/);
      if (name) names.add(name[2] || name[1]);
    }
  }
  const dynDefault = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?import\(/g;
  while ((d = dynDefault.exec(src)) !== null) names.add(d[1]);
  return names;
}

function declaredLocally(code, name) {
  const re = new RegExp(`\\b(?:const|let|var|function|class|interface|type)\\s+${name}\\b`);
  return re.test(code);
}

function usageSites(code, name) {
  const sites = [];
  // A leading '.' means the name is reached through another object (React.useMemo,
  // colors.textPrimary) — that reference belongs to the receiver, not to this name.
  const patterns = [
    new RegExp(`(?<![.\\w$])${name}\\.`),           // member access: Control.row, Ionicons.glyphMap
    new RegExp(`</?${name}(?=[\\s/>])`),            // JSX element: <AppIcon …>
    new RegExp(`(?<![.\\w$])${name}\\(`, 'g'),      // call: useState(
  ];
  const lines = code.split('\n');
  for (let i = 0; i < lines.length; i++) {
    for (const re of patterns) {
      re.lastIndex = 0;
      if (re.test(lines[i])) { sites.push(i + 1); break; }
    }
  }
  return sites;
}

const findings = [];
for (const file of walk(SRC)) {
  const src = readFileSync(file, 'utf8');
  const code = codeOnly(src);
  const imported = importedNames(src);
  const missing = new Map();
  for (const sym of GUARDED) {
    if (imported.has(sym)) continue;
    if (declaredLocally(code, sym)) continue;
    const sites = usageSites(code, sym);
    if (sites.length) missing.set(sym, sites.slice(0, 5));
  }
  if (missing.size) {
    findings.push({ file: relative(ROOT, file).replace(/\\/g, '/'), missing: [...missing.entries()] });
  }
}

const asJson = process.argv.includes('--json');
if (asJson) {
  console.log(JSON.stringify(findings, null, 2));
} else if (!findings.length) {
  console.log('import-usage: clean — every guarded identifier is imported where it is used.');
} else {
  console.log(`import-usage: ${findings.length} file(s) reference identifiers they do not import:\n`);
  for (const f of findings) {
    console.log(`  ${f.file}`);
    for (const [sym, lines] of f.missing) {
      console.log(`    ${sym} — used at line${lines.length > 1 ? 's' : ''} ${lines.join(', ')}`);
    }
    console.log('');
  }
}
process.exit(findings.length ? 1 : 0);
