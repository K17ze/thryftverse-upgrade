# wave32 — rgba-literals triage run (2026-10-06)

Scope: `web/src/**/*.{ts,tsx}` (1593 in-scope files of 1599) · detector: `web/scripts/_rgba-literals.mjs` · triage authority: `.flagship/wave32/rgba-triage.json` · report-only (always exits 0)
Every rgba(/hsla(/rgb(/hsl( occurrence is classified: a = legitimate computed/translucent colour · b = token-replaceable backlog · c = defect backlog. Class-b/c sites still render the literal — the fix wave replaces them; un-triaged sites need a classification before that wave can plan.

## rgba-literals — 0 actions outstanding · WARN (report-only)

_rgba()/hsla()/rgb()/hsl() literal without a class-a triage exemption_

## Refinement notes

- 7 colour-function occurrences scanned across 1593 in-scope files; 7 covered by class-a exemptions; 0 outstanding (class-b/c backlog or un-triaged).
- Scope exclusions applied before the triage check: `theme/tokens.ts`, `lib/motion/tokens.ts`, `lib/accent/accent.ts`, `lib/tokens/**` (token tier — the literals ARE the tokens), satori/OG-image basenames (`icon`/`apple-icon`/`opengraph-image`/`twitter-image` — ImageResponse has no class system) and `app/manifest.ts` (platform metadata). 60 of the 67 raw occurrences sit inside the excluded token tier.
- Report-only by design: exit is always 0 while the class-b/c backlog exists. Promotion path: land the fixes, then move the check into anti-patterns.mjs as an enforced register entry next to `raw-hex-in-component`.
- Intended npm wiring (web/package.json is a shared file — not added in this wave): `"rgba:triage": "node scripts/_rgba-literals.mjs"`.
