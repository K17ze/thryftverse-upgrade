/**
 * Single-family rails contract — every authored tool in the poster and
 * look rail configs carries a `glyph` name that resolves in the
 * CreatorGlyph registry (no silent AppIcon fallbacks).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

// All CreatorGlyphName values — kept in sync by the registry test below.
const VALID_GLYPHS = new Set(
  [...read('../../CreatorGlyph.tsx').matchAll(/^\s{2}(?:'([a-z-]+)'|([a-z-]+)):\s*\w+Glyph,/gm)]
    .map(m => m[1] ?? m[2]),
);

/** Split the rail source into per-tool mk( call blocks and check each for
 *  a quoted CreatorGlyphName anywhere in the argument list. */
function mkTools(source: string): Array<{ id: string; hasGlyph: boolean }> {
  const out: Array<{ id: string; hasGlyph: boolean }> = [];
  const re = /mk\('([^']+)'([\s\S]*?)\)\s*,?\s*(?=\n\s*(?:mk\(|\]|\.\.\.|const|\}|$))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    const args = m[2]!;
    const quoted = [...args.matchAll(/'([a-z-]+)'/g)].map(x => x[1]!);
    out.push({ id: m[1]!, hasGlyph: quoted.some(q => VALID_GLYPHS.has(q)) });
  }
  return out;
}

/** Object-literal tools in the look rail — `glyph: 'name'` inside each
 *  `id: 'look-*'` block. */
function objectTools(source: string): Array<{ id: string; hasGlyph: boolean }> {
  const out: Array<{ id: string; hasGlyph: boolean }> = [];
  const re = /id: '([^']+)'([\s\S]*?)(?=\n\s*\},)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    if (!m[1]!.startsWith('look-')) continue;
    const g = /glyph:\s*'([^']+)'/.exec(m[2]!);
    const computed = /glyph:\s*(lookAlignGlyph|alignGlyph)/.exec(m[2]!);
    out.push({ id: m[1]!, hasGlyph: (g && VALID_GLYPHS.has(g[1]!)) || !!computed });
  }
  return out;
}

describe('rail glyph coverage — single family', () => {
  it('every poster rail mk() call supplies a valid glyph', () => {
    const tools = mkTools(read('../../../poster/posterToolRailConfig.ts'));
    expect(tools.length).toBeGreaterThan(20);
    expect(tools.filter(t => !t.hasGlyph).map(t => t.id)).toEqual([]);
  });

  it('every look rail tool object supplies a valid glyph', () => {
    const tools = objectTools(read('../../../look/lookToolRailConfig.ts'));
    expect(tools.length).toBeGreaterThan(20);
    expect(tools.filter(t => !t.hasGlyph).map(t => t.id)).toEqual([]);
  });

  it('VALID_GLYPHS extracted from the registry is non-empty', () => {
    expect(VALID_GLYPHS.size).toBeGreaterThan(50);
  });
});
