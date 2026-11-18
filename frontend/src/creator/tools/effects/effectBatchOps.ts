/**
 * effectBatchOps — "apply to all" document transforms (Edits/CapCut parity).
 *
 * The single-layer handlers in `usePosterEffects`/`useLookEffects` mutate the
 * SELECTED media layer's `payload.effects` stack. These functions apply the
 * same transform to EVERY media layer in the document — the reference
 * editors' "Apply all" — as pure document transforms so they stay testable
 * and reusable by any surface (poster composer, look composer, batch UI).
 *
 * Semantics mirror the single-layer handlers exactly:
 *
 *   - applyFilterToAllMediaLayers: a preset filter is a singleton — every
 *     existing `type:'filter'` node (regular AND `ai:`) is dropped and the
 *     preset node appended, per layer. Identical to handleEffectFilterSelect.
 *   - applyAiEffectToAllMediaLayers: only prior `ai:` filter nodes are
 *     dropped; regular filters, adjust nodes and other stack members are
 *     preserved. Identical to handleAIEffectApply.
 *   - applyAdjustToAllMediaLayers: the adjust node is a singleton that
 *     MERGES — each layer keeps its own existing adjust fields and receives
 *     the patch's values, so fields the patch does not name stay per-layer.
 *     Identical merge shape to handleEffectAdjustCommit, applied per layer.
 *
 * Non-media layers are never touched (their payloads carry no `effects`
 * stack). Locked/hidden layers are included — lock guards canvas edits, not
 * effect application, matching how the selection-scoped handlers behave.
 */
import type {
  CreatorDocument,
  CreatorLayer,
  EffectNode,
} from '../../core/projectStore/composition';
import type { AdjustNode } from '../../../../../packages/domain/creatorEffectTypes';
import { buildFilterEffectNode } from './filterNode';

type MediaLayer = Extract<CreatorLayer, { type: 'media' }>;
type AdjustFields = Partial<Omit<AdjustNode, 'type'>>;

function effectsOf(layer: MediaLayer): EffectNode[] {
  return layer.payload.effects ?? [];
}

function withEffects(layer: MediaLayer, effects: EffectNode[]): MediaLayer {
  return { ...layer, payload: { ...layer.payload, effects } };
}

function mapMediaLayers(
  doc: CreatorDocument,
  fn: (layer: MediaLayer) => MediaLayer,
): CreatorDocument {
  let touched = false;
  const pages = doc.pages.map((page) => ({
    ...page,
    layers: page.layers.map((layer) => {
      if (layer.type !== 'media') return layer;
      touched = true;
      return fn(layer);
    }),
  }));
  // No media layers → return the identical document so callers can skip a
  // pointless history entry (referential equality is the signal).
  return touched ? { ...doc, pages } : doc;
}

/**
 * Apply a named filter preset to every media layer — the batch form of
 * `handleEffectFilterSelect`. Every existing filter node is replaced by the
 * preset's node on each layer.
 */
export function applyFilterToAllMediaLayers(
  doc: CreatorDocument,
  presetId: string,
): CreatorDocument {
  const node = buildFilterEffectNode(presetId);
  return mapMediaLayers(doc, (layer) =>
    withEffects(layer, [
      ...effectsOf(layer).filter((n) => n.type !== 'filter'),
      node,
    ]),
  );
}

/**
 * Apply an AI/registry effect to every media layer — the batch form of
 * `handleAIEffectApply`. Prior `ai:` filters are replaced; regular filters,
 * adjust nodes and other stack members survive on each layer.
 */
export function applyAiEffectToAllMediaLayers(
  doc: CreatorDocument,
  effectId: string,
  intensity = 1,
): CreatorDocument {
  const node = buildFilterEffectNode(`ai:${effectId}`, intensity);
  return mapMediaLayers(doc, (layer) =>
    withEffects(layer, [
      ...effectsOf(layer).filter(
        (n) => n.type !== 'filter' || !n.id.startsWith('ai:'),
      ),
      node,
    ]),
  );
}

/**
 * Copy one media layer's whole effect stack to every media layer — the
 * "make every clip match this one" batch. This is the surface-facing op the
 * effects sheet's Apply-to-all control commits; the granular ops above stay
 * available for per-kind batch UI.
 *
 * Returns the identical document when the source layer is missing or the
 * document has fewer than two media layers (nothing to propagate to).
 */
export function applyEffectsStackToAllMediaLayers(
  doc: CreatorDocument,
  sourceLayerId: string,
): CreatorDocument {
  const source = doc.pages
    .flatMap((page) => page.layers)
    .find(
      (layer): layer is MediaLayer =>
        layer.type === 'media' && layer.id === sourceLayerId,
    );
  if (!source) return doc;
  const stack = effectsOf(source);
  let mediaCount = 0;
  for (const page of doc.pages) {
    for (const layer of page.layers) {
      if (layer.type === 'media') mediaCount += 1;
    }
  }
  if (mediaCount < 2) return doc;
  return mapMediaLayers(doc, (layer) => withEffects(layer, [...stack]));
}

/**
 * Apply adjustment values to every media layer — the batch form of
 * `handleEffectAdjustCommit`. Each layer's existing adjust node is merged
 * with the patch (untouched fields keep their per-layer values); layers
 * without an adjust node gain one carrying just the patch fields.
 */
export function applyAdjustToAllMediaLayers(
  doc: CreatorDocument,
  patch: AdjustFields,
): CreatorDocument {
  return mapMediaLayers(doc, (layer) => {
    const current = effectsOf(layer);
    const existing = current.find(
      (n): n is Extract<EffectNode, { type: 'adjust' }> => n.type === 'adjust',
    );
    const merged: AdjustNode = {
      ...(existing ?? { type: 'adjust' }),
      ...patch,
    };
    return withEffects(layer, [
      ...current.filter((n) => n.type !== 'adjust'),
      merged,
    ]);
  });
}
