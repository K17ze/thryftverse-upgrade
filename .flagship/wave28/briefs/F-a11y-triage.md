# W28-F — Automated AT triage harness (OATMEAL-adjacent)

Evidence: matrix row M — manual AT triage is the remaining a11y gap; we already have _a11y-grammar-probe.mjs (axe-core probe) as precedent.

## Requirements
- Investigate: web/scripts/_a11y-grammar-probe.mjs (axe usage precedent), existing test/CI wiring, playwright availability (C's report mentioned a live Playwright pass — check for @playwright/test or playwright dep in web/package.json).
- Build a real automated triage: a script that boots the web app (fixture mode), walks key routes (home, search, PDP, bag, checkout, sell, seller-hub, auctions, visual search), runs axe-core on each, and writes a triaged report (.flagship/a11y-triage/) with violations grouped by severity + rule + route. Deterministic, no network deps beyond local server.
- Wire it as an npm script (a11y:triage) + optionally a non-blocking CI job or documented manual gate.
- Fix any trivial violations it surfaces on first run (target: critical/serious = 0 if achievable in-scope; report the rest honestly).
