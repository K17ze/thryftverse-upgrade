/**
 * assetPickerModes — the creator department's asset-picker vocabulary.
 *
 * A mode names which picker the asset sheet opens: the media picker, the photo-overlay
 * picker, the quiz picker, and so on. It is consumed by the picker surface that opens them
 * (`creator/surfaces/CreatorAssetPicker.tsx`), by the Poster tool rail and edit-flow hooks
 * (`creator/poster/posterToolRailConfig.ts`, `creator/poster/composer/*`,
 * `creator/poster/sheetStack/TemplatePickerSheets.tsx`), by the Look composer's sheet host
 * (`creator/look/composer/*`), by the shared layer-type → mode maps
 * (`creator/shared/layerEditModes.ts`, `creator/surfaces/stickers/StickerCategories.ts`), and by
 * the department's public surface (`creator/index.ts`). Four feature groups and a shared layer
 * all needed it, so it lives below all of them: it used to be declared inside
 * `CreatorAssetPicker.tsx`, which is what forced `creator/shared/layerEditModes.ts` — a shared
 * file — to import a feature component for a data type (Design.md: anything two features need
 * goes below both of them).
 *
 * A mode is not a layer type. `creator/shared/layerEditModes.ts` maps an existing layer to the
 * picker that edits it; the add-time map in `creator/surfaces/stickers/StickerCategories.ts` routes
 * a sticker the user is adding to the picker that configures it, and those two deliberately
 * differ for `media` (editing a media layer opens the media picker; adding a sticker over media
 * opens the photo-overlay picker). Both maps are typed against this union so a mode that does
 * not exist is a type error rather than a runtime no-op.
 */

export type AssetPickerMode =
  | 'media'
  | 'photoOverlay'
  | 'product'
  | 'mention'
  | 'look'
  | 'text'
  | 'shape'
  | 'vote'
  | 'draw'
  | 'gif'
  | 'music'
  | 'quiz'
  | 'question'
  | 'emojiSlider'
  | 'countdown'
  | 'stickers'
  | 'link'
  | 'location'
  | 'hashtag'
  | 'time'
  | 'weather';
