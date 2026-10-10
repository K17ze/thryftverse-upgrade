import type { CatalogueFacetGroup } from '@/lib/api/services/catalogueFacets';
import type { FacetOption } from './facetCounts';
import { orderSizeOptions } from '@/components/filters/sizeOrdering';

export const toggleCatalogueValue = (selected: string[], value: string) => selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value];

/** Missing/capped selections have an unknown count. Preserve exact raw values
 * so text search can distinguish stored case variants. */
export function catalogueFacetOptions(group: CatalogueFacetGroup | undefined, selected: string[], dimension: 'brand' | 'size', countsKnown: boolean): FacetOption[] {
  const options: FacetOption[] = (group?.options ?? []).map((option) => ({ ...option, count: countsKnown ? option.count : null }));
  for (const value of selected) if (!options.some((option) => option.value === value)) options.push({ value, label: value, count: null });
  return dimension === 'size' ? orderSizeOptions(options) : options;
}
