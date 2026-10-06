# Wave 33 — A report: mobile contrast token repairs (O30 follow-on)

Agent died mid-flight; the orchestrator verified and completed the remainder
(ratingStar usage ruling, audit per-pair bars, `--strict-contrast` gate flag).

## What the audit found → what was done

Source: `frontend/scripts/a11y-audit.mjs` (measured, both themes +
high-contrast + scrim-composited worst cases).

| Token | Was | Ruling / fix | Now |
|---|---|---|---|
| `textMuted` dark/light | #888 / #6C6C6C — 4.38:1 on `surfaceElevated` dark, 4.40:1 on `rowPressed` light | Nudged lighter/darker — body text must hold AA | #8C8C8C (5.48:1 surface, 4.62:1 elevated) / #6A6A6A (4.97/4.70/4.54) |
| `social` / `discovery` / `commerceTrust` dark | #9A6B7A / #B85566 / #4A7AC4 — 4.17/3.97/4.27:1 | Used as status-label text, not just icons → lifted same hue family | #AC8290 (5.57:1) / #CC7080 (5.44) / #6490D0 (5.65) |
| `antiqueGold` light | #C9A46A — 2.14:1 (below even 3:1 icon bar) | Darkened to same-hue gold | #8A6420 (~4.9:1) |
| `scrimTextTertiary` | 0.40 alpha — 2.28:1 worst-case | Chrome-only rung (borders/tracks) — raised to 0.60 with an explicit not-for-text contract in tokens.json + colors.ts | ~3.2:1 worst-case |
| `scrimDeltaPositive/Negative` | #158d41/#a22e2e, #3a9d5e/#852a2a — 1.2–1.7:1 on bright scrims | Same defect family as web's scrim-warning/danger — replaced with scrim-safe pale hues, theme-invariant | #C4F0D4 4.58:1 / #FFE0DA 4.63:1 worst-case |
| `DIRECTION_COLORS` up/down/flat | #1A6B3A/#8B2020/#A3A3A3 — 1.97–3.02:1 | Usage-verified: CoOwnCandleChart strokes/fills only (numeric text uses themed coown* tokens) → tuned to clear the 3:1 non-text bar on BOTH themes | #2F7F4A / #B04A44 / #888888 with documented ratios |
| `ratingStar` light | #C47A2E — 3.12:1 | **Ruled compliant**: icon-glyph only (`AppIcon name="star"`, `accessible={false}` in every consumer — ListingSellerRow, ProfileReviews, CoOwnIssuerCard, WriteReviewScreen). Non-text bar is 3:1. No value change; usage ruling recorded | unchanged |

## Audit script changes (orchestrator, completing the died agent's intent)

- Per-pair `bar` field: `accent-icon` group (`antiqueGold`, `ratingStar`)
  measured at the 3:1 non-text floor — the text-vs-icon usage distinction is
  now encoded in the gate, not just the report.
- New `--strict-contrast` flag: exits 1 iff any pair fails its applicable bar
  (heuristic hit-area/label legs stay advisory — `--strict` still gates those).
- Wired `frontend/package.json`: `a11y:audit` / `a11y:gate`; frontend-ci
  `a11y:gate` step is now **blocking** (measured set is green).

## Verified

- `node frontend/scripts/a11y-audit.mjs --stdout --strict-contrast` → exit 0,
  **0 of 204 pairs below their applicable bar** (was ~15 below AA-normal).
- `node packages/tokens/bin/compile.mjs --check` → PASS (all mirrors in sync).
- `cd frontend && npx tsc --noEmit` → 0 errors.
- `node web/scripts/anti-patterns.mjs` → 13/13 enforced clean.

## Follow-ups / honest notes

- Shared-token impact: `textMuted`, `commerceTrust*`, `antiqueGold`,
  `scrimTextTertiary`, `scrimDelta*` are in `packages/tokens/tokens.json` and
  recompiled into `web/src/app/globals.css` — web renders shift by ~4/255 of a
  channel on muted text and the touched accents. Sub-perceptual, but the
  committed VRT baselines will show a small sub-threshold drift bump on the
  next gate run — expected, approve via `visual:approve` after eyeballing.
- `a11y:audit` heuristic legs (hit-area candidates, label coverage) remain
  report-only — `--strict` promotion needs that backlog cleared.
- The contrast table is regenerable: `node frontend/scripts/a11y-audit.mjs`
  rewrites `.flagship/wave32/F-report.md` with current numbers.
