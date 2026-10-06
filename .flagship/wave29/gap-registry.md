# Wave 29 gap registry — web/ (synthesized 2026-10-06 from tracks A/B/C/D)

| # | Sev | Gap | Evidence | Track |
|---|-----|-----|----------|-------|
| G1 | P0 | ~109 dead aspect-* rung classes emit zero CSS; skeletons collapse to 0 height (Pinterest-gate geometry failure) | B-report §2; globals.css has 0 --aspect-* keys; diff shows rungs replaced aspect-[4/5|3/4|4/3|16/10] literals | T1 |
| G2 | P1 | css-coverage.mjs exists but not wired into npm scripts/CI — the detector that catches dead classes | B-report §4 | T1 |
| G3 | P1 | ~28 hand-rolled circular icon buttons — IconButton lacks href/Link + filled on-media variant | B-report §2 | T2 |
| G4 | P1 | ~20 divergent inline-alert grammars; no ui/Notice; off-token /20-/30 opacity hacks | B-report §2 | T3 |
| G5 | P1 | Live autocomplete failure serves fixture TRENDING_SEARCHES/POPULAR_BRANDS unmarked | C-report §1.1 | T4 |
| G6 | P1 | Hardcoded "£54" entry price on co-own education band | C-report §1.2 | T4 |
| G7 | P2 | Checkout lacks guest wall — fails only at order-write | C-report §2 | T4 |
| G8 | P2 | SegmentedControl misfiled (13 importers, 6 domains); absent from DESIGN-SYSTEM.md | B-report §1 | T5 |
| G9 | P2 | Chip lacks onRemove/href → ~6 clones | B-report §2 | T5 |
| G10 | P2 | 34 files exceed ≤2-radius budget (worst TradeFormComposer, LiveNowCard) | B-report §2 | T5/T6 (top 2 only
