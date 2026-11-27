/**
 * Z-layer contract (wave-34, closed-parameter-enum family).
 *
 * The ZIndex ladder (base 0 / elevated 10 / sticky 100 / dropdown 200 /
 * modal 300 / toast 400 / overlay 500) names every GLOBAL stacking
 * decision. After scripts/adopt-zindex-enum.mjs, no hand-typed zIndex
 * reaches rung height or above: that half of the dimension is closed at
 * zero tolerance.
 *
 * The other half is honestly different: React Native zIndex is
 * SIBLING-relative, so an in-card ordinal (1 above 0, 5 above 3, 20
 * above a sibling drawn at 10) expresses a local order, not a layer.
 * Naming those would either say nothing or collapse distinct orders into
 * ties (RN resolves ties by document order, which is invisible breakage).
 * They are registered here as a drop-only ledger: adding a new ordinal is
 * a deliberate act, and the long-term direction is to compose siblings so
 * the ladder's rungs suffice.
 *
 * `zIndex: 0` is the explicit "no layer" declaration — exempt, like
 * every other explicit-zero exemption in this contract family.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ZIndex } from '../theme/designTokens';

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.name.endsWith('.tsx') || (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts'))) yield full;
  }
}

function scanZLiterals(): { atOrAboveRung: string[]; ordinals: Map<number, number>; named: number } {
  const atOrAboveRung: string[] = [];
  const ordinals = new Map<number, number>();
  let named = 0;
  for (const root of ['src/components', 'src/screens']) {
    for (const file of walk(root)) {
      const lines = readFileSync(file, 'utf8').split('\n');
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/zIndex:\s*([A-Za-z0-9_.]+)/);
        if (!m) continue;
        const raw = m[1];
        if (/^ZIndex\./.test(raw)) { named++; continue; }
        const v = Number(raw);
        if (!Number.isFinite(v)) continue;
        if (v === 0) continue; // declares no layer
        if (v >= ZIndex.sticky) {
          atOrAboveRung.push(`${file.replace(/\\/g, '/')}:${i + 1} zIndex: ${v}`);
        } else if (v > ZIndex.base) {
          ordinals.set(v, (ordinals.get(v) || 0) + 1);
        }
      }
    }
  }
  return { atOrAboveRung, ordinals, named };
}

describe('z-layers: global rungs named, local ordinals registered', () => {
  it('nothing hand-typed reaches a global rung', () => {
    const { atOrAboveRung } = scanZLiterals();
    expect(
      atOrAboveRung,
      `zIndex values at or above the sticky rung must name the ladder (adopt-zindex-enum.mjs); zero tolerance`,
    ).toEqual([]);
  });

  it('the sibling-ordinal ledger is registered and drop-only', () => {
    const { ordinals } = scanZLiterals();
    const total = [...ordinals.values()].reduce((a, b) => a + b, 0);
    // Measured 2026-11-04 after the adoption wave. This may only fall.
    expect(
      total,
      `sibling ordinals grew past the 2026-11-04 registration (59); compose siblings on the ladder instead of adding ad-hoc z`,
    ).toBeLessThanOrEqual(59);
  });

  it('the named grammar holds its ground', () => {
    const { named } = scanZLiterals();
    // Re-based 2026-11-25 40→37, each removed declaration accounted for against
    // d26654f3 rather than assumed:
    //   • primitives/AppPopover.tsx and primitives/AppTooltip.tsx were deleted.
    //     At HEAD nothing imported them but primitives/index.ts — two named rungs
    //     went with dead code, not with a surface that lost its layer.
    //   • ChatMediaPreviewScreen.tsx dropped its two local `elevated`
    //     declarations because the screen is now a composition over
    //     media/MediaStage.tsx, which owns the stacking of its own chrome. The
    //     rungs moved to the layer that draws them; they were not removed.
    // FullscreenMediaViewer.tsx's three rungs likewise moved into MediaStage, and
    // the screen keeps one named rung for the actions it still renders itself.
    // Nothing lost a layer without another layer taking it. Ratchet rises here.
    // Re-based 2026-11-27 37→36 for one further removal, accounted for the same
    // way: `components/Confetti.tsx` carried a named rung and was deleted whole,
    // with no consumer at HEAD - the rung left with a primitive that drew nothing
    // for no one, not with a surface that lost its layer.
    expect(named).toBeGreaterThanOrEqual(36);
  });
});
