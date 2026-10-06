# W26-C — MIND DataTable primitive + migrate seller tables (web)

Evidence: eBay audit — seller surfaces render `<ul>` lists (web/src/components/seller/ListingManagementTable.tsx:136, components/seller/hub/SellerListingsPerformance.tsx:58-93); no thead/tbody, no tri-state aria-sort, no scrollable role=group container, no per-cell data-title for stacked mobile.

## Requirements

1. Read the MIND table contract in docs/research/uiux-parity-2026-10/02-competitor-ebay.md §2.8 (table spec) before designing. Read ListingManagementTable.tsx and SellerListingsPerformance.tsx fully, plus web/DESIGN-SYSTEM.md §table/surface grammar.
2. Create `web/src/components/ui/DataTable.tsx` — a real semantic table primitive: `<table>`+thead/tbody, column-header association, numeric columns right-aligned (`tnum`), tri-state `aria-sort` on sortable headers, the scroll region as `role="group" tabindex="0"` with an aria-label when horizontally scrollable, responsive stacked mode carrying `data-title` per cell (or an honestly simpler mobile row card via the file's existing responsive pattern — pick the approach matching how sibling tables handle mobile). Keep the visual grammar flat: hairline row separators, no per-row card chrome.
3. Migrate ListingManagementTable and SellerListingsPerformance onto it — preserve bulk selection, action bar, counts and row links exactly. Keep the board-column alignment the surfaces already have.
4. Loading: skeleton rows matching column geometry; empty/error via existing EmptyState conventions.

## Constraints
- ui/ primitive conventions: typed props, no any, i18n labels where the tables already pass them.
- Do NOT touch Offers/offers pages' boards (different grammar), or non-seller tables — keep scope to the two named tables + the primitive.
- Verify: web tsc clean; eslint clean; node scripts/anti-patterns.mjs clean.
- Report: .flagship/wave26/C-report.md; return status, files changed, verification summary, concerns.
