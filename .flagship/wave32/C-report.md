# Wave 32 — C report: accessibility-statement rot gate + a11y:triage in CI

Branch: `feat/product-detail-contract-media-device-closure`
Scope: open finding **O22** (a11y triage unmeasured in CI) and the unmeasured
"accessibility-statement rot" item. No builds or dev servers were run —
verified with `node --check`, direct script runs, and a YAML parse.

---

## Task 1 — `a11y:statement` (accessibility-statement rot gate)

**New script:** `web/scripts/_a11y-statement.mjs` — a cheap static check over
source text (no build, no browser), matching the `_style-literals.mjs` /
`_chrome-budget.mjs` detector conventions.

The statement lives at `web/src/app/accessibility/page.tsx`; the footer link
is `web/src/components/layout/Footer.tsx:48`
(`{ href: '/accessibility', key: 'links.accessibility' }` in the Help column
of `COLUMNS`).

The page makes four promises; the gate checks each against source text and
names the rotted promise on failure:

| Check id | Promise | Evidence today |
|---|---|---|
| `wcag-standard` | names a WCAG version + conformance level | `WCAG 2.2 Level AA` — `page.tsx:107` |
| `report-route` | links a route where a11y issues are reported | `href="/support"` in the "Tell us when something doesn't work" section — `page.tsx:187` |
| `review-date` | `Last reviewed:` parses and is ≤ 12 months old | `Last reviewed: 5 October 2026.` — `page.tsx:200` |
| `footer-link` | site footer still links to `/accessibility` | `Footer.tsx:48` |

Notes on the checks:

- **Date parser** accepts `5 October 2026`, `October 5, 2026`, and
  `2026-10-05` so a copy edit fails only on age, never on format. It fails on
  a missing marker, an unparsable date, a date > 12 months old (366-day
  limit), and a date > 7 days in the future (a review cannot be claimed
  ahead of itself; 7-day skew tolerates timezone drift).
- **Missing files** fail the promises they carry (page missing →
  `wcag-standard`, `report-route`, `review-date` all FAIL with "file is
  missing"; footer missing → `footer-link` FAILs) — a deleted statement is
  the worst rot, so it is reported as broken promises rather than a harness
  error.
- **Exit contract:** `0` clean · `1` a promise rotted — the failure output
  lists each rotted promise id with its reason, e.g.
  `FAIL  review-date … — "3 January 2025" is ~22 months old — statement is stale`.
- **npm script:** `"a11y:statement": "node scripts/_a11y-statement.mjs"`
  added to `web/package.json`.

Verified: `node scripts/_a11y-statement.mjs` → `PASS a11y-statement — 4/4
promises intact`, exit 0. Parser sanity-tested against all accepted formats,
a stale date, an unparsable date, and a missing marker.

## Task 2 — `a11y:triage` in CI

**Exit-code contract** (from `web/scripts/a11y-triage.mjs:368-370`):

- exit `0` — the scan ran to completion, *regardless of findings*;
  violations are triaged into `.flagship/a11y-triage/{triage.json,summary.md}`.
- exit `1` — only under the explicit `--gate` flag when critical/serious
  findings exist (manual release-gate form).
- exit `2` — harness failure: a scan verdict `ERROR`, every route `SKIP`,
  or the server never came up.

**Decision: blocking, no `continue-on-error`, no `--gate`.** The script
already exits cleanly — findings are non-blocking *by design inside the
script* (exit 0), and the only nonzero default-mode exit (2) means the
measurement itself failed. `continue-on-error` would mask exactly the rot
O22 complains about: a triage that stops running would stay green.
`--gate` was not added because blocking policy on findings belongs to the
`web-accessibility` job's narrower rule set; the triage harness widens the
lens (`best-practice` tag set, 9 routes) and its report is advisory
inventory. This is stated in a job comment in the YAML.

**New job `web-a11y-triage`** (`.github/workflows/ci-gates.yml`), mirroring
the `web-accessibility` job's environment since the scan needs the same
thing: `npm ci` → `playwright install --with-deps chromium` →
`npm run build` → `next start -p 3000` with curl readiness loop →
`BASE_URL=http://127.0.0.1:3000 npm run a11y:triage` → artifact upload
(`web-a11y-triage`, `.flagship/a11y-triage/`, 14-day retention,
`if: always()`). `status=$?; kill %1; exit $status` preserves the script's
exit code through the server kill, matching the visual-gate job's pattern.

**Statement gate in CI:** `npm run a11y:statement` added as a blocking step
in the existing `web` job, after "Chrome budget gate" and before "Build" —
it is static and needs no build. Its placement keeps all zero-cost gates
ahead of the build step.

**Drive-by fix:** the `a11y-triage.mjs` header comment claimed "CI is
deliberately not wired" — updated to describe the new job and its contract
so the comment does not itself rot.

---

## Files changed

- `web/scripts/_a11y-statement.mjs` — new, 134 lines
- `web/package.json` — added `a11y:statement` script
- `web/scripts/a11y-triage.mjs` — header comment updated (CI wiring now exists)
- `.github/workflows/ci-gates.yml` — `a11y:statement` step in `web` job;
  new `web-a11y-triage` job
- `.flagship/wave32/C-report.md` — this report

## Verification performed

- `node --check` clean on both touched scripts
- `npm run a11y:statement` → exit 0, all four promises verified against live source
- `package.json` parses as JSON
- `ci-gates.yml` parses as YAML (`yaml.safe_load`)
- Date-parser unit sanity: all accepted formats, stale, unparsable, missing
- No builds or dev servers run (shared checkout); `a11y:triage` itself was
  not executed — it requires `next build` + `next start` + Playwright, which
  CI provides

## Pre-existing working-tree changes (not mine)

`git status` showed prior modifications from the shared checkout — left
untouched: `.github/workflows/ci-gates.yml` (visual-gate exit-code
preservation at the old line ~258), `web/tsconfig.json`, and untracked
`.flagship/wave31/E-report.md`.

## Follow-ups for the parent agent

- If the triage backlog wants blocking teeth later, the promotion path is
  `--gate` (no `continue-on-error` is needed to drop — the job is already
  blocking on the harness).
- `.flagship/a11y-triage/` output dir predates this wiring (exists locally);
  the artifact upload makes it a CI-visible report now.
