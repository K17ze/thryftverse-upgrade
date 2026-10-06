# W28-H — Search-eval harness (Q axis)

Evidence: matrix row Q — vitals beacons + experiments + guardrail engine exist; no diversity/search-eval/guide telemetry.

## Requirements
- Investigate: backend search path (/search/listings, searchExtended), what telemetry exists, any eval precedent in scripts/.
- Deliver `eval:search` script: a fixed relevance query set (judged pairs — seed a small honest set of queries with expected-must-contain categories/brands, derived from real taxonomy/fixtures, not invented metrics) that runs against the search endpoint/service and reports precision-style scores + regression diff vs a stored baseline. Label outputs as corpus-eval, not production quality.
- Store baseline JSON; script exits nonzero on regression beyond tolerance.
