/**
 * layerEditModes — shared layer-type → editor-picker-mode map.
 *
 * Layer types that have a dedicated editor → the picker mode that edits
 * them. Interactive stickers (quiz, question, countdown, …) reopen their
 * own picker in edit mode; types without an editor (decorative, gif,
 * music, adjustment) are absent — the rail gates Edit on this map so it
 * never renders a dead action.
 *
 * The mode vocabulary is declared in `./assetPickerModes.ts`; this map is the **edit-time**
 * routing. The add-time map in `creator/surfaces/stickers/StickerCategories.ts` is a different
 * mapping on purpose (a sticker added over media routes to `photoOverlay`, a media layer being
 * edited routes to `media`), so the two must not be merged without checking both flows.
 */

import type { CreatorLayer } from '../core/projectStore/composition';
import type { AssetPickerMode } from './assetPickerModes';

export const LAYER_TYPE_TO_PICKER_MODE: Partial<Record<CreatorLayer['type'], AssetPickerMode>> = {
  media: 'media',
  product: 'product',
  mention: 'mention',
  look: 'look',
  vote: 'vote',
  draw: 'draw',
  quiz: 'quiz',
  question: 'question',
  emojiSlider: 'emojiSlider',
  countdown: 'countdown',
  link: 'link',
  location: 'location',
  hashtag: 'hashtag',
  time: 'time',
  weather: 'weather',
};
