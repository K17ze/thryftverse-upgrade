# Wave 31 briefs — executed 2026-10-06

## 31-A DONE (orchestrator)
- 6 reviewable commits landed; `git status` clean. HEAD f0df0b10.
- `.gitattributes` LF-pins both token mirrors; `compile.mjs --check` is
  newline-insensitive (verified: passes against a fully-CRLF globals.css).
- `.flagship/**/*.md` un-ignored; evidence + curated dark baselines committed.
- Ephemeral run outputs now ignored (.next-*, audit-view run dirs, scratch).
- 8 queued contrast findings judged in writing in
  `.flagship/a11y-triage/manual-review-queue.md`: 2 groups PASS by worst-case
  computation; 1 group (warning-text on media scrim chips, dark 2.8:1 /
  light ~1.0:1 worst case) PROMOTED to a fix task — `--scrim-warning` token
  or scrim-text + non-colour cue.
- O25 verified already-closed: `platformChargePence(netPence)` excludes
  postage; constants single-sourced in orderPricing.ts.
- BLOCKED: migrations 346-354 (no Postgres — Docker daemon down).
- BLOCKED: 31-B live mode (same cause).

## 31-C Next 16.3 spike (worktree ../thryftverse-next16, branch feat/web-flagship-app-feel)
- Upgrade guide + codemods; build; route-smoke; `next analyze` before/after;
  cacheComponents + partialPrefetching on /, /search, /item/[id] only.
- Gate: adopt ONLY if every budget holds or improves; else record measured
  reason and stay 15.5.x. Report to .flagship/wave31/C-report.md IN THE
  WORKTREE so it merges with the spike.

## 31-D Chrome budget + navigation semantics
- Collapse-on-scroll-down / reveal-on-scroll-up for the second sticky row
  (feed bar) — hairlines not blur; useScrollDirection exists.
- aria-current sweep: DepartmentNav, rail navs, tabs, pager, breadcrumbs.
- NEW DETECTOR `chrome-budget` in a standalone file
  `web/scripts/_chrome-budget.mjs` (do NOT edit anti-patterns.mjs —
  orchestrator wires it): total pinned chrome <= a declared budget per
  surface; report format matching existing detectors.
- Token-declared budget: add `chrome` section to packages/tokens/tokens.json
  ONLY if a new token is genuinely needed; prefer reading existing values.

## 31-E Durable visual regression
- Extend committed baseline set to 16 surfaces x {dark, light}.
- visual-gate must restore from committed store; keep blocking with a
  documented approve path.
- Owns: web/scripts/visual-*.mjs, _visual-surfaces.mjs,
  research/audit-views/visual-baseline/**, ci-gates.yml visual job.
- Fixture mode is legitimate for baselines (documented in report).

## 31-F style={{ triage
- Classify all ~136 `style={{` sites in web/src into (a) computed geometry
  (legitimate), (b) token-replaceable, (c) defect.
- Fix (b) and (c); write classification JSON to
  `.flagship/wave31/style-triage.json` + standalone detector
  `web/scripts/_style-literals.mjs` (do NOT edit anti-patterns.mjs).
- EXCLUDE files owned by 31-D: web/src/components/layout/**, any
  DepartmentNav/pager/tabs/breadcrumb components, web/src/app/globals.css.
  Note needed edits there in the report instead of touching them.

## Follow-ups queued for orchestrator / wave-32
- `--scrim-warning` token + chip fix (from W31-A contrast judgments).
- W30-A report write-up (code landed, report missing).
- 31-B when Docker daemon is available; migrations 346-354 staging run.
