import type { RootStackParamList } from '../../navigation/types';

/**
 * The truthful destination for a PDP "More like this" surface.
 *
 * The grid renders whatever the backend computed as the closest-match section:
 *   - `similar_style`  -> `l.category = source.category`  (same category)
 *   - `same_brand`     -> `l.brand ILIKE %source.brand%`  (same brand)
 * and shows only a bounded preview (>=3 items, capped) because the PDP is a
 * single `ScrollView` — an unbounded grid there would break the virtualisation
 * rule. Reference apps pair that bounded preview with an explicit deep link into
 * a real, full filtered surface. This builds that deep link with the SAME scope
 * the grid's items came from, so "See all" never leads to an unfiltered browse:
 *
 *   - category present  -> Browse the item's own category  (matches similar_style)
 *   - brand only        -> a brand-faceted search browse    (matches same_brand)
 *   - neither           -> null: there is no honest scope, so no affordance.
 *
 * Browse genuinely applies these params (categoryId feeds the browse context and
 * `initialFilters.brands` reaches the backend query), so the destination is a
 * real filtered result set — not a title-only shortcut.
 */
export type RelatedBrowseParams = RootStackParamList['Browse'];

export interface RelatedBrowseInput {
  category?: string | null;
  brand?: string | null;
  /** Human label already derived for the section; carried as the Browse title. */
  title: string;
}

export function buildRelatedBrowseParams(
  input: RelatedBrowseInput,
): RelatedBrowseParams | null {
  const category = input.category?.trim();
  const brand = input.brand?.trim();
  const title = input.title.trim() || 'More like this';

  if (category) {
    return { categoryId: category, title };
  }
  if (brand) {
    return {
      categoryId: 'search',
      title,
      initialFilters: { brands: [brand] },
    };
  }
  return null;
}
