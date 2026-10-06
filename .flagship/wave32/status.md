# Wave 32 — reconciliation status

Wave dispatched against the open-findings register (O1/O4/O8/O21–O23/O28/O30)
after wave 31's A–F landed. All tracks committed on
`feat/product-detail-contract-media-device-closure`.

## Track ledger

| Track | Scope | Result | Commit |
|---|---|---|---|
| 32-A | App-feel O1 | `lib/transitions.ts` view-transition seam (opacity-only crossfade, `--motion-duration-medium-1`, reduced-motion triple-gated, async-commit-aware) + 8 opt-in nav sites; prefetch audit → deliberate zero (per-listing SSR would N-amplify renders; `loading.tsx` partial-prefetches) | committed |
| 32-B | Media dims O4 | Optional width/height + cover dims threaded contracts→services→renders; `AppImage` derives box from dims; declared rungs always win; PDP stage/lightbox per-frame dims; detector 16 `media-intrinsic-dims-ignored` report-only @ 0 hits. No fabricated dims. | committed |
| 32-C | Statement rot + triage CI | `_a11y-statement.mjs` (4 promises, blocking in web job); `web-a11y-triage` CI job — blocks on harness failure, findings advisory by design | committed |
| 32-D | Dead code + docs | O23 closed **stale** (files never in history); DESIGN-SYSTEM.md component specs filled from real implementations; unpromoted-gate inventory | committed |
| 32-E | rgba literals O4b | 67 occurrences, **all legitimate** (token tier + computed alpha + colour swatches). `_rgba-literals.mjs` report-only + `rgba:triage` + CI step | committed |
| 32-F | Mobile a11y O30 | `frontend/scripts/a11y-audit.mjs` — measured WCAG contrast on real token tables (both themes + high-contrast + scrim-composited) + hit-area/label heuristics. **Found real failures** → 33-A | committed |
| 32-G | Search eval O8 | Corpus 22→35 listings, 16→58 judged queries; blocking `eval:search` in backend-ci; surfaced 2 real overmatches (`men`→women, `tote`→Toteme) → 33-C | committed |
| Orchestrator | Wiring + follow-ups | `useDockScrollPad` closes the last chrome-budget WARN (PDP/auction 143px union, checkout 77px); CheckoutAside enclosed-flow dead gap fixed; `Next 16.3` verdict committed (HOLD) | committed |

## Wave 33 dispatched (in flight)

- **33-A** — mobile contrast token repairs (the F-report failures, with per-token usage rulings; shared-token edits flagged for web-baseline re-approval).
- **33-B** — `VerificationRecord` design spec (O3 P0 — implementable spec doc, no code).
- **33-C** — search word-boundary fix for the G-found overmatches.
- **33-D** — mobile long-press visual-search parity (O8 second leg).
- **33-E** — rolling discovery-diversity metric (O12).

## Still blocked / open

- **31-B**: Docker daemon down → migrations 346–354 + live route smoke unverified.
- `--strict-contrast` promotion on `a11y:audit` waits for 33-A green.
- `visual-gate` light drift on browse-1440 / collections-1440 — sub-threshold, watch.
