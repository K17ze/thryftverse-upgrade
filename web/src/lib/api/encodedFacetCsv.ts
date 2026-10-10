/** Encode each opaque facet value before joining; the query serializer adds
 * the outer URL encoding. A comma or percent sign inside a name is data. */
export const encodeFacetCsv = (values: readonly string[] | undefined): string | undefined =>
  values?.length ? values.map((value) => encodeURIComponent(value)).join(',') : undefined;
