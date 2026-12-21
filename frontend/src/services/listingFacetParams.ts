/** Encode values individually so commas and percent signs in catalogue names
 *  survive URLSearchParams and the server's legacy CSV delimiter. */
export function appendListingFacetSelections(
  params: URLSearchParams,
  { brands, sizes, colours, materials }: {
    brands?: readonly string[];
    sizes?: readonly string[];
    /** Declared colour/material (migration 418) — same CSV grammar. */
    colours?: readonly string[];
    materials?: readonly string[];
  },
): void {
  if (brands?.length) params.set('brands', brands.map(encodeURIComponent).join(','));
  if (sizes?.length) params.set('sizes', sizes.map(encodeURIComponent).join(','));
  if (colours?.length) params.set('colours', colours.map(encodeURIComponent).join(','));
  if (materials?.length) params.set('materials', materials.map(encodeURIComponent).join(','));
  if (brands?.length || sizes?.length || colours?.length || materials?.length) params.set('facetEncoding', 'uri');
}
