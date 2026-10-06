# W25-A — BidContractLegend + extension budget display

Source evidence: docs/research/uiux-parity-2026-10/05-competitor-adjacent-set.md (Whatnot "published bid contract") + audit findings.

## Requirements

1. Web: create `web/src/components/auctions/BidContractLegend.tsx` — a compact, honest legend that publishes the bid contract in ONE place, reading REAL policy values (never hardcode numbers the backend doesn't enforce):
   - Clock mode: per-auction policy via `web/src/lib/auctionTiming.ts` (fixed = "ends exactly on time", capped/default = anti-snipe). 
   - Next valid bid / min increment (already computed in BidComposer — reuse the same source).
   - Max-bid promise: proxy bidding auto-defends at minimum needed, never above max; max is private (enforced at wire — backend/api/src/index.ts:37755-37791 never emits max_bid_gbp).
   - Tie-break: earliest bidder leads on equal ceilings.
   - Extension budget: +30s per late bid, max 5 extensions — render as `ext 2/5` used/max where count is known (constants: LIVE_LOT_ANTI_SNIPE_WINDOW_MS=30_000, max 5 in backend/api/src/routes/liveLotEngine.ts:126-128; static auctions same mechanics index.ts:38206-38226).
   - Bid retraction: genuine-reason retraction path exists (RetractBidSheet).
   Design grammar: flat, hairline-separated rows or a definition list; text-meta/text-caption roles; NO card chrome, NO icons-row gimmicks. Use `ui/Section`/`SectionHeader` if it fits. All strings must go through the i18n pattern used by sibling components (check how BidComposer/LiveLotDock get strings — `useT`/`t()` or props; match it).
2. Mount it: static auction detail near BidComposer (web/src/app/auctions/[id]/ — find the bid composer mount) and live lot dock area (web/src/components/live/LiveLotDock.tsx) — live should show clock mode + ext budget; keep it collapsible/subtle (e.g. "How bidding works" disclosure) if it would crowd the dock.
3. Extension display upgrade: where `ext n×` currently renders (LiveLotDock.tsx:62-88, auctionTiming.ts:124-135), render used/max form (`ext 2/5`) when the budget is known; keep `· final` when exhausted.
4. Mobile: `frontend/src/components/livestream/LiveLotDock.tsx` currently never renders extensionCount though it flows through useLiveStreamSession/useLiveBidActions — render it (same grammar as web: countdown `· ext n/5` / `· final`, accessibilityLabel updated). Match mobile's existing type/copy conventions; check `frontend/src/utils/auctionDetailLogic.ts:895-901` for the existing mobile clock-mode copy.

## Constraints
- Read web/DESIGN-SYSTEM.md first; follow radius/stroke/type grammar. No new color literals — use existing tokens.
- No fabricated numbers: every claim in the legend must come from a real constant or field; if a value isn't knowable in that context, omit that line.
- Do NOT touch: PdpGallery.tsx, BidComposer internals beyond adding the legend mount, backend files.
- Verify: `cd web && npx tsc --noEmit` must stay clean; `cd frontend && npx tsc --noEmit` for the mobile change. Run `node web/scripts/anti-patterns.mjs`.
- Report file: write your full report to `.flagship/wave25/A-report.md`; return only status (DONE/DONE_WITH_CONCERNS/BLOCKED), files changed, one-line test summary, concerns.
