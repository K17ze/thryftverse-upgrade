# W30-B — Field-perf gate + detector residuals

1) `npm run vitals:gate` — new web/scripts/vitals-gate.mjs sibling to
vitals-report.mjs: fetch /admin/metrics/vitals (same env pattern), compare
each surface's p75 against web/perf-budgets.json thresholds, exit 1 listing
breaches; exit 0 (with a clear "no field data" note) when items is empty —
fail-open until traffic exists, documented in the script header. Wire a
non-blocking CI step calling it (find the perf CI job in .github/workflows).

2) Fix the ONE detector-14 advisory hit: web grep report for
`aria-label-text-mismatch` — components/coown or groups GroupInfoHero.tsx
~L117: a button labelled "Group description" whose only visible text is
"Edit". Fix honestly: rename the aria-label to match the visible affordance
("Edit group description") or add the visible text — whichever the control
actually does. Run node web/scripts/anti-patterns.mjs → expect WARN 0.

3) Fix detector-13's latent stack bug (E's finding): in
web/scripts/anti-patterns.mjs the busy-without-live-region detector uses
`stack.lastIndexOf(tag)` on objects {tag, live} — always -1, stack never
pops, `live` sticks once set and can under-report. Fix the scan to pop
correctly (backward scan or tag field compare). Re-run; report any
newly-surfaced hits honestly — if it surfaces real violations, fix them or
document with evidence.

Verify: node scripts/anti-patterns.mjs output; vitals-gate exits 0 on
empty; tsc clean.
