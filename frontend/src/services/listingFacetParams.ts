/** Encode values individually so commas and percent signs in catalogue names
 *  survive URLSearchParams and the server's legacy CSV delimiter. */
export function appendListingFacetSelections(
  params: URLSearchParams,
  { brands, sizes }: { brands?: readonly string[]; sizes?: readonly string[] },
): void {
  if (brands?.length) params.set('brands', brands.map(encodeURIComponent).join(','));
  if (sizes?.length) params.set('sizes', sizes.map(encodeURIComponent).join(','));
  if (brands?.length || sizes?.length) params.set('facetEncoding', 'uri');
}
