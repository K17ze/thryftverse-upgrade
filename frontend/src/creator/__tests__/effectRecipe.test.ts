/**
 * Regression: registry ("AI") effects previously persisted as
 * `{ type: 'filter', id: 'ai:<id>', amount }` — an id outside the named presets in
 * `NAMED_FILTER_RECIPES` — so every surface resolved them to identity and
 * the authored effect silently dropped in preview AND export. The fix
 * bakes the effect's render(1) recipe onto the persisted node.
 *
 * `resolveFilterSelection` is the same bridge read backwards: a layer's effect stack to the filter
 * the rail should show as selected. Which id means "no change" comes from the colour contract, so a
 * document authored with the older alias highlights the same tile an unfiltered layer does.
 */
import { describe, it, expect } from 'vitest';
import { evaluateCompositionEffectStack } from '../core/playback/EffectEvaluator';
import { buildFilterEffectNode, resolveFilterSelection } from '../tools/effects/filterNode';
import {
  IDENTITY_FILTER_ID,
  LEGACY_IDENTITY_FILTER_IDS,
} from '../../../modules/thryft-media-export/src/namedFilters';
import { getAllEffects } from '../../../../packages/domain/creatorEffectRegistry';
import type { EffectNode } from '../core/projectStore/composition';
import { CreatorLayerSchema } from '../core/projectStore/composition/layers';

describe('buildFilterEffectNode', () => {
  it('bakes a recipe for registry (ai:) effect ids', () => {
    const effects = getAllEffects();
    expect(effects).toHaveLength(12);
    for (const effect of effects) {
      const node = buildFilterEffectNode(`ai:${effect.id}`, 0.8);
      expect(node.type).toBe('filter');
      if (node.type !== 'filter') continue;
      expect(node.id).toBe(`ai:${effect.id}`);
      expect(node.amount).toBe(0.8);
      expect(node.recipe?.length).toBeGreaterThan(0);
      expect(CreatorLayerSchema.parse({
        id: `media-${effect.id}`, type: 'media',
        payload: { mediaUri: 'https://example.test/photo.jpg', effects: [node] },
      }).type).toBe('media');
    }
  });

  it('bakes a recipe for bare registry ids too', () => {
    const effect = getAllEffects()[0];
    const node = buildFilterEffectNode(effect.id);
    if (node.type !== 'filter') return;
    expect(node.recipe?.length).toBeGreaterThan(0);
  });

  it('leaves named presets recipe-less (they resolve by id)', () => {
    const node = buildFilterEffectNode('warm');
    if (node.type !== 'filter') return;
    expect(node.recipe).toBeUndefined();
  });

  it('leaves unknown ids recipe-less (fail closed)', () => {
    const node = buildFilterEffectNode('definitely-not-an-effect');
    if (node.type !== 'filter') return;
    expect(node.recipe).toBeUndefined();
  });
});

describe('evaluateCompositionEffectStack — recipe fold', () => {
  it('a recipe-bearing filter node produces a non-identity result', () => {
    // Pick a registry effect whose render(1) emits at least one colour
    // node so the fold produces real colour ops in the compiled pipeline.
    const effect = getAllEffects().find((e) =>
      e.render(1).some((n) => n.type === 'matrix' || n.type === 'adjust'),
    );
    expect(effect).toBeDefined();
    const node = buildFilterEffectNode(`ai:${effect!.id}`);
    const result = evaluateCompositionEffectStack([node], 1);
    expect(result.compiled.isColorIdentity).toBe(false);
    expect(result.compiled.colorOps.length).toBeGreaterThan(0);
  });

  it('recipe blur/vignette/grain nodes surface in the evaluated result', () => {
    const node: EffectNode = {
      type: 'filter',
      id: 'ai:test',
      amount: 1,
      recipe: [
        { type: 'blur', radius: 4 },
        { type: 'vignette', amount: 0.6 },
        { type: 'grain', amount: 0.3 },
      ],
    };
    const result = evaluateCompositionEffectStack([node], 1);
    expect(result.compiled.blurRadius).toBeCloseTo(4, 5);
    expect(result.compiled.vignette).toBeCloseTo(0.6, 5);
    expect(result.compiled.grain).toBeCloseTo(0.3, 5);
  });

  it('the filter amount scales recipe matrix/blur/vignette contributions', () => {
    const half: EffectNode = {
      type: 'filter',
      id: 'ai:test',
      amount: 0.5,
      recipe: [{ type: 'vignette', amount: 0.8 }],
    };
    const result = evaluateCompositionEffectStack([half], 1);
    expect(result.compiled.vignette).toBeCloseTo(0.4, 5);
  });

  it('a recipe adjust node folds its vignette field scaled by amount', () => {
    const node: EffectNode = {
      type: 'filter',
      id: 'ai:test',
      amount: 0.5,
      recipe: [{ type: 'adjust', saturation: 0.5, vignette: 0.4 }],
    };
    const result = evaluateCompositionEffectStack([node], 1);
    expect(result.compiled.isColorIdentity).toBe(false);
    expect(result.compiled.vignette).toBeCloseTo(0.2, 5);
  });

  it('legacy ai: ids without a recipe still fail closed to identity', () => {
    // Pre-recipe documents carry only { id, amount } — they resolve to
    // identity rather than throwing.
    const node: EffectNode = { type: 'filter', id: 'ai:legacy', amount: 1 };
    const result = evaluateCompositionEffectStack([node], 1);
    expect(result.compiled.isColorIdentity).toBe(true);
    expect(result.compiled.blurRadius).toBe(0);
  });
});

describe('resolveFilterSelection — the bridge read backwards', () => {
  const named = (id: string): EffectNode => ({ type: 'filter', id, amount: 1 });

  it('a layer with no filter node reads as the identity the contract declares', () => {
    expect(resolveFilterSelection([])).toBe(IDENTITY_FILTER_ID);
    expect(resolveFilterSelection([{ type: 'adjust', saturation: 0.12 }]))
      .toBe(IDENTITY_FILTER_ID);
  });

  it('a node naming no change reads as the identity, under either spelling', () => {
    expect(resolveFilterSelection([named(IDENTITY_FILTER_ID)])).toBe(IDENTITY_FILTER_ID);
    expect(resolveFilterSelection([named(LEGACY_IDENTITY_FILTER_IDS[0])])).toBe(IDENTITY_FILTER_ID);
  });

  it('a node naming a look the rail offers is returned as that look', () => {
    expect(resolveFilterSelection([named('warm')])).toBe('warm');
  });

  it('an id the rail does not offer is not reported as unmodified', () => {
    // A namespaced registry effect and an id that resolves to no recipe at both leave the rail
    // with nothing highlighted. Claiming the unmodified tile there would say the layer is
    // unfiltered when it is carrying something.
    expect(resolveFilterSelection([named('ai:grain-blast')])).toBe('ai:grain-blast');
    expect(resolveFilterSelection([named('a-look-that-is-gone')])).toBe('a-look-that-is-gone');
  });
});
