import type { CatalogueFacetGroup } from '@/lib/api/services/catalogueFacets';
import type { FacetOption } from './facetCounts';
import { orderSizeOptions } from '@/components/filters/sizeOrdering';
import { titleCaseFacetLabel } from '@/components/filters/filterTypes';
import { COLOR_VOCAB } from '@/components/visualsearch/visualSearchTypes';

/** lowercase colour name → vocabulary swatch — server-declared colour
 *  values that match the shared vocabulary render the same swatch dot the
 *  client-side path uses; values outside it carry no swatch (honest: the
 *  vocabulary has no pixel to claim for them). */
const COLOUR_SWATCHES = new Map(
  COLOR_VOCAB.map((c) => [c.name.toLowerCase(), `rgb(${c.rgb[0]}, ${c.rgb[1]}, ${c.rgb[2]})`]),
);

export const toggleCatalogueValue = (selected: string[], value: string) => selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value];

/** Missing/capped selections have an unknown count. Preserve exact raw values
 * so text search can distinguish stored case variants.
 *
 * Colour/material decoration (migration 418): the generated columns store
 * lowercased values, so server option labels are title-cased for display —
 * the VALUE stays the stored lowercase string the server binds. A declared
 * colour that matches the shared vocabulary also carries its swatch. */
export function catalogueFacetOptions(
  group: CatalogueFacetGroup | undefined,
  selected: string[],
  dimension: 'brand' | 'size' | 'colour' | 'material' | 'category',
  countsKnown: boolean,
): FacetOption[] {
  const decorate = (option: { value: string; label: string; count: number }): FacetOption => {
    if (dimension === 'colour') {
      const swatch = COLOUR_SWATCHES.get(option.value.toLowerCase());
      return { ...option, label: titleCaseFacetLabel(option.label), count: countsKnown ? option.count : null, swatch };
    }
    if (dimension === 'material') {
      return { ...option, label: titleCaseFacetLabel(option.label), count: countsKnown ? option.count : null };
    }
    return { ...option, count: countsKnown ? option.count : null };
  };
  const options: FacetOption[] = (group?.options ?? []).map(decorate);
  // Selected values the server didn't return (capped, or seeded from a URL
  // before the facet loaded) stay visible so they can be deselected. Their
  // label follows the same decoration so a re-render never flips casing;
  // the count stays unknown — the server didn't state one for this value
  // under the current scope.
  for (const value of selected) {
    if (!options.some((option) => option.value === value)) {
      options.push({
        value,
        label: dimension === 'colour' || dimension === 'material' ? titleCaseFacetLabel(value) : value,
        count: null,
        swatch: dimension === 'colour' ? COLOUR_SWATCHES.get(value.toLowerCase()) : undefined,
      });
    }
  }
  return dimension === 'size' ? orderSizeOptions(options) : options;
}
