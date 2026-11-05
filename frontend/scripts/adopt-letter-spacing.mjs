#!/usr/bin/env node
/**
 * Wave-34 letterSpacing adoption (2026-11-04) — close the dimension to the
 * published tracking system.
 *
 * The census (scripts/analyze-letter-spacing.mjs) shows ~248 hand-typed
 * letterSpacing values are overrides sitting on style blocks that already
 * spread a TypographyV2 role — and typography.v2's own doctrine says
 * tracking is "one em curve keyed to size, never a per-role px guess",
 * with ONE exception it names itself: the uppercase band, published as
 * LetterSpacing.caps. So the adoption is the doctrine, applied:
 *
 *  A. Role block, sentence case → DELETE the override. The role spread
 *     already carries trackingPxForSize(size) — the measured curve
 *     (eBay's sp tracking table; see typography.v2). Legacy values like
 *     −0.5 on a 20pt price over-tighten what the curve publishes at
 *     −0.12; removal corrects toward the measured reference.
 *  B. Role block, uppercase text → REPLACE with LetterSpacing.caps — the
 *     only tracking uppercase is allowed.
 *  C. No role but uppercase chrome with positive tracking → same caps band.
 *  D. Overrides with a stated reason in an adjacent comment are kept and
 *     registered — a documented decision is not a stray literal.
 *
 * Run with DRY=1 to review counts first.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const DRY = process.env.DRY === '1';
const LS_RE = /^(\s*)letterSpacing:\s*-?[\d.]+,?\s*$/;

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if ((entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) && !entry.name.endsWith('.test.ts')) yield full;
  }
}

function blockInfo(lines, i) {
  const at = (j) => lines[j] ?? '';
  let depth = 0;
  let start = i;
  for (let j = i - 1; j >= Math.max(0, i - 400); j--) {
    const opens = (at(j).match(/\{/g) || []).length;
    const closes = (at(j).match(/\}/g) || []).length;
    depth += closes - opens;
    if (depth < 0) { start = j; break; }
  }
  let bdepth = 0;
  let end = start;
  for (let j = start; j < Math.min(start + 140, lines.length); j++) {
    bdepth += (at(j).match(/\{/g) || []).length - (at(j).match(/\}/g) || []).length;
    end = j;
    if (bdepth <= 0 && j > start) break;
  }
  const body = lines.slice(start, end + 1).map((l) => l ?? '').join('\n');
  const role = /\.\.\.TypographyV2\.([a-zA-Z]+)/.test(body) || /fontSize:\s*TypographyV2\.[a-zA-Z]+\.size/.test(body);
  const upper = /textTransform:\s*'uppercase'/.test(body);
  // A stated reason: a `//`-style comment on the line(s) just above the
  // override — block-opening doc comments describe the style, not the
  // override, so only adjacent // notes count as a stated decision.
  let stated = false;
  for (let j = Math.max(start, i - 2); j < i; j++) {
    const t = at(j).trim();
    if (t.startsWith('//') && t.length > 8) { stated = true; break; }
  }
  return { role, upper, stated };
}

const counts = { A: 0, B: 0, C: 0, D: 0, skip_inline: 0 };
for (const root of ['src/components', 'src/screens']) {
  for (const file of walk(root)) {
    const lines = readFileSync(file, 'utf8').split('\n');
    let touched = false;
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(LS_RE);
      const inlineM = !m && lines[i].match(/\s*letterSpacing:\s*-?[\d.]+,?(?=\s|\})/);
      if (!m && !inlineM) continue;
      const { role, upper, stated } = blockInfo(lines, i);
      if (stated) { counts.D++; continue; }
      const standalone = !!m;
      if (role && !upper) {
        if (standalone) { lines[i] = null; } else { lines[i] = lines[i].replace(/\s*letterSpacing:\s*-?[\d.]+,?/, ''); }
        counts.A++; touched = true; continue;
      }
      if (role && upper) {
        if (standalone) lines[i] = `${m[1]}letterSpacing: LetterSpacing.caps,`;
        else lines[i] = lines[i].replace(/letterSpacing:\s*-?[\d.]+/, 'letterSpacing: LetterSpacing.caps');
        counts.B++; touched = true; continue;
      }
      if (upper && !role) {
        const value = Number((standalone ? m[0] : inlineM[0]).match(/-?[\d.]+/)[0]);
        if (value > 0) {
          if (standalone) lines[i] = `${m[1]}letterSpacing: LetterSpacing.caps,`;
          else lines[i] = lines[i].replace(/letterSpacing:\s*-?[\d.]+/, 'letterSpacing: LetterSpacing.caps');
          counts.C++; touched = true;
        } else { counts.D++; }
      } else {
        counts.D++; // no role, no uppercase signal: registered, not guessed
      }
    }
    if (!touched) continue;
    let out = lines.filter(l => l !== null).join('\n');
    if ((counts.B || counts.C) && !/import\s*\{[^}]*\bLetterSpacing\b[^}]*\}\s*from/.test(out)) {
      const lsLines = out.split('\n');
      let anchor = -1;
      for (let i2 = 0; i2 < lsLines.length; i2++) if (/^import\s.*;\s*$/.test(lsLines[i2])) anchor = i2;
      if (anchor >= 0) {
        const rel = path.relative(path.dirname(file), 'src/theme/designTokens').replace(/\\/g, '/');
        lsLines.splice(anchor + 1, 0, `import { LetterSpacing } from '${rel}';`);
        out = lsLines.join('\n');
      }
    }
    if (!DRY) writeFileSync(file, out);
  }
}
console.log(`${DRY ? 'DRY' : 'APPLIED'}:`, JSON.stringify(counts));
