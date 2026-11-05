#!/usr/bin/env node
/**
 * Wave-34 closed-enum adoption — stroke widths.
 *
 * The Stroke ladder (hairline 0.5 / standard 1 / soft 1.5 / emphasis 2) is
 * already the dominant outline grammar (~497 named uses); 32 call sites
 * still hand-type widths. Value-preserving throughout:
 *   1 → Stroke.standard, 2 → Stroke.emphasis, 0.5 → Stroke.hairline.
 * `borderWidth: 0` is left alone everywhere: it is the declaration of no
 * stroke, not a rung (same exemption the shadow contract records).
 * Run with DRY=1 to only report.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const MAP = { 0.5: 'hairline', 1: 'standard', 1.5: 'soft', 2: 'emphasis' };
const DRY = process.env.DRY === '1';

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.name.endsWith('.tsx') || (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts'))) yield full;
  }
}

let swaps = 0;
let files = 0;
let zerosLeft = 0;

for (const root of ['src/components', 'src/screens']) {
  for (const file of walk(root)) {
    let out = readFileSync(file, 'utf8');
    const before = out;
    out = out.replace(/borderWidth:\s*(\d(?:\.\d+)?)(?![\d.])/g, (whole, value) => {
      const num = Number(value);
      if (num === 0) { zerosLeft++; return whole; }
      const member = MAP[value];
      if (!member) return whole;
      swaps++;
      return `borderWidth: Stroke.${member}`;
    });
    if (out === before) continue;
    if (!/import\s*\{[^}]*\bStroke\b[^}]*\}\s*from/.test(out)) {
      const lines = out.split('\n');
      let anchor = -1;
      for (let i = 0; i < lines.length; i++) {
        // tolerate CRLF files: ';' may be followed by a carriage return
        if (/^import\s.*;\s*$/.test(lines[i])) anchor = i;
      }
      if (anchor < 0) throw new Error(`no complete import line to anchor in ${file}`);
      const rel = path.relative(path.dirname(file), 'src/theme/designTokens').replace(/\\/g, '/');
      lines.splice(anchor + 1, 0, `import { Stroke } from '${rel}';`);
      out = lines.join('\n');
    }
    files++;
    if (!DRY) writeFileSync(file, out);
  }
}
console.log(`${DRY ? 'DRY' : 'APPLIED'}: ${swaps} stroke swaps across ${files} files; ${zerosLeft} explicit-zero borders left as declarations of none`);
