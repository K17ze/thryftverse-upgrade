#!/usr/bin/env node
/**
 * Merge duplicate named imports from the same module (token adoption
 * side-effect, wave-34). The adoption codemods append their token import
 * next to the last existing one; when a file already imported something
 * from designTokens this produced two import statements from one module.
 * This merges them into the first statement, union of names, deduped.
 *
 * Idempotent and re-runnable: the duplicate set is recomputed after each
 * single file rewrite (positions shift; stale indices are never reused).
 * The multi-line body capture joins all body lines — an earlier version
 * of this script read only the closing line and lost bindings; that bug
 * is what mangled MakeOfferSheet, ImportListingTile and VisualSearchCamera.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.name.endsWith('.tsx') || (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts'))) yield full;
  }
}

const IMPORT_RE = /^import\s*\{([^}]*)\}\s*from\s*'([^']+)';?\s*$/;
const MULTILINE_START = /^import\s*\{$/;
const MULTILINE_END = /^\s*([^{}]*)\}\s*from\s*'([^']+)';?\s*$/;

function collect(file) {
  const lines = readFileSync(file, 'utf8').split('\n');
  const byModule = new Map();
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(IMPORT_RE);
    if (m) {
      if (!byModule.has(m[2])) byModule.set(m[2], []);
      byModule.get(m[2]).push({ start: i, end: i, body: m[1] });
      continue;
    }
    if (MULTILINE_START.test(lines[i])) {
      let j = i + 1;
      const bodyParts = [];
      let closed = -1;
      let mod = null;
      while (j < Math.min(i + 60, lines.length)) {
        const em = lines[j].match(MULTILINE_END);
        if (em) {
          bodyParts.push(em[1]);
          mod = em[2];
          closed = j;
          break;
        }
        bodyParts.push(lines[j]);
        if (/^import\b/.test(lines[j])) break; // no closing seen — not a plain named import
        j++;
      }
      if (closed >= 0 && mod) {
        if (!byModule.has(mod)) byModule.set(mod, []);
        byModule.get(mod).push({ start: i, end: closed, body: bodyParts.join(',') });
        i = closed;
      }
    }
  }
  return { lines, byModule };
}

let merged = 0;
for (const root of ['src/components', 'src/screens']) {
  for (const file of walk(root)) {
    let guard = 0;
    for (;;) {
      guard++;
      if (guard > 10) throw new Error(`merge loop did not converge in ${file}`);
      const { lines, byModule } = collect(file);
      let target = null;
      for (const [mod, entries] of byModule) {
        if (entries.length >= 2) { target = { mod, entries }; break; }
      }
      if (!target) break;
      const names = new Set();
      for (const e of target.entries) {
        e.body.split(',').map((s) => s.trim()).filter(Boolean).forEach((n) => names.add(n));
      }
      const sorted = [...names].sort((a, b) => a.localeCompare(b));
      const first = target.entries[0];
      const trailingSemi = /;$/.test(lines[first.end]) ? ';' : '';
      lines.splice(first.start, first.end - first.start + 1,
        `import { ${sorted.join(', ')} } from '${target.mod}'${trailingSemi}`);
      // Delete later entries from the end, recomputing their positions afresh.
      for (let k = target.entries.length - 1; k >= 1; k--) {
        const fresh = collect(file); // not authoritative for lines — instead rescan current array
        void fresh;
        // Recompute positions within the current array by searching backwards from
        // the previous entry boundary: entry k follows entry k-1 somewhere later.
        const prev = target.entries[k - 1];
        void prev;
        // Find this entry again in the current array: scan the whole file for
        // imports of this module and take the k-th occurrence in order.
        const cur = [];
        for (let i = 0; i < lines.length; i++) {
          const m = lines[i].match(IMPORT_RE);
          if (m && m[2] === target.mod) { cur.push({ start: i, end: i }); continue; }
          if (MULTILINE_START.test(lines[i])) {
            let j = i + 1;
            while (j < Math.min(i + 60, lines.length)) {
              const em = lines[j].match(MULTILINE_END);
              if (em && em[2] === target.mod) { cur.push({ start: i, end: j }); i = j; break; }
              if (/^import\b/.test(lines[j])) break;
              j++;
            }
          }
        }
        // cur[0] is the merged first; remove the last occurrence (safe: order among
        // duplicates is irrelevant for the union).
        const last = cur[cur.length - 1];
        if (!last || last.start === first.start) break;
        lines.splice(last.start, last.end - last.start + 1);
      }
      writeFileSync(file, lines.join('\n'));
      merged++;
    }
  }
}
console.log(`MERGED: ${merged} duplicate import statements`);
