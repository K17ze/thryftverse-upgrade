# W29-T4 — Product-truth repairs (P1 honesty batch)

## Context
Fixture mode (`DATA_MODE !== 'live'`, `web/src/lib/api/client.ts`) is the demo path — fabricated data is allowed there when disclosed. LIVE mode must never serve fixture-authored data. Fix each item at its source-of-truth layer, minimally.

## Items (each verified by audit — confirm file:line before editing)

1. **Autocomplete fixture leak into live** — `components/layout/useSuggestionOptions.ts:180-186`: on `autocompleteQuery.isError` in LIVE mode it pushes `TRENDING_SEARCHES` (hardcoded, `components/search/taxonomy.ts:98`) and `POPULAR_BRANDS` (derived from fixture LISTINGS) as `suggestion` rows rendered unmarked in `SearchSuggestions.tsx`. FIX: in live mode, on autocomplete error emit no suggestion rows (the `search-query` row + `listings` results still render). Fixture path (`buildSuggestionOptions`) is fine — it's demo.
2. **Fabricated price** — `components/coown/EducationBand.tsx:8`: "units from around £54" hardcoded on a live-capable financial surface. FIX: derive the cheapest available unit price from the loaded data (check what data the parent/coown hooks already provide) and render "from £X" only when a real minimum exists; otherwise drop the number entirely.
3. **Fake presence in fixtures** — `lib/data/fixtures.ts:865`: `isOnline: true` constants render "Active now"/online dots (`chatSubtitle.tsx`, `DmInfoSection.tsx`, `ConversationRow.tsx`). FIX: fixture presence should not claim realtime signals — set fixture `isOnline` to false/undefined OR gate the "Active now" rendering behind live data presence. Pick the least invasive honest option and note it.
4. **Order number slice artifact** — `app/review/[orderId]/page.tsx:289`: `Order #${order.id.slice(-8).toUpperCase()}` dresses a truncated internal id as an order ref. FIX: render the honest label — either the full id or "Order" + real field if the wire has an order number (check the order contract in `lib/contracts/domain.ts`).
5. **emailVerified hardcoded** — `app/profile/edit/page.tsx:361-362,612-616`: fixture mode renders "Verified" for an email never verified. FIX: gate the badge on the real field; in fixture mode either omit or mark sample honestly per existing fixture conventions.
6. **Fixture "Running" agent claims** — `components/agents/detail/BotStateRail.tsx:107-117`: fixture installs say "Running — every action lands in the ledger" for locally authored `run-local-*` entries. FIX: mark session-authored/simulated per the agents surface's existing disclosure conventions (check how other agents surfaces disclose demo).
7. **Checkout guest wall missing** — `components/checkout/useCheckoutWorkflow.ts:47`: guests reach /checkout and fail at order-write. FIX: add a sign-in gate before the payment-instrument step, mirroring the existing guest-wall pattern used by `ConvertView.tsx:66-73` and inbox. Reuse the existing mechanism — do not invent a new one.
8. **Uncited sustainability claim** — `app/sustainability/page.tsx:58-68`: "a fifth to a third" reduction claim is hedged but uncited on a page that says numbers must be defensible. FIX: add an inline source citation (the figure matches WRAP's published estimate — cite it as WRAP) or soften to qualitative phrasing.
9. **SLA copy not constant-backed** — `app/buyer-protection/page.tsx:~93`: "Most claims resolve within 3 working days" isn't tied to a constant. FIX: move to a shared constant or soften wording.
10. **PdpPriceBlock invented label fallback** — `components/pdp/PdpPriceBlock.tsx:106-110`: `authenticity.label ?? 'Authenticity Guaranteed'` attaches the platform's strongest claim to unlabeled verification. FIX: when `status==='verified'` without a label, render a quieter truthful string (e.g. "Verified" alone) — the strong claim needs the explicit label.

## Ownership
Only the listed files. Do NOT touch wallet/, checkout/CheckoutAside.tsx or PartialDataBanner.tsx, or verification/response/* (owned by another track).

## Verify
`cd web && npx tsc --noEmit` clean; `npx eslint` touched files clean; `node scripts/anti-patterns.mjs` 0 violations.

## Report
Write `.flagship/wave29/T4-report.md` via heredoc: per-item status, the fix shape chosen, verification. Return ≤10 lines.
