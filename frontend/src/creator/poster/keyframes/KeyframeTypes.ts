/**
 * KeyframeTypes (Poster editor side) — what the Poster keyframe panel owns.
 *
 * The keyframe *model* is no longer declared here. It is defined once in the
 * document contract (`core/projectStore/composition/layers.ts`, `KeyframeSchema`)
 * and re-exported through `core/playback/KeyframeTypes`, which is also where
 * `keyframeEasingToReanimated` now lives (the evaluator and the canvas renderer
 * both need it; only the Poster panel authored it first). This file keeps the
 * two things that are genuinely Poster's: the grouping the editor builds for its
 * track UI, and the selector labels and default easing an authored keyframe is
 * created with.
 *
 * The type re-exports below are not a second model. They keep existing Poster
 * imports working while the definitions live in the layers that own them, and
 * TypeScript will fail here if the contract's types stop matching what the panel
 * passes to them.
 *
 * Design references:
 *   - AGENTS.md §17: easing options follow the standard motion vocabulary;
 *     `spring` is reserved for spatial continuity (position/scale).
 */

import type { Keyframe, KeyframeEasing, KeyframeProperty } from '../../core/playback/KeyframeTypes';

export type { Keyframe, KeyframeEasing, KeyframeProperty };
export { keyframeEasingToReanimated } from '../../core/playback/KeyframeTypes';

/**
 * A sorted sequence of keyframes for a single (layer, property) pair. The
 * editor groups keyframes into tracks for rendering and interpolation.
 */
export interface KeyframeTrack {
  layerId: string;
  property: KeyframeProperty;
  keyframes: Keyframe[];
}

/** Default easing for newly created keyframes. */
export const DEFAULT_KEYFRAME_EASING: KeyframeEasing = 'ease-in-out';

/** i18n keys for the property selector labels — resolved at render so the
 *  catalogue owns the wording and no locale is frozen at import time. */
export const KEYFRAME_PROPERTY_LABEL_KEYS: Record<KeyframeProperty, string> = {
  position: 'keyframe.propPosition',
  positionX: 'keyframe.propPositionX',
  positionY: 'keyframe.propPositionY',
  scale: 'keyframe.propScale',
  rotation: 'keyframe.propRotation',
  opacity: 'keyframe.propOpacity',
};

/** i18n keys for the easing selector labels. */
export const KEYFRAME_EASING_LABEL_KEYS: Record<KeyframeEasing, string> = {
  linear: 'keyframe.easeLinear',
  'ease-in': 'keyframe.easeIn',
  'ease-out': 'keyframe.easeOut',
  'ease-in-out': 'keyframe.easeInOut',
  spring: 'keyframe.easeSpring',
};
