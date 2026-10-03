# Wave 18 · Task A — Accessibility depth vs APG/competitor bar

Status: **DONE_WITH_CONCERNS** (one concern: pre-existing committed state — see §0)
Scope: `components/{layout,ui,home,explore,bundle,collections}` — out-of-scope dirs audited for report only.

---

## 0. Repo-state finding (orchestrator attention)

A prior execution of this task was already partially committed: HEAD (`454ecd18`, labelled "wave 17") contains `src/components/ui/rovingTabindex.ts` plus roving-tabindex + `role="listitem"` fixes in `HomeControlBar.tsx` and `FeedCategoryPills.tsx` — byte-identical (verified via `git hash-object` vs `git rev-parse HEAD:`) to the implementation this wave produced independently. The working tree had been rolled back to pre-change state for those files (they showed ` M`/` D` at session start); my edits restored them to the committed state, so they now show **no diff**. All remaining work below is new vs HEAD and shows as modified.

---

## 1. Skip-to-content — ✅ ALREADY SATISFIED (audit gap was a grep miss)

The "verified gap" is incorrect: a skip link exists in `web/src/app/layout.tsx:92-97` (committed in `244d242a`). The audit's case-sensitive `grep 'skip'` missed it because the source contains no lowercase `skip` — the hiding mechanism is `absolute -left-[9999px]` → `focus:left-4`, not an `sr-only` class.

Verified against Vinted/eBay/GOV.UK grammar:
- First focusable element: first child of `<body>`, before `AccessibilityPrefs`/`Providers`/`AppShell`.
- Visually hidden until focus; single link; token-styled on focus (`rounded-md border-border bg-surface-elevated text-text-primary shadow-floating`, `z-toast` above the sticky header).
- Target `#main-content` exists in **all three** `AppShell` branches (chromeless, gate-spinner, standard shell) with `tabIndex={-1}` (`AppShell.tsx:95,111,132`), so fragment navigation moves focus, not just scroll.
- Placement in root layout is strictly better than inside AppShell — it also covers chromeless `/auth` and gate routes. **No second link added** (duplicates would be a regression). `app/layout.tsx` is outside my ownership — no edit needed or made.

## 2. Landmarks — ✅ mostly already good; footer columns improved

| Surface | Before | Now |
|---|---|---|
| `DepartmentNav` | `<nav aria-label={chrome.aria.primaryNav}>` | unchanged — correct |
| `HeaderDepartmentRail` (md–lg) | `<nav aria-label={chrome.header.departments}>` | unchanged — correct |
| `MobileTabBar` | `<nav aria-label={chrome.aria.primaryNav}>` | unchanged — correct |
| `Footer` mobile legal | `<nav aria-label={chrome.footer.legalAria}>` | unchanged |
| `Footer` desktop columns | bare `<div>` + `<h3>` | each column now `<nav aria-labelledby>` bound to its `<h3 id>` (GOV.UK footer grammar — landmark nav can jump to a section) |
| `BundleTray` | `<aside aria-label="Bundle summary">` | unchanged — correct |
| `BundleUpsellRow` filter row | `<nav>` wrapping toggle chips | **changed to `role="group"`** — chips filter, they don't navigate; nav was a mis-landmark |
| `BundleUpsellRow` item rail | `role="list"` unlabeled | added `aria-label="More items from @seller"` |

Out-of-scope (report only): `search/RefinedResults.tsx:220` already has `<aside aria-label="Refinements">` ✓; `inbox/ConversationList.tsx:115,132` has `<aside aria-label="Conversations">` ✓; `inbox/ChatPanel.tsx:63` labels the conversation region ✓. No action needed there.

## 3. Roving tabindex — ✅ implemented

- `ui/Tabs.tsx` already had full APG tablist grammar (roving tabindex, arrows+Home/End with automatic activation, tab↔panel id pairing). Unchanged — its activation semantics differ, so it keeps its own handler.
- New shared helper `ui/rovingTabindex.ts`: `rovingTabIndex(index, focusIndex)` + `onRovingKeyDown` — one tab stop per widget group, Arrow/Home/End move focus within (wraps), **RTL-aware** (ArrowLeft/Right flip under `direction: rtl`). Move-focus-only: chips commit on Enter/Space, so traversal never re-filters a feed mid-arrow.
- Applied: `HomeControlBar` signal-chip row (tab stop = active signal, else first), `FeedCategoryPills` (tab stop = active department, else "All"), `BundleUpsellRow` filter row (single roving order: sizes → categories → Clear; tab stop = first active filter).
- `CreateCollectionSheet` privacy `role="radiogroup"`: was two tab stops, no keys → now APG radio grammar (roving tabindex on the checked option; arrows/Home/End select AND focus).
- `SearchSuggestions`: options (incl. the brand `Chip` buttons, which are real `<button>`s) now carry `tabIndex={-1}` — combobox grammar keeps focus in the field via `aria-activedescendant`; the "remove recent" button stays tabbable by design.

