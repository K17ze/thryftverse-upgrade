# W28-G — Performance budgets + gate

Evidence: matrix row L — real CWV beacons exist (lib/vitals.ts) but no per-surface budgets and no regression gate.

## Requirements
- Investigate: lib/vitals.ts (what's measured/beaconed), web build outputs (next build manifest, route sizes), existing CI gates (.github/workflows/ci-gates.yml).
- Deliver: (a) a budgets config (per-surface: LCP/INP/CLS thresholds + JS payload budget per route group), (b) a check script that enforces the STATIC side (route JS bundle size vs budget from the Next build manifest — run after `next build`), (c) a field-data side: a vitals reporter that tags beacons with the surface and a query/repor
