/**
 * namedFiltersContract — the declared named-filter vocabulary, the recipe table it names, the
 * identity it declares, and the two surfaces that select from it.
 *
 * `colorPipeline.NAMED_FILTER_RECIPES` is keyed by `string` and fails an unknown id closed to no
 * change, so a look that does not exist is invisible: it renders as the original. The only defence
 * is that the ids a surface may name are declared somewhere the surface is checked against. That
 * is what this file asserts:
 *
 *   1. the declared list equals the recipe table's own keys — neither side may gain an id the
 *      other does not know;
 *   2. the vocabulary declares which id means "no change", and the ids that compile to nothing are
 *      exactly the ones it declares;
 *   3. the shared filter catalog — the rail the native editor renders and the web editor's filter
 *      control reads — names only declared ids, carries exactly one identity entry, and every entry
 *      resolves a real recipe. `EffectPresets.makePreset` currently enforces that last part at
 *      module load by throwing; this asserts it before a surface does;
 *   4. the camera lens grammar resolves every lens to a declared id, and the lens that means "no
 *      lens" writes no effect node at all.
 */
import { describe, expect, it } from 'vitest';
import { CREATOR_FILTER_CATALOG } from '../../../../packages/domain/creatorCatalogs';
import {
  IDENTITY_FILTER_ID,
  LEGACY_IDENTITY_FILTER_IDS,
  NAMED_FILTER_IDS,
  isIdentityFilterId,
  isNamedFilterId,
} from '../../../modules/thryft-media-export/src/namedFilters';
import {
  NAMED_FILTER_RECIPES,
  compileEffectStack,
} from '../../../modules/thryft-media-export/src/colorPipeline';
import {
  CAMERA_EFFECT_IDS,
  EFFECT_TO_FILTER,
  cameraEffectNodes,
} from '../core/camera/cameraEffects';

const colorOpsFor = (id: string) =>
  compileEffectStack([{ type: 'filter', id, amount: 1 }]).colorOps;

describe('named filter vocabulary contract', () => {
  it('declares each recipe id exactly once', () => {
    expect(new Set(NAMED_FILTER_IDS).size).toBe(NAMED_FILTER_IDS.length);
  });

  it('declares exactly the ids the recipe table implements', () => {
    expect([...NAMED_FILTER_IDS].sort()).toEqual(Object.keys(NAMED_FILTER_RECIPES).sort());
  });

  it('compiles a real effect stack for every declared id', () => {
    for (const id of NAMED_FILTER_IDS) {
      expect(NAMED_FILTER_RECIPES[id], `no recipe for "${id}"`).toBeDefined();
      expect(() => compileEffectStack([{ type: 'filter', id, amount: 1 }])).not.toThrow();
    }
  });

  it('guards a value carried by a document or a request', () => {
    expect(isNamedFilterId('clarendon')).toBe(true);
    expect(isNamedFilterId('clarendonnx')).toBe(false);
    expect(isNamedFilterId(undefined)).toBe(false);
  });
});

describe('the vocabulary declares which id means no change', () => {
  it('the identity id is a declared id, and the legacy alias is one too', () => {
    expect(isNamedFilterId(IDENTITY_FILTER_ID)).toBe(true);
    for (const alias of LEGACY_IDENTITY_FILTER_IDS) {
      expect(isNamedFilterId(alias)).toBe(true);
    }
  });

  it('the identity id and its alias compile to no colour operations at all', () => {
    expect(colorOpsFor(IDENTITY_FILTER_ID)).toHaveLength(0);
    for (const alias of LEGACY_IDENTITY_FILTER_IDS) {
      expect(colorOpsFor(alias), `alias "${alias}" is not an identity`).toHaveLength(0);
    }
  });

  it('nothing else in the table compiles to nothing', () => {
    const empty = NAMED_FILTER_IDS.filter((id) => NAMED_FILTER_RECIPES[id].length === 0);
    expect([...empty].sort()).toEqual(
      [IDENTITY_FILTER_ID, ...LEGACY_IDENTITY_FILTER_IDS].sort(),
    );
  });

  it('a real look is not treated as an identity', () => {
    expect(isIdentityFilterId(IDENTITY_FILTER_ID)).toBe(true);
    expect(isIdentityFilterId(LEGACY_IDENTITY_FILTER_IDS[0])).toBe(true);
    expect(isIdentityFilterId('warm')).toBe(false);
    expect(isIdentityFilterId(undefined)).toBe(false);
    expect(colorOpsFor('warm').length).toBeGreaterThan(0);
  });
});

describe('the shared filter catalog selects from the vocabulary', () => {
  it('offers ids that are all declared', () => {
    for (const preset of CREATOR_FILTER_CATALOG) {
      expect(isNamedFilterId(preset.id), `catalog entry "${preset.id}" names no real recipe`)
        .toBe(true);
    }
  });

  it('offers every entry as a recipe the pipeline resolves', () => {
    for (const preset of CREATOR_FILTER_CATALOG) {
      expect(NAMED_FILTER_RECIPES[preset.id], `"${preset.id}" has no recipe`).toBeDefined();
      if (isIdentityFilterId(preset.id)) continue; // the one entry that is meant to change nothing
      expect(colorOpsFor(preset.id), `"${preset.id}" compiles to nothing`).not.toHaveLength(0);
    }
  });

  it('carries exactly one identity entry, and it is the declared one', () => {
    const identities = CREATOR_FILTER_CATALOG.filter((preset) => isIdentityFilterId(preset.id));
    expect(identities.map((preset) => preset.id)).toEqual([IDENTITY_FILTER_ID]);
  });
  // The catalog is declared `as const`, so its ids are a literal union TypeScript will not let this
  // file compare against the legacy alias: "the alias is not offered" is proved at compile time,
  // and the case above is what the runtime can state.
});

describe('camera lens grammar resolves against the declared vocabulary', () => {
  it('maps every lens to a declared recipe id', () => {
    for (const lens of CAMERA_EFFECT_IDS) {
      expect(isNamedFilterId(EFFECT_TO_FILTER[lens]), `lens "${lens}" names no real recipe`)
        .toBe(true);
    }
  });

  it('the lens that means no lens writes no effect node, and resolves to the identity', () => {
    expect(cameraEffectNodes('none')).toHaveLength(0);
    expect(EFFECT_TO_FILTER.none).toBe(IDENTITY_FILTER_ID);
  });

  it('every other lens names a look that changes the image', () => {
    for (const lens of CAMERA_EFFECT_IDS) {
      if (lens === 'none') continue;
      expect(isIdentityFilterId(EFFECT_TO_FILTER[lens]), `lens "${lens}" is an identity`).toBe(false);
      expect(cameraEffectNodes(lens), `lens "${lens}" writes no node`).toHaveLength(1);
      expect(colorOpsFor(EFFECT_TO_FILTER[lens]).length).toBeGreaterThan(0);
    }
  });
});
