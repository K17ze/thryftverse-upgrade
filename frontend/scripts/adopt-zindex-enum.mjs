#!/usr/bin/env node
/**
 * Wave-34 closed-enum adoption — global z-layers.
 *
 * The ZIndex ladder (base 0 / elevated 10 / sticky 100 / dropdown 200 /
 * modal 300 / toast 400 / overlay 500) names the app's global stacking.
 * Safe, value-preserving adoption: sites that already sit exactly on a
 * named rung adopt the name. Nothing else is touched, because RN zIndex
 * is SIBLING-relative: an in-card ordinal (1, 3, 5, 8) or an in-component
 * value between two rungs (15, 20, 50) means "above my siblings here",
 * not a global layer, and collapsing it onto a rung would tie with real
 * rung members and flip document-order ties. Those stay as ordinals and
 * are registered (with counts) by zLayerContract.test.ts as a drop-only
 * ceiling. `zIndex: 0` declares no layer — the explicit-zero exemption.
 * Run with DRY=1 to only report.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// 900/999/9999 and 1000 are checked per-parent renames (wave-34): each
// extreme value occurs in exactly one component's subtree (the 9999 pair
// — BottomSheetPicker host and Toast host — already ties today and stays
// tied on the same rung, so document-order resolution is unchanged).
// 900 sheet overlay, 999 full-screen media backdrop, 9999 root hosts →
// overlay; 1000 TagInput suggestion popover → dropdown (its siblings are
// form fields far below any rung). No sibling in any of those parents
// sits between the old value and the new rung, so relative order holds.
const MAP = { 10: 'elevated', 100: 'sticky', 200: 'dropdown', 300: 'modal', 400: 'toast', 500: 'overlay', 900: 'overlay', 999: 'overlay', 9999: 'overlay', 1000: 'dropdown' };
const DRY = process.env.DRY === '1';

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (/\.(tsx|ts)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) yield full;
  }
}

let swaps = 0;
let files = 0;
const ordinals = {};

for (const root of ['src/components', 'src/screens']) {
  for (const file of walk(root)) {
    let out = readFileSync(file, 'utf8');
    const before = out;
    out = out.replace(/zIndex:\s*(\d+)\b/g, (whole, value) => {
      const member = MAP[value];
      if (!member) {
        ordinals[value] = (ordinals[value] || 0) + 1;
        return whole;
      }
      swaps++;
      return `zIndex: ZIndex.${member}`;
    });
    if (out === before) continue;
    if (!/import\s*\{[^}]*\bZIndex\b[^}]*\}\s*from/.test(out)) {
      const lines = out.split('\n');
      let anchor = -1;
      for (let i = 0; i < lines.length; i++) {
        if (/^import\s.*;\s*$/.test(lines[i])) anchor = i;
      }
      if (anchor < 0) throw new Error(`no complete import line to anchor in ${file}`);
      const rel = path.relative(path.dirname(file), 'src/theme/designTokens').replace(/\\/g, '/');
      lines.splice(anchor + 1, 0, `import { ZIndex } from '${rel}';`);
      out = lines.join('\n');
    }
    files++;
    if (!DRY) writeFileSync(file, out);
  }
}
console.log(`${DRY ? 'DRY' : 'APPLIED'}: ${swaps} global z-layer renames across ${files} files`);
console.log('left as in-component sibling ordinals (registered by the contract test):');
for (const [v, c] of Object.entries(ordinals).sort((a, b) => b[1] - a[1])) console.log(`  ${v}: ${c}`);
