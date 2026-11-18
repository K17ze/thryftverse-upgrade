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
import type { AssetPickerMode } from '../../shared/assetPickerModes';
import { CREATOR_STICKER_CATEGORIES } from '../../../../../packages/domain/creatorCatalogs';

// ── Types ─────────────────────────────────────────────────────────────
export interface StickerDef {
  id: string;
  name: string;
  /** i18n key (creator namespace) for the display name — chrome copy,
   *  resolved at render. `name` remains the English catalog fallback. */
  nameKey?: string;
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
  /** i18n key (creator namespace) for the description line. */
  descriptionKey?: string;
  /**
   * Interactive stickers (poll/quiz/question/mention/location/hashtag/link)
   * require a configuration step after selection. When `interactive` is true
   * the browser sheet calls onStickerSelect and expects the caller to open
   * the relevant configuration picker.
   */
  interactive?: boolean;
  /**
   * For interactive stickers, the picker mode to route to after selection. Typed against the
   * department's mode vocabulary (creator/shared/assetPickerModes.ts) so a mode that no picker
   * opens is a type error here rather than an `as` cast in the sheet.
   */
  pickerMode?: AssetPickerMode;
}

export interface StickerCategory {
  id: string;
  name: string;
  /** i18n key (creator namespace) for the tab label — resolved at render. */
  nameKey?: string;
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
  nameKey: 'stickers.cat.auto',
  icon: 'bulb-outline',
  stickers: [],
};

// Add-time routing: the picker a sticker opens *after* the user picks it from the tray. This is
// deliberately not the edit-time map in creator/shared/layerEditModes.ts — adding a sticker over
// media opens the photo-overlay picker, while editing an existing media layer opens the media
// picker. Both maps are typed against the shared mode vocabulary.
const LAYER_TYPE_TO_PICKER_MODE: Partial<Record<string, AssetPickerMode>> = {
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
    nameKey: `stickers.cat.${category.id}`,
    icon: category.icon as StickerCategory['icon'],
    stickers: category.stickers.flatMap((sticker) => {
      const layerType = 'layerType' in sticker ? sticker.layerType : undefined;
      const capabilityId = layerType ? getCapabilityForLayerType(layerType) : null;
      if (capabilityId && !isCapabilitySupported(capabilityId)) return [];
      const pickerMode = layerType ? LAYER_TYPE_TO_PICKER_MODE[layerType] : undefined;
      return {
        id: sticker.id,
        name: sticker.name,
        nameKey: `stickers.item.${sticker.id}.name`,
        category: sticker.category,
        ...('emoji' in sticker ? { emoji: sticker.emoji } : {}),
        ...('iconRef' in sticker ? { iconRef: sticker.iconRef as StickerDef['iconRef'] } : {}),
        ...('glyphRef' in sticker ? { glyphRef: sticker.glyphRef as CreatorGlyphName } : {}),
        ...('description' in sticker
          ? {
              description: sticker.description,
              descriptionKey: `stickers.item.${sticker.id}.desc`,
            }
          : {}),
        ...('interactive' in sticker && sticker.interactive ? { interactive: true } : {}),
        ...(pickerMode ? { pickerMode } : {}),
      } satisfies StickerDef;
    }),
  })),
];

// ── Display resolution ────────────────────────────────────────────────
// Sticker/category names and descriptions are chrome copy: they render in
// the browser sheet, quick tiles, search results and accessibility labels,
// but are never persisted into the document payload (the adapter stores
// emoji/iconRef/shape/id-derived values only). The catalog keeps English
// name/description as data + fallback; these helpers resolve the
// localized string at render time.

type Translate = (key: string) => string;

/** Localized display name for a sticker (falls back to catalog English). */
export function stickerDisplayName(t: Translate, sticker: StickerDef): string {
  return sticker.nameKey ? t(sticker.nameKey) : sticker.name;
}

/** Localized description line, or undefined when the sticker has none. */
export function stickerDisplayDescription(
  t: Translate,
  sticker: StickerDef,
): string | undefined {
  if (!sticker.description) return undefined;
  return sticker.descriptionKey ? t(sticker.descriptionKey) : sticker.description;
}

/** Localized tab label for a sticker category. */
export function categoryDisplayName(t: Translate, category: StickerCategory): string {
  return category.nameKey ? t(category.nameKey) : category.name;
}
