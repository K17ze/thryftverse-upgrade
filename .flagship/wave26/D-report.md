# W26-D — eBay MIND accessibility residuals — report

**Status: COMPLETE.** All five requirements implemented; tsc + eslint + anti-patterns clean.

Evidence contract read first: `docs/research/uiux-parity-2026-10/02-competitor-ebay.md` §2.8 (MIND patterns) and §3 spec rows 233–237.

## Changes

### 1. Combobox — `web/src/components/layout/header/HeaderSearchForm.tsx`
- Added `aria-roledescription="Use up and down arrow keys to navigate combobox options. Combobox options may change based on input."` — the **exact instruction string MIND §2.8 recommends** ("screen readers don't convey combobox operation").
- Added `aria-owns={SEARCH_LISTBOX_ID}` alongside the existing `aria-controls`. **Note on the brief's question:** the spec row (§3, line 233) mandates `aria-owns` in the checklist — eBay's combobox deliberately follows **ARIA 1.0** where `aria-owns` is the required relationship. Both attributes now point at the same listbox id, covering 1.0 and 1.2 parsers (a standard belt-and-braces idiom; no conflict).
- ESC/ENTER semantics unchanged. MIND says "ENTER collapses the listbox, submits only with `autoSelect`" — our combobox behaves as the autoSelect variant: ENTER on a highlighted option selects it; ENTER otherwise submits the search. Kept as-is per the brief.

### 2. `web/src/components/search/client/SearchAutocompleteDropdown.tsx`
- Added `tabIndex={-1}` to the `role="option"` `<button>`s. MIND: "focus stays in the textbox always" — the buttons were natively tabbable, which broke the pseudo-focus contract (Tab would land inside the listbox). Sibling `layout/SearchSuggestions.tsx` already enforces this via `optionProps.tabIndex = -1`; this aligns the search-page dropdown to the same contract. Pointer/mouse activation unaffected (`onMouseDown` still prevents blur and `onClick` still fires).

### 3. TagField — `web/src/components/sell/TagField.tsx`
- Removed `e.key === ','` from the commit branch — **ENTER is now the sole commit key** (MIND: "There may be a tendency to consider using a comma to fire off the creation of a chip. The current guidance is to avoid doing so."). A typed comma stays literal text in the field; `parseTagInput` still splits commas/whitespace at commit, so pasted comma-separated lists keep working.
- Adopted MIND chip markup on the tag chips (TagField is literally a chips-combobox): tag text lives in `<span id={textId}>`, the remove control is `<button aria-label="Remove tag" aria-describedby={textId}>` (announces "Remove tag, vintage"). The `#` sigil sits outside the described node as an aria-hidden sibling — referenced nodes are read including aria-hidden content, so keeping it inside would announce "hash vintage".
- Added `aria-owns` + the same MIND `aria-roledescription` to the combobox input (it already had `role="combobox"`, `aria-controls`, `aria-activedescendant`).

### 4. Applied-filter chips — `web/src/components/search/ActiveFilterChips.tsx` + `useResultsChips.ts`
- Restructured each chip from a single whole-pill `<button>` to MIND markup: container `<span>` pill → `<span id={textId}>` chip text → `<button aria-label="Remove" aria-describedby={textId}>` with the × glyph aria-hidden (`Icon` already sets `aria-hidden` when unlabelled). Visual identical: same pill classes, same hover lift (`hover:bg-surface-raised` kept on the pill container — the sanctioned chip grammar in globals.css), same focus handoff (`pendingFocus` + `querySelectorAll('button')` still resolves the remove buttons in order).
- `ResultsChip.ariaLabel` → renamed to `context`. `useResultsChips` now emits short facet context (`'condition filter'`, `'size filter'`, …) rendered as an sr-only suffix *inside* the described span, so AT hears "Size M — size filter" / "Good — condition filter" — the group-aware context from the old aria-labels is preserved without a redundant "Remove …: X" name + description. `ariaLabel` was only produced by `useResultsChips` and consumed by `ActiveFilterChips`; `RefinedResults` (W26-F) does not touch the field — no cross-agent breakage.
- Behavioural note: only the × removes a chip now (previously the whole pill). That is exactly the MIND structure — the brief mandates it.

### 5. Skip-link contract — `web/src/components/layout/AppShell.tsx`
- Added explicit `role="main"` to all three `<main id="main-content" tabIndex={-1}>` renders (chromeless, gate-spinner, standard). id untouched — other code anchors to `main-content`; MIND wants `id="mainContent"` but the brief explicitly keeps our id, and `role="main"` + `tabIndex={-1}` is the AT-relevant part.

### 6. Visited links — `web/src/app/globals.css`
- New semantic token `--link-visited`: light theme uses eBay's exact `--color-foreground-link-visited` pink-600 `#A51359` (~7.4:1 on white); dark theme lifts the same hue family to `#D77FA4` (~7:1 on `#0A0A0A` — pink-600 is ~1.6:1 there, unusable). Mapped as `--color-link-visited` in `@theme inline`.
- New rule: `main p a:visited { color: var(--link-visited); }` — scoped to prose/content links (help/terms/privacy/buyer-protection copy, PDP description). Nav columns, header, footer and tile anchors never sit inside `main p`, so chrome is untouched. Unlayered so it wins over `text-*` utilities on those links. No other rules touched.

## Verification
- `npx tsc --noEmit` — clean (0 errors).
- `npx eslint` on all six touched files — clean.
- `node scripts/anti-patterns.mjs` — 11/11 enforced detectors PASS, 0 violations (report written to `.flagship/wave26/D-anti-patterns.md`).

## Concerns / handoffs
- `SearchField.tsx` (the canonical search input feeding `SearchAutocompleteDropdown` via `SearchHeaderBar`) is outside my scope — it lacks `aria-roledescription`/`aria-owns` on its combobox input. W26-F should mirror the same three attributes there for full parity.
- `layout/CommandPalette.tsx` also renders `role="combobox"` (line ~198) — same optional follow-up.
- The visited rule covers `p`-level prose links; content links inside `li`/`dl` are deliberately out of scope to avoid restyling list-row/tile anchors in main.
- Diff note: several touched files carry pre-existing uncommitted wave changes from other agents — my hunks are additive only.
