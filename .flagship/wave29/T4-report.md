# W29-T4 — Product-truth repairs

1. **Autocomplete fixture leak** (`useSuggestionOptions.ts`) — FIXED: live-mode autocomplete error now emits no suggestion rows; the `TRENDING_SEARCHES`/`POPULAR_BRANDS` backfill is gone. `search-query` + listings/member rows still render; fixture path untouched.
2. **Fabricated price** (`EducationBand.tsx`) — FIXED: component now reads the shared `useCoOwnAssets()` cache (same queryKey as the parent — no extra fetch) and derives the cheapest purchasable unit via `coOwnMarkGbp`, skipping `tradingPaused`/`exitUnderway` assets. Renders "units from £X" only when a real minimum exists; otherwise drops the figure. Added `'use client'`.
3. **Fake presence** (`fixtures.ts`) — FIXED at source: removed `isOnline: true` from conversation c1 (field is optional → no online dot / "Active now" anywhere). Also rewrote the two fixture `lastSeen` strings that regex-mapped to "Active now" ('Just now' → '12 minutes ago', 'Now' → '26 minutes ago'). Consumer files untouched — least invasive option.
4. **Order ref artifact** (`review/[orderId]/page.tsx`) — FIXED: `Order` contract has no order-number field; now renders `Order ${order.id}` in full, matching how order surfaces print the raw id.
5. **emailVerified hardcoded** (`profile/edit/page.tsx`) — FIXED: fixture mode passes `undefined` instead of `true`, so the tri-state renders the honest 'Not available' rather than claiming a verified email.
6. **Fixture "Running" claim** (`BotStateRail.tsx`) — FIXED: enabled-install subline now reads "session-simulated; runs log to this device's demo ledger" — the agents surface's existing device-local disclosure grammar.
7. **Checkout guest wall** (`useCheckoutWorkflow.ts`) — FIXED: added the established guest-gate effect (`router.replace('/auth')`, mirroring useConversationInfoWorkflow/profile), guarded on `sessionLoading` and carrying the checkout URL through the existing `withReturnTo` `?next=` helper so sign-in resumes the same basket.
8. **Uncited sustainability claim** (`sustainability/page.tsx`) — FIXED: figure now attributed inline to WRAP.
9. **SLA copy** (`buyer-protection/page.tsx`) — FIXED: uncited "3 working days" replaced with copy bound to the enforced `SELLER_RESPONSE_WINDOW_LABEL` (72h, backend-enforced per marketplaceWindows audit) — "sellers have 72 hours to respond before you can ask us to step in".
10. **PdpPriceBlock fallback** (`PdpPriceBlock.tsx`) — FIXED: unlabeled verified rows render 'Verified'; 'Authenticity Guaranteed' now requires the wire's explicit label.

## Verify
- `npx tsc --noEmit` — 0 errors in touched files; 2 pre-existing errors in `src/components/ui/Chip.tsx` (foreign concurrent edit, not owned).
- `npx eslint` on all 10 touched files — clean.
- `node scripts/anti-patterns.mjs` — 12/12 enforced detectors clean, 0 violations.

No commits made. Only listed files touched.
