#!/usr/bin/env node
/**
 * Wave-34 item 10 (2026-11-04) — aspect enum adoption codemod.
 *
 * VNT-037 (2026-11-01 Vinted pass): aspect control is an enum, not a ratio
 * string — `VintedAspectRatioLayout` reads its attr into an `AspectRatio`
 * enum, and the layouts only ever write three permitted values. This app
 * publishes the same kind of enum (`AspectRatio` in theme/designTokens.ts)
 * but 17 style sites across components/ and screens/ wrote the same numbers
 * from memory: `1`, `3 / 4`, `4 / 3`, `16 / 9`, `9 / 16`, `0.75`, `0.8`.
 *
 * This codemod swaps every literal that is EXACTLY a published enum value
 * for the enum member name — a byte-value-identical rewrite, no visual
 * change. Ad-hoc literals that match no published value (1.2, 1.45, 1.04,
 * 0.85, 16/10) are deliberately NOT touched: they are surface-specific
 * decisions to re-decide onto rungs in a later pass, and the contract test
 * records them.
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const srcDir = path.join(root, 'src');
const themeDir = path.join(srcDir, 'theme');

// Order matters: fraction forms before bare numerals; guarded numerals so
// `1` never eats `1.2`/`16`, and `0.8` never eats `0.85`.
const SWAPS = [
  [/aspectRatio:\s*16\s*\/\s*9(?![\d/])/g, 'aspectRatio: AspectRatio.wide'],
  [/aspectRatio:\s*9\s*\/\s*16(?![\d/])/g, 'aspectRatio: AspectRatio.portraitTall'],
  [/aspectRatio:\s*4\s*\/\s*3(?![\d/])/g, 'aspectRatio: AspectRatio.landscape'],
  [/aspectRatio:\s*3\s*\/\s*4(?![\d/])/g, 'aspectRatio: AspectRatio.portrait'],
  [/aspectRatio:\s*0\.75(?![\d])/g, 'aspectRatio: AspectRatio.portrait'],
  [/aspectRatio:\s*0\.8(?![\d])/g, 'aspectRatio: AspectRatio.marketplace'],
  [/aspectRatio:\s*1(?![\d./])/g, 'aspectRatio: AspectRatio.square'],
];

const walk = (dir, out = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { walk(full, out); continue; }
    if (!/\.tsx$/.test(entry.name)) continue;
    out.push(full);
  }
  return out;
};

const files = [];
for (const sub of ['components', 'screens']) walk(path.join(srcDir, sub), files);

let totalSwaps = 0;
for (const file of files) {
  const original = readFileSync(file, 'utf8');
  if (!/aspectRatio:/.test(original)) continue;
  if (/AspectRatio/.test(original)) continue; // already bound — skip entirely
  let text = original;
  let swaps = 0;
  for (const [pattern, replacement] of SWAPS) {
    text = text.replace(pattern, (match) => { swaps += 1; return replacement; });
  }
  if (swaps === 0) continue;
  // Insert an `AspectRatio` import right after the last top-level import
  // statement near the head of the file (single-line imports and the closing
  // line of a multi-line named import both end in `from '…';`).
  const rel = path.relative(path.dirname(file), themeDir).split(path.sep).join('/');
  const lines = text.split('\n');
  let lastImportLine = -1;
  for (let i = 0; i < Math.min(lines.length, 90); i += 1) {
    if (/from\s+'[^']+';?\s*$/.test(lines[i])) lastImportLine = i;
    else if (lastImportLine >= 0 && /^\s*(import|const|export|type|\/\*|\*|\/\/)/.test(lines[i]) && !/from\s+'/.test(lines[i]) && i > lastImportLine + 1) break;
  }
  if (lastImportLine < 0) { console.warn(`no import anchor found in ${file} — skipped`); continue; }
  lines.splice(lastImportLine + 1, 0, `import { AspectRatio } from '${rel}/designTokens';`);
  writeFileSync(file, lines.join('\n'));
  totalSwaps += swaps;
  console.log(`${path.relative(root, file)}: ${swaps} swap(s)`);
}
console.log(`done — ${totalSwaps} literal(s) swapped to enum members`);
