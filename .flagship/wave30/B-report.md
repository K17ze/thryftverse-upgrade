# W30-B — Field-perf gate + detector residuals

## 1) `npm run vitals:gate` — field CWV gate (new)

- `web/scripts/vitals-gate.mjs` — sibling to `vitals-report.mjs`, same env
  pattern (`VITALS_API_BASE_URL` → `NEXT_PUBLIC_API_BASE_URL`,
  `VITALS_ADMIN_TOKEN` → `API_SECURITY_ADMIN_TOKEN`), same
  `GET /admin/metrics/vitals?window=24h|7d|28d` read path.
- Compares each surface/platform group's **p75** for `lcp`/`inp`/`cls`
  against that surface's field target in `web/perf-budgets.json`
  (`lcpMs`/`inpMs`/`cls`, falling back to `defaults`). `fcp`/`ttfb` have no
  field budget and are not gated; unobserved metrics are skipped, never
  fabricated.
- Exit contract (verified against a local stub API):
  - `0` — every observed surface/metric within budget (clean run verified:
    3 checks, all `ok`).
  - `0` — `items` empty: prints "no field data — nothing beaconed in the
    window … Failing open: an empty report is the honest state until real
    traffic exists." Fail-open is documented in the script header.
  - `1` — breaches listed on stderr (verified: `home/web lcp p75=3200ms >
    2500ms` printed under `BREACH` + a stderr breach list).
  - `2` — missing env, unreachable API, or auth failure (verified: missing
    `VITALS_API_BASE_URL` → 2; 401 → 2). Also 2 if `perf-budgets.json` is
    absent — a gate with no budgets cannot judge.
- `web/package.json` — `"vitals:gate": "node scripts/vitals-gate.mjs"`.
- `.github/workflows/ci-gates.yml` — new non-blocking step
  "Field vitals gate (non-blocking)" in the `web-perf-budget` job after the
  static `perf:budget` step: `continue-on-error: true`, env wired from
  `vars.VITALS_API_BASE_URL` / `secrets.VITALS_ADMIN_TOKEN` (unset → script
  exits 2 and the step stays report-only). Promote by dropping
  `continue-on-error` once traffic and the secrets exist; the job comment
  now reflects that the field gate exists.

## 2) Detector-14 advisory hit — resolved, `WARN aria-label-text-mismatch 0`

`web/src/components/inbox/GroupInfoHero.tsx` (~L117): the description button
carried `aria-label="Group description"` while its only literal visible text
was "Edit" (`{conversation.description}` is dynamic, unverifiable to the
static heuristic — and more importantly the aria-label replaced the
accessible name entirely, so AT announced neither the description content
nor the Edit affordance).

Fix (what the control actually does): `aria-label={canEdit ? 'Edit group
description' : undefined}` — for editors the name states the real action and
agrees with the visible "Edit" affordance; for non-editors (button inert,
`cursor-default`, no `onClick`) the label is dropped so the accessible name
comes from the description text itself. `npx tsc --noEmit` clean.

## 3) Detector-13 stack bug — fixed; 1 real violation surfaced, documented

Bug: the closing-tag branch did `stack.lastIndexOf(tag)` — comparing a tag
STRING against stack entries shaped `{tag, live}`. Always `-1`, so the stack
never popped and `live` stuck for the remainder of each file once any live
region opened: every later `aria-busy` read as inside a live region
(under-report).

Fix (`web/scripts/anti-patterns.mjs`, detector-13 closing branch only —
backward scan on `.tag`, same shape detector-14 already uses; no other
detector touched):

    let at = -1;
    for (let k = stack.length - 1; k >= 0; k -= 1) {
      if (stack[k].tag === tag) { at = k; break; }
    }
    if (at >= 0) stack.length = at;

Re-run delta: `busy-without-live-region` went `PASS 0` → `FAIL 1`.

Newly surfaced hit (real violation — evidence, not fixed here because
`web/src/**` triage is owned by agent F):

- `web/src/components/pdp/PdpRails.tsx:209` —
  `<section className="border-t border-border-subtle py-6" aria-busy
  aria-hidden>` — the in-flight similar-rail skeleton band. `aria-hidden`
  removes the subtree from the a11y tree entirely, so `aria-busy` is dead
  decoration that announces nothing (the detector's own first option). The
  honest fix for the owning agent is to drop `aria-busy` (matching the
  `isLoading` skeleton at L92, which carries neither attribute) — or, if the
  loading state should be announced, un-hide it and give it `role="status"`
  per the wave28 skeleton conversion. It was previously masked: earlier in
  the same file, `<p role="status">` at L109 left `live` stuck on the
  never-popping stack, so every later `aria-busy` read as inside a live
  region.

Register status after this pass:

    FAIL busy-without-live-region 1        ← the documented residual above
    WARN aria-label-text-mismatch 0        ← hit resolved
    WARN duplicate-h1-tile-title 0
    11/12 enforced detectors clean — 1 violations (exit 1)

The exit-1 is now a true signal of exactly one real violation, owned by the
`web/src` triage track — not a detector defect.

## Verify

- `node scripts/anti-patterns.mjs` → output above (exit 1 on the one
  documented real violation; `aria-label-text-mismatch` WARN 0).
- `node scripts/vitals-gate.mjs` → exit 0 with the "no field data" note on
  an empty window; exit 1 with listed breaches when over; exit 2 on
  missing env / 401 / unreachable API (all four verified against a local
  stub server).
- `npx tsc --noEmit` in `web/` → clean.
