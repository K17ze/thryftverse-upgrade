/**
 * Shared layer-type labelling utility for the Poster and Look composers.
 *
 * Both composers need a human-readable label for a given layer type (used
 * in the layers list and the overflow menu). The labels are identical
 * except for a handful of types that use composer-specific vocabulary:
 *
 *  - `media`   → "Media" (poster) / "Photo" (look)
 *  - `product` → "Product" (poster) / "Item" (look)
 *  - default   → "Layer" (poster) / "Object" (look)
 *
 * @module layerUtils
 */

import type { CreatorLayer } from '../core/projectStore/composition';
import { namespaceT } from '../../i18n/i18n';

/**
 * Returns a human-readable label for a creator layer type.
 *
 * @param type   The layer type to label.
 * @param context  `'poster'` or `'look'`. Controls the vocabulary for
 *                 `media`, `product`, and the default fallback. Defaults
 *                 to `'poster'` when omitted.
 */
export function layerTypeLabel(
  type: CreatorLayer['type'],
  context: 'poster' | 'look' = 'poster',
): string {
  // Resolved at call time — a module-level translator would freeze the
  // language at import (see namespaceT's contract in i18n/i18n.ts).
  const t = namespaceT('creator');
  const isLook = context === 'look';
  switch (type) {
    case 'media': return t(isLook ? 'layerLabel.look.media' : 'layerLabel.poster.media');
    case 'text': return t('layerLabel.text');
    case 'product': return t(isLook ? 'layerLabel.look.product' : 'layerLabel.poster.product');
    case 'mention': return t('layerLabel.mention');
    case 'look': return t('layerLabel.lookType');
    case 'vote': return t('layerLabel.vote');
    case 'quiz': return t('layerLabel.quiz');
    case 'question': return t('layerLabel.question');
    case 'emojiSlider': return t('layerLabel.emojiSlider');
    case 'countdown': return t('layerLabel.countdown');
    case 'decorative': return t('layerLabel.decorative');
    case 'draw': return t('layerLabel.draw');
    case 'gif': return t('layerLabel.gif');
    case 'music': return t('layerLabel.music');
    case 'link': return t('layerLabel.link');
    case 'location': return t('layerLabel.location');
    case 'hashtag': return t('layerLabel.hashtag');
    case 'time': return t('layerLabel.time');
    case 'weather': return t('layerLabel.weather');
    default: return t(isLook ? 'layerLabel.look.default' : 'layerLabel.default');
  }
}
