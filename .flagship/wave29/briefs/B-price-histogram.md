# W29-B — Price histogram buckets for the range slider
W28-B shipped the dual-thumb slider but honestly skipped buckets (no endpoint).
Build the endpoint + wire it.
Backend: add a price-histogram facet to the existing search/browse query path
— find where facets/counts are computed (backend/api/src/routes or lib around
searchExtended / search.ts). Shape: GET param `priceHistogram=buckets:20` on
the same endpoint that already honours min/max/category/q, or a dedicated
GET /search/price-histogram accepting the same filter params (choose whichever
the codebase structure favours — look at how other facets are served first).
Rules: bucket width derived from actual min/max of the filtered result set;
integer-pence boundaries; cap 30 buckets; return counts per bucket; empty/degen
range → { buckets: [] }. Cache alongside existing facet caching if one exists.
Web: web/src/components/filters/PriceRangeField.tsx — fetch histogram with the
current facet state (minus min/max so the slider shows full domain), render
thin bars behind the track inside the slider rail (BarChart-style, 1px gaps,
muted tone, selected-range emphasised). Keep all existing keyboard/URL
behaviour. Degrade: no histogram data → plain slider (current render). Do NOT
fabricate a histogram client-side.
Verify: backend tests for bucket math edge cases (empty set, single price,
min==max, >30-collapse); web tsc; anti-patterns 12/12.
