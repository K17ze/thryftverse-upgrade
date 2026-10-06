# W29-T6 — Polish batch (P3 audit findings)

## Items (each verified by the wave-29 surface audit; confirm before editing)

1. **PulseFeedSkeleton scrim tone** — `components/pulse/PulseFeedSkeleton.tsx:~17`: media block uses `bg-surface-alt` (light token) inside the dark `bg-scrim-ink` stage → light panel on dark feed. Use a scrim-toned placeholder consistent with the surrounding skeleton blocks.
2. **AgentsHub divide-y asymmetry** — `components/agents/AgentsHub.tsx:~172,208`: `divide-y` inside containers that become `xl:grid-cols-2` puts a top hairline on row-1 col-2 items with nothing above. Gate dividers to the single-column layout (e.g. `xl:divide-y-0` + per-item border strategy, or gap-based rhythm). Inspect the actual markup first.
3. **Poster progress interval churn** — `components/poster/viewer/usePosterWorkflow.ts:171-184`: effect deps include `progress`, so a new 50ms interval is created per tick. Refactor to a stable interval or rAF (track start time in a ref). Preserve: hold-pause, fixture `tick` latency simulation, AbortSignal cleanup semantics.
4. **Skeleton primitive convergence** — `components/verification/VerificationFlow.tsx:60-68` and `components/coown/PriceAlertsView.tsx:45-49`: hand-rolled `.skeleton` divs → shared `ui/Skeleton` component (match geometry).
5. **DemandList filled strip** — `components/verification/DemandList.tsx:107-128`: pending rows embed a filled `rounded-md bg-surface-alt`/`bg-danger-subtle` strip inside hairline rows. Flatten to plain text + inline action weight consistent with flat-list grammar — BUT if the filled strip is an action affordance that would lose affordance flat, keep a quiet 1px-outline variant instead. Judge in context.
6. **LiveNowCard radius budget** — `components/live/LiveNowCard.tsx`: 4 non-avatar radii in one component (sm/md/lg/xl). Consolidate to ≤2 while preserving media-vs-chrome role distinction.
7. **Focus idiom convergence** — ~10 sites use `outline-2 outline-text-primary` vs the house `focus-visible:ring-2 ring-brand` (~67 sites). Sites include `app/moodboards/page.tsx:218`, `components/coown/asset/diligence/diligenceTypes.tsx:107`, `components/closet/ClosetMediaMosaic.tsx:112`. Find all (`grep -rn "outline-text-primary\|outline-2" src/`), converge to the ring grammar where the outline is a focus indicator (skip genuine layout outlines). If a site's outline serves a different role, leave it and note why.
8. **Camera stroke ladder** — `components/visualsearch/VisualSearchCamera.tsx:202` (`border-3`), `components/media/CameraSheet.tsx:241` (`border-4`): outside the 1/2px field/focus ladder. These are camera shutter rings — if the ring is a deliberate control affordance, keep it but verify it reads intentional; if incidental, move to the ladder. Report your call.

## Ownership
Only the listed files. Do NOT touch TradeFormComposer.tsx, SegmentedControl importers, IconButton.tsx, ExchangeFormSection.tsx, LiveNowCard.tsx, or globals.css.

## Verify
`cd web && npx tsc --noEmit` clean; `npx eslint` touched files clean; `node scripts/anti-patterns.mjs` 0 violations.

## Report
Write `.flagship/wave29/T6-report.md` via heredoc: per-item status + your judgment calls. Return ≤10 lines.
