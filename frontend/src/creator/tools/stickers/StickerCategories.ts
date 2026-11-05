/**
 * StickerCategories — sticker category + definition types and curated data.
 *
 * Extracted from CreatorAssetPicker's monolithic StickerTray (spec
 * 07_MEDIA_TOOLCHAIN). Defines the sticker taxonomy used by
 * StickerBrowserSheet.
 *
 * Categories:
 *   - Emoji:       emoji stickers (rendered as text glyphs)
 *   - Shapes:      decorative geometric shapes
 *   - Arrows:      directional arrows
 *   - Symbols:     punctuation / typographic symbols
 *   - Decorative:  ornamental stickers (stars, hearts, gems)
 *   - Interactive: photo / poll / quiz / question / slider / countdown /
 *     time / weather / mention / location / hashtag / link
 *
 * Interactive stickers are gated by the capability registry — only
 * stickers whose backend, viewer, and editor capabilities are all
 * 'supported' are visible. This prevents offering a tool whose
 * interaction the backend cannot persist or serve.
 */
import type { Ionicons } from '@expo/vector-icons';
import type { CreatorGlyphName } from '../../controls/CreatorGlyph';
import { isCapabilitySupported, getCapabilityForLayerType } from '../../capabilities/registry';
import { CREATOR_STICKER_CATEGORIES } from '../../../../../packages/domain/creatorCatalogs';

// ── Types ─────────────────────────────────────────────────────────────
export interface StickerDef {
  id: string;
  name: string;
  /** For emoji stickers — rendered as a text glyph. */
  emoji?: string;
  /** For icon-based stickers — Ionicons glyph name. */
  iconRef?: React.ComponentProps<typeof Ionicons>['name'];
  /** Purpose-built CreatorGlyph — wins over `iconRef` when both are set
   *  (the Ionicon stays as the documented fallback). */
  glyphRef?: CreatorGlyphName;
  category: string;
  /**
   * Optional description shown in search results / accessibility label.
   */
  description?: string;
  /**
   * Interactive stickers (poll/quiz/question/mention/location/hashtag/link)
   * require a configuration step after selection. When `interactive` is true
   * the browser sheet calls onStickerSelect and expects the caller to open
   * the relevant configuration picker.
   */
  interactive?: boolean;
  /**
   * For interactive stickers, the picker mode to route to after selection.
   * Mirrors AssetPickerMode values used by CreatorAssetPicker.
   */
  pickerMode?: string;
}

export interface StickerCategory {
  id: string;
  name: string;
  /** Ionicons glyph name for the category tab. */
  icon: React.ComponentProps<typeof Ionicons>['name'];
  stickers: StickerDef[];
}

// ── Curated sticker catalog ───────────────────────────────────────────
// The 'auto' category is a placeholder entry — its stickers are populated
// dynamically at runtime by AutoStickers.ts based on media analysis.
export const AUTO_STICKER_CATEGORY: StickerCategory = {
  id: 'auto',
  name: 'Auto',
  icon: 'bulb-outline',
  stickers: [],
};

const LAYER_TYPE_TO_PICKER_MODE: Record<string, string> = {
  vote: 'vote', quiz: 'quiz', question: 'question', mention: 'mention',
  product: 'product', look: 'look', location: 'location', hashtag: 'hashtag', link: 'link',
  music: 'music', media: 'photoOverlay',
  emojiSlider: 'emojiSlider', countdown: 'countdown', time: 'time', weather: 'weather',
};

export const STICKER_CATEGORIES: StickerCategory[] = [
  AUTO_STICKER_CATEGORY,
  ...CREATOR_STICKER_CATEGORIES.map((category) => ({
    id: category.id,
    name: category.name,
    icon: category.icon as StickerCategory['icon'],
    stickers: category.stickers.flatMap((sticker) => {
      const layerType = 'layerType' in sticker ? sticker.layerType : undefined;
      const capabilityId = layerType ? getCapabilityForLayerType(layerType) : null;
      if (capabilityId && !isCapabilitySupported(capabilityId)) return [];
      const pickerMode = layerType ? LAYER_TYPE_TO_PICKER_MODE[layerType] : undefined;
      return {
        id: sticker.id,
        name: sticker.name,
        category: sticker.category,
        ...('emoji' in sticker ? { emoji: sticker.emoji } : {}),
        ...('iconRef' in sticker ? { iconRef: sticker.iconRef as StickerDef['iconRef'] } : {}),
        ...('glyphRef' in sticker ? { glyphRef: sticker.glyphRef as CreatorGlyphName } : {}),
        ...('description' in sticker ? { description: sticker.description } : {}),
        ...('interactive' in sticker && sticker.interactive ? { interactive: true } : {}),
        ...(pickerMode ? { pickerMode } : {}),
      } satisfies StickerDef;
    }),
  })),
];
