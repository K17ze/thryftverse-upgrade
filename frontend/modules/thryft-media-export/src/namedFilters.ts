/**
 * namedFilters — the id vocabulary that `colorPipeline.NAMED_FILTER_RECIPES` implements.
 *
 * The recipe table is the source: 68 named looks, each resolved by id by every renderer — the
 * live camera frame processor, the lens tiles, the editor, the JS export path and the backend
 * compositor. Until this file existed, the only places a subset of those ids were written out as
 * a type were `components/poster/filters/filterConfig.ts` (43 names, of which its own UI registry
 * implemented 10, and which nothing imported — deleted) and the camera's lens union (10 names). A
 * layer that needed to *name* a look had to import a feature's component configuration for it, and
 * a mistyped id resolved silently to no change at all, because the table is keyed by `string`.
 *
 * This file names the vocabulary. It owns no colour data and imports nothing, so the byte mirror
 * into the backend's copy is exact. What it declares is kept in step with the table it describes:
 * `namedFiltersContract.test.ts` asserts the list against the recipe table's own keys in this tree,
 * and `namedFiltersMirror.test.ts` asserts byte identity with the backend copy, whose recipe table
 * is itself byte-identical to this one.
 *
 * A feature may select a subset of these ids for its own UI registry, and may order and label them
 * as it likes. It may not re-declare the vocabulary. The two live selections are the shared filter
 * catalog in `packages/domain/creatorCatalogs.ts`, which the native editor's filter rail and the
 * web editor's filter control both render, and the camera lens grammar in
 * `creator/core/camera/cameraEffects.ts`.
 */

/** Every id the recipe table implements, in table order. */
export const NAMED_FILTER_IDS = [
  'normal', 'original', 'warm', 'cool',
  'vintage', 'bw', 'cinematic', 'fade',
  'vivid', 'noir', 'golden', 'mono',
  'dramatic', 'soft', 'forest', 'crimson',
  'azure', 'matte', 'ember', 'glacier',
  'chrome', 'dusk', 'haze', 'clarendon',
  'gingham', 'moon', 'lark', 'reyes',
  'juno', 'slumber', 'crema', 'ludwig',
  'aden', 'perpetua', 'amaro', 'hefe',
  'hudson', 'inkwell', 'nashville', 'sierra',
  'valencia', 'willow', 'xpro2', 'lo_fi',
  'mayfair', 'rise', 'tritone', 'grainy',
  'color_leak', 'cinema_blue', 'cinema_red', 'melbourne',
  'oslo', 'rio_de_janeiro', 'jaipur', 'cairo',
  'new_york', 'jakarta', 'tokyo', 'magic',
  'negative', 'greyscale', 'overexposed', 'boost',
  'boost_cool', 'boost_warm', 'anti_lux', 'ayra_starr',
] as const;

/** A named look the colour pipeline can resolve. */
export type NamedFilterId = (typeof NAMED_FILTER_IDS)[number];

/** Whether a value carried by a document, a route or a request names a real recipe. */
export function isNamedFilterId(value: unknown): value is NamedFilterId {
  return typeof value === 'string'
    && (NAMED_FILTER_IDS as readonly string[]).includes(value);
}

/**
 * The two ids whose recipe is empty — the looks that change nothing. They are aliases of each
 * other, and both are in the table because documents carry both: `normal` is the older spelling,
 * `original` is the one the product surface names.
 *
 * One of them is canonical. A surface that has to compare a selection against "no look", or that
 * has to answer "which id means unmodified", reads this declaration instead of choosing a literal.
 * Writing an identity is still done by *omitting* the filter node — an identity is the absence of
 * an effect, not a filter at 0% — so no surface authors this id; it exists so that the question
 * "what does an id that changes nothing mean" has one answer in the tree.
 */
export const IDENTITY_FILTER_ID: NamedFilterId = 'original';

/** Accepted from documents authored before the canonical id was declared. Not offered to anyone. */
export const LEGACY_IDENTITY_FILTER_IDS = ['normal'] as const satisfies readonly NamedFilterId[];

/** An id that names a recipe and changes nothing. */
export type IdentityFilterId = NamedFilterId;

/**
 * Whether an id a document, a layer or a selection carries means "no change": the canonical
 * identity id or the legacy alias. Used by every surface that decides whether a media layer is
 * filtered, and by nothing that decides what a filter looks like.
 */
export function isIdentityFilterId(value: unknown): value is IdentityFilterId {
  return value === IDENTITY_FILTER_ID
    || (LEGACY_IDENTITY_FILTER_IDS as readonly string[]).includes(value as string);
}
