#!/usr/bin/env node
/**
 * Wave-34 closed-enum adoption — shape radius.
 *
 * The Radius ladder (designTokens.ts) is the dominant shape grammar
 * (~1827 named uses). 18 call sites still hand-type radius numbers. Same
 * doctrine as elevation/aspect/thumb/icon: a surface that writes the number
 * cannot be re-tuned with the ladder or audited against it.
 *
 * Value-preserving swaps: 0→none, 2→xs, 4→sm, 8→md, 12→lg, 999→full.
 * Consolidations (recorded, deliberate ±1–2px): 1→xs (the ladder's own
 * note says five sites drew 2px "without a name" — 1px is the same
 * not-quite-sharp intent undershot); 6→sm and 10→md (false-rungs off the
 * four-unit base the ladder documents — a skeleton text line belongs with
 * the other skeletons' Radius.sm lines; hairline notice/input panels
 * belong with "small cards, chips").
 * Run with DRY=1 to only report.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const MAP = { 0: 'none', 1: 'xs', 2: 'xs', 4: 'sm', 6: 'sm', 8: 'md', 10: 'md', 12: 'lg', 999: 'full' };
const VALUE_PRESERVING = new Set(['0', '2', '4', '8', '12', '999']);
const DRY = process.env.DRY === '1';

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (/\.(tsx?|mjs)$/.test(entry.name)) yield full;
  }
}

let swaps = 0;
let files = 0;
const consolidations = [];

for (const root of ['src/components', 'src/screens']) {
  for (const file of walk(root)) {
    const src = readFileSync(file, 'utf8');
    if (!/borderRadius:\s*\d+\s*(?![\d.])/.test(src)) continue;
    let out = src;
    let changed = false;
    out = out.replace(/borderRadius:\s*(\d{1,3})(?![\d.])/g, (whole, value) => {
      const member = MAP[value];
      if (!member) return whole;
      if (out.includes(`Radius.${member}`) && whole.includes('Radius.')) return whole;
      changed = true;
      swaps++;
      if (!VALUE_PRESERVING.has(value)) consolidations.push(`${file}: ${whole.trim()} -> Radius.${member}`);
      return `borderRadius: Radius.${member}`;
    });
    if (!changed) continue;
    if (!/import\s*\{[^}]*\bRadius\b[^}]*\}\s*from/.test(out)) {
      const lines = out.split('\n');
      let anchor = -1;
      for (let i = 0; i < lines.length; i++) {
        // Only complete top-level import lines can anchor the insertion.
        if (/^import\s.*;$/.test(lines[i]) || /^import\s.*';$/.test(lines[i])) anchor = i;
      }
      if (anchor < 0) throw new Error(`no complete import line to anchor in ${file}`);
      const rel = path.relative(path.dirname(file), 'src/theme/designTokens').replace(/\\/g, '/');
      lines.splice(anchor + 1, 0, `import { Radius } from '${rel}';`);
      out = lines.join('\n');
    }
    files++;
    if (!DRY) writeFileSync(file, out);
  }
}

console.log(`${DRY ? 'DRY' : 'APPLIED'}: ${swaps} radius swaps across ${files} files`);
console.log(`consolidations (deliberate visual moves): ${consolidations.length}`);
consolidations.forEach((c) => console.log('  ' + c));
