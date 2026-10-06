# W26-D — eBay MIND accessibility residuals (web, small-batch)

Evidence: eBay audit §2.8/§3 — combobox uses aria-controls not aria-owns, no aria-roledescription; TagField commits on comma; skip-link target uses main-content not mainContent/role=main; no :visited styling; applied-filter chips lack span+button+aria-describedby structure.

## Requirements

1. Combobox: `web/src/components/layout/HeaderSearchForm.tsx` (~:151-197) + `SearchAutocompleteDropdown.tsx` — add `aria-roledescription="autocomplete"` (or the exact MIND instruction string if the doc §2.8 specifies one — read it) on the input; keep aria-controls (ARIA 1.2 idiom, both are acceptable — note in report whether doc mandates aria-owns specifically; if it does, switch). ESC/ENTER semantics stay as-is unless the doc's contract requires collapse-on-ENTER.
2. TagField (`web/src/components/**/TagField.tsx`): ENTER commits the chip; comma no longer commits (comma inside the field stays text or is ignored per the doc's reasoning — eBay explicitly avoids comma-commit). Keep tag values containing commas working (paste support if present).
3. Applied-filter chips (`web/src/components/search/ActiveFilterChips.tsx` + `useResultsChips.ts`): adopt the chips-combobox markup — chip text in a `<span id>` and the remove control a `<button aria-label="Remove" aria-describedby={id}>` with aria-hidden glyph, per MIND. Keep the visual identical.
4. Skip-link contract: the global header contract wants `role="main"` on the landmark. `web/src/components/layout/AppShell.tsx` renders `<main id="main-content" tabIndex={-1}>` — add explicit `role="main"` (harmless redundancy for AT that needs it) — do NOT rename the id (other code anchors to it).
5. Visited-link colour: eBay spec row wants a visited state. Check globals.css for a `--link`/`--visited` token or add one at the semantic layer consistent with the palette (read the colour section first); apply `:visited` styling only to prose/content links (help/terms/PDP description links), not nav/chrome/tiles.

## Constraints
- All a11y attrs must be real behaviour, not decoration. No visual changes except visited links.
- Do NOT touch auction/live components, seller tables, checkout.
- Verify: web tsc + eslint clean on touched files; anti-patterns.mjs clean.
- Report: .flagship/wave26/D-report.md; return status, files changed, verification summary, concerns.
