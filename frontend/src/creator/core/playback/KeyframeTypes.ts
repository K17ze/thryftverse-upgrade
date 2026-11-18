/**
 * KeyframeTypes (playback layer) — the keyframe vocabulary every consumer of the
 * document's keyframe data should import: the model types from the document
 * contract, plus the one easing helper the renderer needs to drive Reanimated.
 *
 * Why this file exists and where it sits:
 *   - The keyframe record itself is defined once, in
 *     `core/projectStore/composition/layers.ts` (`KeyframeSchema`), because it is
 *     persisted document data. That is the owner layer; nothing else declares it.
 *   - `keyframeEasingToReanimated` was written in `creator/poster/keyframes/`
 *     because the Poster keyframe panel was the first author of keyframes. The
 *     playback evaluator and the canvas layer renderer both need it, so importing
 *     it from a feature made two capability-level modules depend on the Poster
 *     feature. It belongs with the evaluator that interprets easing.
 *   - The Poster editor keeps what is genuinely Poster's own: the selector labels
 *     and the default easing a newly authored keyframe is created with.
 *
 * Reference comparison behind this move (measured 2026-11-10, wave 18, REA class
 * inventories of TikTok and Instagram editors): references put the shared editor
 * vocabulary below the features — `com.instagram.creation.base` (10 classes) and
 * `com.instagram.creation.persistence` (9) hold what sibling modules import,
 * while `com.instagram.creation.capture` (204) and `com.instagram.aistudio.creation`
 * (17) own surfaces. On TikTok, `com.ss.ugc.android.editor` (114) is the API
 * other packages import. None of these inventories contains an engine or
 * persistence package importing a feature package.
 */

import { Easing, type EasingFunction } from 'react-native-reanimated';
import type {
  Keyframe,
  KeyframeEasing,
  KeyframeProperty,
} from '../projectStore/composition';

// Re-exported so the evaluator, the canvas renderer and the composer panels all
// read one vocabulary. These are the contract's types, not a second model.
export type { Keyframe, KeyframeEasing, KeyframeProperty };
export { KEYFRAME_PROPERTIES, KEYFRAME_EASINGS, KeyframeSchema } from '../projectStore/composition/layers';

/**
 * Map a keyframe easing to its Reanimated easing function for withTiming.
 * Returns null for 'spring' — callers drive that case with
 * withSpring(value, Motion.spring.settle) instead.
 *
 * The interpolation curve itself is implemented in KeyframeEvaluator for the
 * document timeline; this mapping is the same decision expressed for Reanimated
 * animation on the UI thread.
 */
export function keyframeEasingToReanimated(easing: KeyframeEasing): EasingFunction | null {
  switch (easing) {
    case 'linear':
      return Easing.linear;
    case 'ease-in':
      return Easing.in(Easing.quad);
    case 'ease-out':
      return Easing.out(Easing.quad);
    case 'ease-in-out':
      return Easing.inOut(Easing.quad);
    case 'spring':
    default:
      return null;
  }
}
