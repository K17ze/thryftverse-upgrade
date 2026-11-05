#!/usr/bin/env node
/**
 * Wave-34 closed-enum adoption — icon glyph ladder.
 *
 * The IconSize ladder (src/theme/iconTokens.ts) is the dominant grammar
 * (~1300 named uses). But many call sites still write the ladder's own
 * numbers from memory — `size={18}` is IconSize.compact; `size={24}` is
 * IconSize.lg. A surface that writes the number cannot be re-tuned with
 * the ladder and cannot be audited against it (the same failure the aspect
 * and thumb enums closed).
 *
 * Scope, deliberately narrow: JSX `size={N}` attributes on elements whose
 * opening tag matches an Icon component (<AppIcon, <AgentIcon, ...). Non-
 * icon components with size props are NOT touched — an icon token on a dot
 * or badge would be a lie. Off-ladder values (13, 15, 21, 17, 30, 44, 48...)
 * are counted and reported, never rewritten: those are decisions, not swaps.
 *
 * Run with DRY=1 to only report.
 */
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import path from 'node:path';

const LADDER = {
  12: 'micro', 14: 'xs', 16: 'sm', 18: 'compact', 20: 'md', 22: 'standard',
  24: 'lg', 28: 'xl', 32: 'hero', 40: 'xxl', 48: 'display',
  // Consolidations, wave-34 (recorded in the wave report): 13pt and 15pt
  // were 1pt false-rungs with no evidence anywhere in the reference set —
  // no reference table carries a 13pt glyph — and Depop's own layout census
  // (DEP-066) shows 14 as its mode glyph/text size, 16 third. The ladder's
  // published roles already describe these call sites exactly: xs is
  // "compact chip icons, table metadata", sm is "compact list badges".
  13: 'xs', 15: 'sm',
};
const ICON_TAG = /<[A-Za-z]*Icon[\s>]/;
const SIZE_ATTR = /size=\{(\d{1,3})\}/g;
const DRY = process.env.DRY === '1';
const ROOTS = ['src/components', 'src/screens'];

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.name.endsWith('.tsx')) yield full;
  }
}

let filesTouched = 0;
let swaps = 0;
const offLadder = new Map();

for (const root of ROOTS) {
  for (const file of walk(root)) {
    const src = readFileSync(file, 'utf8');
    if (!ICON_TAG.test(src)) continue;
    const lines = src.split('\n');
    let changed = false;
    for (let i = 0; i < lines.length; i++) {
      const m = SIZE_ATTR.exec(lines[i]);
      if (!m) { SIZE_ATTR.lastIndex = 0; continue; }
      SIZE_ATTR.lastIndex = 0;
      const value = Number(m[1]);
      // Attribute must belong to an Icon element: search back to the tag
      // opening, forward for the closing '>'.
      let start = i;
      while (start >= 0 && !ICON_TAG.test(lines[start]) && !lines[start].includes('/>')) start--;
      if (start < 0 || !ICON_TAG.test(lines[start])) {
        const key = String(value);
        offLadder.set(key, (offLadder.get(key) ?? 0) + 1);
        continue;
      }
      const member = LADDER[value];
      if (!member) {
        const key = String(value);
        offLadder.set(key, (offLadder.get(key) ?? 0) + 1);
        continue;
      }
      if (lines[i].includes(`IconSize.${member}`)) continue; // already named
      lines[i] = lines[i].replace(m[0], `size={IconSize.${member}}`);
      changed = true;
      swaps++;
    }
    if (!changed) continue;
    filesTouched++;
    if (DRY) continue;
    let out = lines.join('\n');
    if (!out.includes('IconSize')) throw new Error(`swap without import? ${file}`);
    if (!/import \{[^}]*IconSize[^}]*\} from/.test(out)) {
      // Insert the import after the last top-level import line.
      const rel = path.relative(path.dirname(file), 'src/theme/iconTokens').replace(/\\/g, '/');
      let lastImport = -1;
      for (let i = 0; i < out.split('\n').length; i++) {
        if (/^import /.test(out.split('\n')[i])) lastImport = i;
      }
      if (lastImport < 0) throw new Error(`no import anchor in ${file}`);
      const lines2 = out.split('\n');
      lines2.splice(lastImport + 1, 0, `import { IconSize } from '${rel}';`);
      out = lines2.join('\n');
    }
    writeFileSync(file, out);
  }
}

console.log(`${DRY ? 'DRY' : 'APPLIED'}: ${swaps} swaps across ${filesTouched} files`);
const off = [...offLadder.entries()].sort((a, b) => Number(a[0]) - Number(b[0]));
console.log(`off-ladder size attrs inside Icon elements: ${off.reduce((s, [, c]) => s + c, 0)}`);
for (const [v, c] of off) console.log(`  size={${v}}: ${c} sites`);
