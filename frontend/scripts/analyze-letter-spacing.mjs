#!/usr/bin/env node
/**
 * Wave-34 letterSpacing analysis (read-only census, 2026-11-04).
 *
 * For each hand-typed letterSpacing in UI chrome, find the enclosing style
 * block and what it rides on: a TypographyV2 role spread (name), an
 * explicit fontSize (value), and whether the block is uppercase chrome.
 * Emit a classification so the adoption wave can be decided on facts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
// Curve mirrored from src/theme/typography.v2.ts (kept in sync by
// the typography contract test; this script is read-only analysis).
const TRACKING_EM_BY_SIZE = { 12: 0.045, 13: 0.035, 14: 0.003, 15: 0, 16: -0.002, 18: -0.004, 20: -0.006, 24: -0.01, 28: -0.014, 32: -0.02, 36: -0.0205 };
const UPPERCASE_TRACKING_EM = 0.05;
const ANCHORS = Object.entries(TRACKING_EM_BY_SIZE).map(([s, e]) => [Number(s), e]).sort((a, b) => a[0] - b[0]);
function trackingEmForSize(size) {
  let previous;
  for (const anchor of ANCHORS) {
    if (size <= anchor[0]) {
      if (!previous) return anchor[1];
      const span = anchor[0] - previous[0];
      const t = span === 0 ? 0 : (size - previous[0]) / span;
      return previous[1] + (anchor[1] - previous[1]) * t;
    }
    previous = anchor;
  }
  return previous ? previous[1] : 0;
}
function trackingPxForSize(size, opts = {}) {
  const em = opts.uppercase ? UPPERCASE_TRACKING_EM : trackingEmForSize(size);
  return Math.round(em * size * 100) / 100;
}

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if ((entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) && !entry.name.endsWith('.test.ts')) yield full;
  }
}

const rows = [];
for (const root of ['src/components', 'src/screens']) {
  for (const file of walk(root)) {
    const src = readFileSync(file, 'utf8');
    const lines = src.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/letterSpacing:\s*(-?[\d.]+)/);
      if (!m) continue;
      const value = Number(m[1]);
      if (value === 0) continue;
      // Walk back to the enclosing block opener: nearest line matching `key: {`
      // (a style entry) or a StyleSheet.create header. Track brace depth upward.
      let key = '?';
      let depth = 0;
      let start = i;
      for (let j = i - 1; j >= 0 && j > i - 400; j--) {
        const opens = (lines[j].match(/\{/g) || []).length;
        const closes = (lines[j].match(/\}/g) || []).length;
        depth += closes - opens;
        if (depth < 0) { start = j; const km = lines[j].match(/([a-zA-Z][a-zA-Z0-9]*):\s*\{/); if (km) key = km[1]; break; }
      }
      // Scan the block body forward from start until its close.
      let bodyEnd = start;
      let bdepth = 0;
      for (let j = start; j < Math.min(start + 120, lines.length); j++) {
        bdepth += (lines[j].match(/\{/g) || []).length - (lines[j].match(/\}/g) || []).length;
        bodyEnd = j;
        if (bdepth <= 0 && j > start) break;
      }
      const body = lines.slice(start, bodyEnd + 1).join('\n');
      const roleM = body.match(/\.\.\.TypographyV2\.([a-zA-Z]+)/);
      const fsM = body.match(/fontSize:\s*(TypographyV2\.([a-zA-Z]+)\.size|(\d+))/);
      const size = fsM ? (fsM[3] ? Number(fsM[3]) : null) : null;
      const role = roleM ? roleM[1] : (fsM && fsM[2] ? fsM[2] : null);
      const upper = /textTransform:\s*'uppercase'/.test(body) || /uppercase/i.test(key);
      rows.push({ file: file.replace(/\\/g, '/'), line: i + 1, value, key, role, size, upper });
    }
  }
}

// Classify
const groups = { roleDuplicated: [], roleOverride: [], sizeMatchable: [], capsCandidates: [], unresolvable: [] };
for (const r of rows) {
  const expected = r.size != null
    ? (r.upper ? Math.round(trackingPxForSize(r.size, { uppercase: true }) * 100) / 100 : Math.round(trackingPxForSize(r.size) * 100) / 100)
    : null;
  r.expected = expected;
  if (r.role) {
    if (expected != null && Math.abs(expected - r.value) <= 0.15) groups.roleDuplicated.push(r);
    else groups.roleOverride.push(r);
  } else if (r.upper && r.value > 0) {
    groups.capsCandidates.push(r);
  } else if (r.size != null) {
    groups.sizeMatchable.push(r);
  } else {
    groups.unresolvable.push(r);
  }
}
console.log('TRACKING CURVE SAMPLE px:', Object.keys(TRACKING_EM_BY_SIZE).map(s => `${s}pt:${Math.round(trackingPxForSize(Number(s)) * 100) / 100}`).join(' '), 'CAPS@12:', Math.round(trackingPxForSize(12, { uppercase: true }) * 100) / 100);
for (const [g, list] of Object.entries(groups)) {
  console.log(`\n== ${g}: ${list.length}`);
  for (const r of list.slice(0, 40)) console.log(`  ${r.file.split('/').slice(-1)[0]}:${r.line} val=${r.value} key=${r.key} role=${r.role ?? '-'} size=${r.size ?? '-'} upper=${r.upper} expected=${r.expected ?? '-'}`);
}
