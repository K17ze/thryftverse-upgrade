/**
 * controls/ typography contract — editor chrome text comes from
 * TypographyV2, never a raw fontSize literal.
 *
 * The rail badge count was the last off-scale text in the controls
 * folder (a 10pt/600 literal below the type floor). It now renders at
 * the smallest rung — `meta` — with the weight riding the face token.
 * This scan keeps the folder clean: any `fontSize: <number>` literal in
 * product code under src/creator/controls fails here.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CONTROLS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);

function collectSources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const abs = path.join(dir, entry);
    if (statSync(abs).isDirectory()) {
      if (entry === '__tests__') continue;
      out.push(...collectSources(abs));
    } else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith('.test.ts') && !entry.endsWith('.test.tsx')) {
      out.push(abs);
    }
  }
  return out;
}

describe('creator controls typography', () => {
  it('ships no raw fontSize literals under src/creator/controls', () => {
    const offenders: string[] = [];
    for (const abs of collectSources(CONTROLS_DIR)) {
      const text = readFileSync(abs, 'utf8');
      for (const match of text.matchAll(/fontSize:\s*(\d+(?:\.\d+)?)/g)) {
        offenders.push(`${path.relative(CONTROLS_DIR, abs)}: ${match[1]}`);
      }
    }
    expect(offenders, `raw fontSize literals in controls: ${offenders.join(', ')}`).toEqual([]);
  });

  it('renders the rail badge count through the meta rung', () => {
    const rail = readFileSync(path.join(CONTROLS_DIR, 'ContextToolRail.tsx'), 'utf8');
    expect(rail).toContain('TypographyV2.meta.size');
    expect(rail).toContain('TypographyV2.meta.lineHeight');
  });
});
