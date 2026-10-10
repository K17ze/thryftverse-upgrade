import type { FacetOption } from '@/components/search/facetCounts';

const normalize = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').trim().toLocaleLowerCase('en-GB').replace(/\s+/g, ' ');

/** Search only the available option labels; selection and catalogue filters
 * stay with their existing owners. Token matching tolerates accents and spacing. */
export function matchingFacetOptions(options: readonly FacetOption[], query: string): FacetOption[] {
  const terms = normalize(query).split(' ').filter(Boolean);
  return options.filter((option) => {
    const label = normalize(option.label);
    return terms.every((term) => label.includes(term));
  });
}

export function facetOptionSearchSummary(kind: 'brand' | 'size', matches: number, selected: number): string {
  const noun = `${kind}${matches === 1 ? '' : 's'}`;
  const result = matches ? `${matches} matching ${noun}` : `No matching ${kind}s`;
  return selected ? `${result} · ${selected} selected` : result;
}
