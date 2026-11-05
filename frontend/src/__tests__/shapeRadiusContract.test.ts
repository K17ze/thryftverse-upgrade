/**
 * Shape radius contract (wave-34, closed-parameter-enum family).
 *
 * The Radius ladder is the dominant shape grammar (~1840 named uses after
 * the adoption wave). A hand-typed `borderRadius: <number>` in app chrome
 * restates a rung from memory — or invents a false-rung off the four-unit
 * base the ladder documents (Pinterest's `base_rounding_unit` = 4dp is the
 * same construction). scripts/adopt-radius-enum.mjs closed the 18 sites
 * found on 2026-11-04 (four deliberate consolidations are quoted there).
 * Zero tolerance: the ceiling is the empty set.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.name.endsWith('.tsx') || (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts'))) yield full;
  }
}

describe('shape radii are named rungs', () => {
  it('no app-chrome style hand-types a corner radius', () => {
    const offenders: string[] = [];
    for (const root of ['src/components', 'src/screens']) {
      for (const file of walk(root)) {
        const lines = readFileSync(file, 'utf8').split('\n');
        for (let i = 0; i < lines.length; i++) {
          const m = lines[i].match(/borderRadius:\s*\d+(?![\d.])/);
          if (m) offenders.push(`${file.replace(/\\/g, '/')}:${i + 1} ${m[0].trim()}`);
        }
      }
    }
    expect(
      offenders,
      `hand-typed corner radii: adopt the Radius rung the component's role names (adopt-radius-enum.mjs); this ceiling is empty`,
    ).toEqual([]);
  });
});
