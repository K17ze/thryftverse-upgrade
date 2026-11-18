#!/usr/bin/env node
/**
 * Writes the colour rule's findings as data: every file, every line, grouped — not a truncated list.
 *
 * The rule itself lives in `check-visual-release-gates.mjs`. This script exists because that gate's console
 * output truncates; for every finding from every rule, run the gate with `--json <path>` instead. This one
 * covers the colour rule alone, and it now shares that rule's permissions and file set with the gate rather
 * than holding a second copy of them.
 */
import { readFileSync, writeFileSync } from 'fs';
import { join, resolve, relative } from 'path';

const ROOT = resolve(import.meta.dirname, '..');
const SRC = join(ROOT, 'src');

// The colour rule's permissions and the file set it walks come from `visualGatePermissions.mjs`, the same
// module `check-visual-release-gates.mjs` imports. Before 2026-11-15 this file carried its own copy of
// both lists, and the copies had drifted: five permissions existed only in the gate. Measured consequence:
// this script reported 17 colour findings in 5 files when the gate considered 15 of them exempt.
import {
  EXEMPT_SURFACE_PATTERNS,
  TOKEN_SOURCE_FILES,
  isTestHarness,
  walkSourceFiles,
} from './visualGatePermissions.mjs';

const HEX_COLOR = /#[0-9A-Fa-f]{6}\b/g;
const HEX_COLOR_SHORT = /#[0-9A-Fa-f]{3}\b/g;
const RGB_COLOR = /rgba?\(\s*\d+/g;

function relPath(filePath) {
  return relative(ROOT, filePath).replace(/\\/g, '/');
}

function checkHardcodedColors(files) {
  const byFile = {};
  for (const file of files) {
    if (TOKEN_SOURCE_FILES.has(file)) continue;
    if (EXEMPT_SURFACE_PATTERNS.some((p) => p.test(file))) continue;
    // A test harness is not a product surface: `isTestHarness` carries the reason.
    if (isTestHarness(file)) continue;
    const src = readFileSync(file, 'utf-8');
    const lines = src.split('\n');
    const violations = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) continue;
      const hasHex = HEX_COLOR.test(line) || HEX_COLOR_SHORT.test(line);
      const hasRgb = RGB_COLOR.test(line);
      HEX_COLOR.lastIndex = 0;
      HEX_COLOR_SHORT.lastIndex = 0;
      RGB_COLOR.lastIndex = 0;
      if (hasHex || hasRgb) {
        if (line.includes('gradient') && line.includes('[')) continue;
        // Skip LinearGradient colors prop arrays (colors={['...', '...']})
        if (/colors\s*=\s*\{?\s*\[/.test(line)) continue;
        // Skip ternary branch lines that are gradient color arrays
        if (/^\s*[?:]\s*\[.*rgba?\(/.test(line)) continue;
        // Skip shimmer/skeleton wave arrays (visual effect gradient stops)
        if (/SHIMMER|WAVE|TINT|BRAND_TINT/i.test(line) && line.includes('[')) continue;
        // Skip brand color data (Visa, Mastercard, Google, Apple, WhatsApp, etc.)
        if (/logo-|icon:\s*'logo|Visa|Mastercard|amex|discover|whatsapp|instagram|facebook|google|apple/i.test(line)) continue;
        // Skip console CSS styles (not UI colors)
        if (/console\.(log|warn|error|group|info)/.test(line) || /color:\s*#/.test(line) && /font-weight/.test(line)) continue;
        violations.push({ line: i + 1, content: trimmed.substring(0, 200) });
      }
    }
    if (violations.length > 0) {
      byFile[relPath(file)] = violations;
    }
  }
  return byFile;
}

const files = walkSourceFiles(SRC);
const colorViolations = checkHardcodedColors(files);
const totalViolations = Object.values(colorViolations).reduce((sum, v) => sum + v.length, 0);

writeFileSync(
  join(ROOT, 'all-color-violations.json'),
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      filesScanned: files.length,
      // Stated so whoever reads this artifact knows what the counts are a count *of* — the same denominator
      // the gate reports, because both now walk with the same function.
      skippedByScope: {
        testHarnessFiles: files.filter(isTestHarness).length,
        tokenSourceFiles: [...TOKEN_SOURCE_FILES].filter((f) => files.includes(f)).length,
        exemptSurfaceFiles: files.filter((f) => EXEMPT_SURFACE_PATTERNS.some((p) => p.test(f))).length,
      },
      totalViolations,
      fileCount: Object.keys(colorViolations).length,
      byFile: colorViolations,
    },
    null,
    2
  )
);

console.log(`Files scanned: ${files.length}`);
console.log(`Total P0 color violations: ${totalViolations}`);
console.log(`Files with violations: ${Object.keys(colorViolations).length}`);
console.log('Written to: all-color-violations.json');

// Print file summary sorted by violation count
const sorted = Object.entries(colorViolations).sort((a, b) => b[1].length - a[1].length);
for (const [file, violations] of sorted) {
  console.log(`  ${file}: ${violations.length} violations`);
}
