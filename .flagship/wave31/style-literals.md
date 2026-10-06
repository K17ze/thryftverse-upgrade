# wave31 — style-literals gate run (2026-10-06)

Scope: `web/src/**/*.{ts,tsx}` (1597 files) minus wave31 exclusions · detector: `web/scripts/_style-literals.mjs` · allowlist: `.flagship/wave31/style-triage.json` class-a entries
Triage authority: `.flagship/wave31/style-triage.json` — every style={{ site is classified a (computed geometry, kept) · b (token-replaceable, fixed) · c (defect, fixed).

## style-literals — 0 violations · PASS

_inline style={{ site not recorded as a class-a exemption_

## Refinement notes

- 133 in-scope style={{ sites scanned; 134 class-a exemptions on record; 0 sites lacked an exemption.
- Scope exclusions applied before the allowlist check: `components/layout/**`, DepartmentNav/pager/tab/breadcrumb component basenames, feed-bar (ControlBar/Pill) files under `components/home/**`. Those files are owned by another agent.
- A site passes only when an exact `file:line` class-a entry exists. Fixed class-b/c sites pass vacuously — the inline style is gone, so nothing is scanned.
