# Wave 33 — B report: web verification report, checkout, notifications (O3)

Frontend half of `docs/superpowers/plans/verification-record-spec.md` steps 7–9.
The backend half landed in the same working tree during this pass (migration
355, `lib/verificationRecord.ts`, `routes/verificationRecords.ts`, registry +
card additions) — the audit therefore re-verified routes against the real
handlers rather than the spec, and everything wired below is backed by a
settled endpoint.

## Per-surface status

| Surface | Status | Where |
|---|---|---|
| `OrderVerificationRecord` contract | **EXISTS (built)** | `web/src/lib/contracts/verification.ts:96-240` — status/verdict/check/decision unions, record shape mirroring `toPartyVerificationView` 1:1, `CheckoutVerification` rule block, `VERIFICATION_CHECK_CATALOGUE` (skeleton for un-seeded `requested` records only). |
| Order verification report | **EXISTS (built)** | `web/src/components/orders/OrderVerificationReport.tsx` — itemised check rows (pass/fail/na/**unchecked** "Not yet checked"), notes + evidence thumbs only when present, method disclosure that never implies physical custody, SLA due/breach lines, buyer decision window. |
| Three verdict treatments | **EXISTS** | `headlineFor` — `matches` success/`differs_acceptable` warning/`differs_drastically` danger via icon + type + hairline structure; no pills, gradients or glass (anti-pattern gate confirms). |
| Dual-visible same payload | **EXISTS** | `GET /orders/:id/verification` is party-gated server-side returning the identical artefact; the web report swaps only the action affordance via `isBuyer` (`OrderVerificationReport.tsx`, wired in `OrderMiddleSections.tsx:193-242`). |
| Buyer countdown + actions → real routes | **EXISTS** | `DecisionCountdown` ticks `buyerDecisionDueAt` server time (30 s tick, h/m readout, expired → auto-refund line). Buttons open `ConfirmSheet` then call real routes: `POST /orders/:id/verification/accept` + `/request-refund` (`services/commerce.ts:690-720`, mutations `hooks/queries.ts:752-773`, backend `verificationRecords.ts:265,411`). Actions render only while `verdict_recorded` + differs_* + undecided. |
| `verification: null` → nothing | **EXISTS** | `fetchOrderVerification` folds 403/404/`null` to `null`; `OrderMiddleSections` renders the report only when a record exists, else the legacy `OrderAuthenticationSection` request row. |
| Ops queue + inspector checklist | **BLOCKED-BY-BACKEND (auth plane)** | Routes exist (`/ops/verification/queue`, `/:recordId`, `/claim`, `PUT /checks`, `POST /verdict`, `/sla-sweep` — `verificationRecords.ts:574-1283`) but sit on the **consumer** JWT plane (`authUserOf` + role admin/moderator/inspector). The ops console authenticates on the workforce plane (`audience: thryftverse-ops`, `lib/workforceAuth.ts:19`; LoginView rejects consumer tokens verbatim), so every call would hard-401 — a dead surface was deliberately not built. Needs either an `/ops/v1/verification/*` workforce mount or a consumer-role inspector UI host. |
| Notifications | **EXISTS (wired)** | Backend emits four registered types (`notificationEventRegistry.ts` +32 lines): `order_verification_verdict`, `_decision_required`, `_refund_initiated`, `_sla_breached`. Web: added to `NOTIFICATION_FILTER_EVENT_TYPES.orders` (`notificationTypes.ts:131-135`); `payloadHref` lands taps on `/orders/:id#verification` when `verificationRecordId` is in the payload (`mappers.ts:1197-1203`); `eventKind` 'order' prefix already files them under Orders. |
| Chat cards | **EXISTS (wired)** | Backend emits `order_verified` / `order_verification_failed` (`orderChatCards.ts:46-47,103-104`, gated by `STATE_ALLOWED_STATUSES`). Web has no rich commerce card for any order state — these render as the same authored system line every lifecycle card gets (`"Item verified — matches its listing"`). No fabricated card chrome added. |
| Checkout verify-then-ship / pre-verified copy | **EXISTS (fixed)** | `useCheckoutWorkflow.ts:255-278` — live `autoVerified` now derives only from the server `verification` block (`boundOrder.verification`) or the persisted flag on a bound order; `AUTHENTICATION_THRESHOLD_GBP` is fixture-branch only. `VerificationSection.tsx` gained path-aware copy: threshold sentence only when server-published, bound-order copy without invented numbers, `pre_verified` "Already verified" line, and the request line now says the item is checked *before the seller can send it* (true — `verificationBlocksDispatch` gates label generation, `orderFulfilment.ts:259-269`). Bound checkouts fetch the produced record (`useOrderVerification`) so the path is real, not inferred. |
| Threshold no longer client-owned (live) | **EXISTS** | `CheckoutFormRail` no longer imports the fixture constant; `thresholdGbp` prop is optional and only populated from `CheckoutVerification`. `completeOrderCheckout` + `createCheckoutOrder` now return the response's top-level `verification` block (`services/commerce.ts:344-368`, `services/checkout.ts:197-216`); the rebind writes it into the order cache (`useCheckoutPaymentExecution.ts:191-195`). |
| Fixture honesty | **EXISTS** | `OrderEnrichment.verification` seam is deliberately un-authored — fixture orders resolve `null`, the report stays hidden, no demo verdicts exist. |

## Built (files touched, web)

- `lib/contracts/verification.ts` — O3 record/check/verdict/decision types + `CheckoutVerification` + catalogue.
- `lib/contracts/domain.ts` — `CommerceOrder.verificationRecordId`, `.verificationPath`, `.verification`.
- `lib/api/mappers.ts` — order verification fields; `payloadHref` `#verification` anchor.
- `lib/api/services/commerce.ts` — `mapOrderVerification`, `fetchOrderVerification` (403/404→null), `acceptOrderVerification`, `requestOrderVerificationRefund`; `completeOrderCheckout` returns the server `verification` block.
- `lib/api/services/checkout.ts` — `createCheckoutOrder` returns the server `verification` block.
- `lib/hooks/order-queries.ts` — `useOrderVerification` (flag-gated live read, in-flight/terminal poll tiers, fixture→null).
- `lib/hooks/queries.ts` — `acceptVerification` / `requestVerificationRefund` actions (fixture mode rejects honestly).
- `lib/data/fixtures-commerce.ts` — `OrderEnrichment.verification` seam (un-authored).
- `components/orders/OrderVerificationReport.tsx` — new.
- `components/orders/OrderMiddleSections.tsx` — report section (`#verification`), legacy pipeline fallback, honest refresh-error line.
- `components/orders/detail/useOrderDetailWorkflow.ts`, `app/orders/[id]/page.tsx` — query wiring.
- `components/checkout/{useCheckoutWorkflow,useCheckoutPaymentExecution,VerificationSection,CheckoutFormRail}.tsx`, `app/checkout/page.tsx` — server-owned auto-include + path-aware copy.
- `components/notifications/model/notificationTypes.ts` — four verification event types under the Orders filter.

## Backend references relied on (uncommitted sibling work — verified, not invented)

- `routes/verificationRecords.ts:213/265/411` party read + decisions; `:574/657/703/794/954/1283` ops surface.
- `lib/verificationRecord.ts:129` catalogue, `:545` `verificationBlocksDispatch`, `:1106` `toPartyVerificationView` (seeds unchecked catalogue rows — the report's skeleton matches server semantics exactly).
- `index.ts:~34550,~35066` `verification` block on POST /orders + PATCH /orders/:id/checkout.
- `notificationEventRegistry.ts` +4 event types; `orderChatCards.ts` +2 card states.

## Gates

- `npx tsc --noEmit` (web) → **0 errors**.
- `npx eslint` on all 18 touched web files → **0 errors, 1 warning** — `useCheckoutWorkflow.ts:239` missing-dep `combinedBySeller`, **pre-existing at HEAD** (verified via `git show HEAD:…`); untouched by this diff.
- `npm run anti-patterns` → **13/13 enforced detectors clean** (initial run flagged one `aspectRatio={1}` literal in the report's evidence thumb — removed; the fixed `h-11 w-11` anchor already owns the slot).

## Honest notes / remaining gaps

- **Ops console stays unwired** — see table; it's an auth-plane gap, not a missing API. Building the view today would ship a permanently-401 page.
- Fresh (non-bound) live checkout gets no pre-submit `verification` block — `/shipping/quote` doesn't publish one (`ShippingQuoteResponse.verification` is declared forward-compat only). The toggle therefore remains an opt-in there; the server's auto-include verdict arrives on the POST /orders response and the order screen/report reflect it. Nothing client-side claims inclusion it can't prove.
- `GET /orders/:id` does not emit `verificationRecordId`/`verificationPath`/the `verification` block today — the mapped fields are forward-compat and resolve `null`; the bound-checkout path read goes through `GET /orders/:id/verification` instead (real data).
- Domain events `order.verification.verdict_recorded` / `.completed` and order-audit `order.verification_*` rows are emitted server-side; no web consumer needed them — party truth arrives via the record read + notifications.
