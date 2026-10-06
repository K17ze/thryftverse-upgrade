# W29-T3 — ui/Notice primitive + inline-alert migration

## What shipped
- **New** `web/src/components/ui/Notice.tsx` — one inline-status grammar. `tone: info|success|warning|danger|neutral` (neutral default; `info` maps to the commerce-trust token namespace — no `info-*` tokens exist in globals.css). `edge: 'card'` (rounded-md + 1px `border-*-border` + `bg-*-subtle`) | `'band'` (edge-to-edge `border-y` hairline + subtle fill). `icon?: AppIconName` at 16px, ink+tint inherit the tone; caption body grammar; trailing `action` slot for text-weight actions; `forwardRef` + HTMLAttributes passthrough (`role`, `tabIndex`, `ref` preserved). No `'use client'` — purely presentational, matching Badge/EmptyState conventions.
- No existing primitive covered this role — Badge is inline meta-grade chrome (no border/body), OfflineBanner is a fixed viewport strip. Documented per brief §4.

## Migrated sites (all listed)
- VisualSearchDropzone.tsx:180 — danger card, role="alert", title+body preserved
- SendComposer.tsx:283 — danger card, role="alert", secondary recovery buttons kept in content
- BeneficiaryForm.tsx:264 — danger card, role="alert", server-error list preserved
- ExchangeFormSection.tsx:285 — danger card, role="alert"; **also :193 swap clone → `IconButton contained`** (current API only — no props added); hand-rolled bg/inset dropped for house contained grammar
- WalletBalanceHero.tsx:108 — **killed `border-warning-border/30` + `bg-warning-subtle/20` opacity hack** → warning card, icon="clock"
- AssetDetailView.tsx:150/159/168 — three strips → `edge="band"` (warning×2, danger×1), role="status", text-meta preserved via child span
- OrderTimeline.tsx:51/64 — two early-return status blocks → danger cards, role="status", text-body preserved via child span
- CheckoutAside.tsx:176 — pay-error alert → danger card, role="alert", ref+tabIndex forwarded (scrollIntoView/focus path intact)
- PartialDataBanner.tsx — internals re-authored on Notice + action slot (public API unchanged)
- DemandEvidenceForm.tsx:114 — warning card, icon="lock"
- BagPromoCodeInput.tsx:47 — success card + action slot ("Remove"); aria-label made dynamic (names the code — clears report-only heuristic)

## Deliberately skipped (not notices / different role)
- SendComposer:273, ExchangeFormSection:185/225 — inline field/meta errors, not bands
- Chips/badges/sheet headers/dots (DemandResponsePrimitives, StatusView maps, sustainability chips, hover:bg-*-subtle button states) — structurally different.

## Sweep backlog — genuine notices in files owned by other tracks (not touched)
SendMoneyView:384, ExchangeView:104 (border-b strips), ConvertFormSection:207/220, TradeMarketNotices:19, TradeReviewCard:305, TradeReceiptView:108, PortfolioView:265, SmartSellCard:121, SellStatusStates:62, OfferToLikers:126, BidComposer:124/150, OrderBannersRail:48, EscrowBanner:33, CarrierFailureBanner:32, DispatchCountdown:34-36, ReservationCountdown:47-48, VerificationSection:64 — recommend follow-up wave assignment.

## Verify
- `npx tsc --noEmit` — clean for all T3 files. Remaining errors are `ui/Chip.tsx` (foreign concurrent edit — AnchorHTMLAttributes polymorphism added mid-session by another track; not mine, not reverted).
- `npx eslint` on all 12 touched files — clean.
- `node scripts/anti-patterns.mjs` — 12/12 enforced detectors PASS, 0 violations; sole remaining report-only warn is `GroupInfoHero.tsx` (foreign).
