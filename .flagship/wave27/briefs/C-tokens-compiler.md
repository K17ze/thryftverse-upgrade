# W27-C — @thryft/tokens compiled package

Evidence: doc-01 + pinterest audit — flagship token architecture is a compiled primitive→semantic→component package consumed identically by web + native; ours is hand-authored CSS custom properties + hand-mirrored mobile constants (drift risk, no component layer).

## Scope
- Investigate: web/globals.css token blocks, mobile theme constants (frontend/src/theme or design), tailwind config, any existing build scripts.
- Build a minimal real compiler: single source token file (JSON/TS) → generated CSS vars (web) + generated TS constants (mobile) with a checksum/consistency test. Do NOT rewrite the whole token surface — compile the highest-drift-risk set first (colors, radius, spacing, motion, opacity) and wire CI to fail on hand-edit drift.
- Keep runtime output byte-compatible where feasible; document intentional changes.
