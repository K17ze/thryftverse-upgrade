# W29-C — Field vitals reporting path
Gaps: web/src/lib/vitals.ts persists Web-Vitals beacons tagged by product
surface (W28-G), but nothing reads the rows. Add the read path.
Backend: find where vitals beacons land (search for the vitals/telemetry route
+ table — likely analytics_events or a vitals table; check migrations for
'vital'/'perf'). Add GET /admin/metrics/vitals (admin-gated; find the admin
guard pattern) returning, per surface + platform: p50/p75/p95 for
lcp/inp/cls/fcp/ttfb over a ?window=24h|7d|28d, plus sample count. Percentiles
via percentile_cont in Postgres. No data → empty arrays, never fabricated.
Then: flip the perf CI job wiring — web/scripts/check-perf-budgets.mjs stays
static-manifest, but add a `vitals:report` npm script (web/scripts/vitals-report.mjs)
that hits the endpoint (env-configured base URL + token) and prints a table —
documented path for humans, not a fabricated gate. If no admin-metrics route
family exists, put it under the existing internal/admin route section of
backend/api/src/index.ts with the same auth pattern.
Verify: backend tests with a seeded vitals table (p75 math, window filter,
empty case); tsc clean.