## 4. Focus-visible — ✅ the gap was component-side suppression, not the global rule

`globals.css:403-408` does cover all natively-focusable elements (`:focus-visible { outline: 2px solid var(--brand) }` + `:focus:not(:focus-visible) { outline: none }` for mouse) plus an explicit text-input rule at :415-422. The "0 focus-ring hits" audit missed the mechanism: the ring is global, so components need **no** focus classes — they only break it when they suppress it. `focus:outline-none` (class+:focus specificity 0,2,0) beats the `:where(...)`/bare `:focus-visible` rules — it killed the keyboard ring wherever used. Removed from:

- `layout/DepartmentNav.tsx:177` (flyout links — they keep `focus:bg-row` + the ring now)
- `layout/AccountMenu.tsx:102,122,139` (menuitems)
- `layout/header/HeaderSearchForm.tsx:197` (search input — keeps `focus:border-border`/`focus:bg-surface-raised` for mouse)
- `layout/CommandPalette.tsx:204` (palette input)
- `collections/CreateCollectionSheet.tsx:96` (name input — keeps `focus:border-text-muted`)
- `collections/EditCollectionSheet.tsx:89,104` — unconditional `outline-none` + weaker `focus:ring-1` → dropped both; the global 2px `:focus-visible` ring is now the single grammar.

No other suppressions or non-native pressables found in scope (`home`, `explore`, `bundle`, `collections`, `layout`, `ui` greps clean). Interactive elements in scope are all native `<button>`/`<a>`/`<input>` — covered by the global rule once unsuppressed.

Out-of-scope note for orchestrator: the same `focus:outline-none` / `outline-none` suppression pattern exists in `wallet/`, `checkout/`, `pdp/`, `settings/`, `inbox/`, `auctions/`, `moodboard/`, `look/`, `search/` inputs and menu rows (~30 hits). Same one-token removal fixes each; left untouched per ownership.

## 5. aria-current / aria-expanded / aria-hidden — ✅ verified

- `aria-current="page"`: `DepartmentNav`, `HeaderDepartmentRail`, `MobileTabBar`, `Tabs` route-mode — all present.
- `aria-expanded`: `DepartmentNav` flyout triggers (with `aria-controls` + Escape/ArrowDown grammar), `AccountMenu` (with `aria-haspopup="menu"` + arrow roving), both comboboxes (`HeaderSearchForm`, `CommandPalette`).
- Decorative icons: `ui/Icon.tsx:335` defaults `aria-hidden` and only exposes `role="img"` when `aria-label` is passed — the app-wide fix is already the primitive's default. In-scope call sites verified.

## Verification

- `npx tsc --noEmit` → exit 0 (run twice, before and after the unused-var fix).
- `npx eslint` on all 12 touched files → 0 errors, 0 warnings (one `no-unused-vars` warning on `i` fixed).
- No `next build`/`next dev` run per brief.

## Files changed

| File | Change |
|---|---|
| `ui/rovingTabindex.ts` | restored (byte-identical to HEAD — prior run's committed version) |
| `home/HomeControlBar.tsx` | roving tabindex on signal-chip row (restored — identical to HEAD) |
| `explore/FeedCategoryPills.tsx` | `role="listitem"` wrappers (was an ARIA required-children violation inside `Rail`'s `role="list"`) + roving tabindex (restored — identical to HEAD) |
| `bundle/BundleUpsellRow.tsx` | `<nav>` → `role="group"`, roving across size/category/Clear, `aria-label` on item rail |
| `collections/CreateCollectionSheet.tsx` | APG radiogroup (roving + arrows select); drop `focus:outline-none` |
| `collections/EditCollectionSheet.tsx` | drop `outline-none` + `focus:ring-1` → global ring grammar |
| `layout/Footer.tsx` | desktop link columns → `nav[aria-labelledby]` |
| `layout/DepartmentNav.tsx` | drop `focus:outline-none` on flyout links |
| `layout/AccountMenu.tsx` | drop `focus:outline-none` ×3 on menuitems |
| `layout/CommandPalette.tsx` | drop `focus:outline-none` on input |
| `layout/SearchSuggestions.tsx` | `tabIndex={-1}` on all listbox options |
| `layout/header/HeaderSearchForm.tsx` | drop `focus:outline-none` on search input |

## Integration notes for orchestrator

1. **Duplicate-work risk**: HEAD already contains part of this task's output (see §0). If a sibling agent was dispatched against the same scope, verify it isn't re-doing these files.
2. The `focus:outline-none`/`outline-none` suppression pattern (~30 sites) is still live in the out-of-scope dirs listed in §4 — worth a dedicated sweep task; it's a mechanical same-fix.
3. `focus:ring-1 focus:ring-brand` is used as a weaker alternate focus grammar in `moodboard/`, `app/moodboards`, `app/poster` — inconsistent with the 2px token ring; same sweep could normalize it.
4. `Tabs.tsx` link-mode doesn't rove (links stay individually tabbable) — correct per APG (route nav ≠ tablist), no action.
