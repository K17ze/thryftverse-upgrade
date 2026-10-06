# W29-E — Two small truth/accessibility residuals
1) 14th advisory detector (from matrix Track-I remaining): visible-text vs
aria-label mismatch — web/scripts/anti-patterns.mjs. Heuristic detector:
flag elements with aria-label that shares NO significant token with their
rendered inner text where both exist (skip icon-only buttons with no inner
text — those are fine). Advisory mode: report, don't fail — follow the
existing detector structure (see busy-without-live-region detector 13 for the
advisory pattern). Add report rows to the output md.
2) Mobile accessibility statement link (matrix Track-I remaining): web has
/accessibility (W28-I4). Find the mobile help/settings surface
(frontend/src/screens — look for Help/Settings screens and how external/web
links are opened; there may be a pattern for opening web URLs vs in-app
screens). Add an "Accessibility" row linking to the web /accessibility page
(absolute site URL from config/env, same pattern as existing external links —
grep for existing https:// links or a WEB_BASE_URL constant). If an in-app
statement exists instead, link to that. No fabricated promises — just the
link row.
Verify: node web/scripts/anti-patterns.mjs runs + advisory detector produces
sensible output on current tree; frontend tsc clean.
