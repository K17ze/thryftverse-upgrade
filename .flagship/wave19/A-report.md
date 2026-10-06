# Wave 19 — Agent A report: `outline-none` / `focus:outline-none` sweep

## Status: DONE

## What was verified first

- `web/src/app/globals.css:417-437` — global focus grammar is a **2px `var(--brand)` outline on `:focus-visible`**, keyboard-only (`:focus:not(:focus-visible)` suppressed). Lines 425-437 explicitly note the hairline border-swap on text inputs is "too quiet for WCAG 2.4.7" and re-apply the ring — so `focus:border-*` alone does **not** count as a sufficient alternative; `focus:outline-none` next to it is a defect per the codebase's own documented intent.
- App's standard focus-visible ring grammar (found in `notifications/NotificationRow.tsx`, `inbox/list/RequestRow.tsx`, `inbox/ForwardSheet.tsx`, `inbox/bubble/MessageActionsMenu.tsx`): `focus-visible:ring-2 focus-visible:ring-brand` (scrim surfaces: `focus-visible:ring-white/*` / `ring-text-primary`).

## Sweep scope

136 `outline-none`/`focus:outline-none`/`outline: none` occurrences across 117 files in `web/src/**`.

## Counts

| Bucket | Occurrences | Files |
|---|---|---|
| Kept-legit (paired `focus-visible:` indicator) | 13 | 10 |
| Fixed-bare (suppression removed; global ring now applies) | 100 | 87 |
| Ambiguous-skipped (parent `focus-within:` indicator) | 4 | 4 |
| Ring-normalized (`focus:ring-1`/`focus:ring-2` → `focus-visible:ring-2`) | 15 | 13 |
| Excluded-untouched | 4 | 4 |

### Kept-legit (counted, not touched)
- `search/SearchLanding.tsx:242`, `inbox/ConversationRow.tsx:128`, `media/photoEdit/CropOverlay.tsx:171`, `create/LookTagCanvas.tsx:253`, `charts/PriceChart.tsx:89`, `media/SortablePhotoStrip.tsx:165`, `notifications/NotificationRow.tsx:207,215`, `inbox/list/RequestRow.tsx:48`, `inbox/bubble/MessageActionsMenu.tsx:179,221,254`, `inbox/ForwardSheet.tsx:79`.

### Ambiguous-skipped (kept + noted — parent supplies `focus-within:` indicator)
- `sell/TagField.tsx:140` — parent `focus-within:border-text-muted` (line 95).
- `pdp/OfferSheet.tsx:278` — parent `focus-within:border-text-muted` (line 258).
- `inbox/composer/ComposerInputBar.tsx:138` — parent `focus-within:border-border` (line 114).
- `seller/detail/ListingManageSheets.tsx:144` — parent `focus-within:border-text-muted` (line 135).
- Note: these are hairline border swaps on the *container* — the same "too quiet" pattern globals.css flags for inputs. Left per rules; orchestrator may want a follow-up to upgrade these parents to `focus-within:` ring grammar.

### Ring-normalized (kept `outline-none`, upgraded weak `focus:ring*` grammar to standard 2px `focus-visible:`)
- `coown/CreateAlertSheet.tsx:142`, `coown/asset/trading/TradeFormComposer.tsx:184,235`, `coown/asset/diligence/diligenceTypes.tsx:107` → `focus-visible:ring-2 focus-visible:ring-text-primary`
- `app/moodboards/page.tsx:240`, `look/LookCommentsSheet.tsx:256`, `moodboard/{MoodboardVersionsSheet:233, collab/CollaboratorItem:60, CreateMoodboardSheet:108, MoodboardCommentsSheet:375}`, `profile/CreateBoardSheet.tsx:128`, `saved/SaveToBoardSheet.tsx:135` → `focus-visible:ring-2 focus-visible:ring-brand`
- `poster/viewer/PosterBottomScrim.tsx:68` → `focus-visible:ring-2 focus-visible:ring-white/60`
- `pdp/ListingQA.tsx:207,319` → `focus-visible:ring-2 focus-visible:ring-border`

### Excluded-untouched (ownership)
- `components/orders/list/OrdersSearchBar.tsx:21` — `orders/**` owned by another agent. **Defect there: bare `focus:outline-none`, no alternative** (parent has `focus-within:border-text-muted`, so arguably ambiguous — left for owner).
- `components/bag/BagPromoCodeInput.tsx:91` — `bag/**` owned. `focus:border-brand focus:outline-none` defect; left for owner.
- `components/review/ReviewComposer.tsx:132` — `focus:border-text-muted focus:outline-none` defect. The exclusion glob says `components/reviews/**`; only `components/review/` exists, which is plainly the reviews surface → treated as owned, skipped. Flagging so the owner/orchestrator can sweep it.
- `app/globals.css:423` — the `:focus:not(:focus-visible)` rule itself; legit CSS, not a className.

## Edits (className strings only — no logic touched anywhere)

- **`focus:border-* focus:outline-none` inputs/selects (dominant defect class):** removed `focus:outline-none`; `focus:border-*` kept. Global `:focus-visible` 2px brand ring now applies on keyboard focus (globals.css explicitly wants this on text inputs). ~85 occurrences across support, seller, settings, inbox, verification, visualsearch, auctions, pools, sell, create, search, profile, report, moodboard agents/filters/convsearch/auth/pdp/closet/catalogimport dirs.
- **Bare `focus:outline-none`/`outline-none` on transparent inputs inside bordered containers with NO `focus-within` parent:** removed — `wallet/send/SendComposer`, `wallet/exchange/ExchangeFormSection`, `wallet/ConvertFormSection`, `wallet/withdraw/WithdrawAmountSection`, `pdp/OfferToLikersSheet`, `inbox/panel/ChatSearchRail`, `inbox/MemberDirectory`, `inbox/ForwardSheet`, `verification/response/DemandEvidenceForm`, `poster/CreateHighlightSheet`, `app/poster/archive/page`, `saved/SaveToBoardSheet` (search input only; its create-board input was ring-normalized).
- **Non-input bare suppressions:** `wallet/WalletBalanceHero` (button), `wallet/LedgerList` + `inbox/ConversationRowMenu` (rows — kept their `focus:bg-*`, added ring via global), `search/RefinedResults` (tabIndex=-1 toolbar), `ui/Sheet` + `inbox/media/MediaLightbox` + `pdp/PdpLightbox` + `live/LiveViewerOverlay` + `coown/CoOwnOnboardingGate` (tabIndex=-1 overlay roots — global `:focus:not(:focus-visible)` already handles programmatic/mouse focus; the explicit suppressor was redundant and would also kill a legitimate `:focus-visible`), `charts/LineChart` (tabbable svg, keyboard-interactive — was fully invisible to keyboard focus, now gets the ring).
- **wallet/** and **coown/** files: only className strings edited, per F-agent surface ownership. No logic anywhere.

Files changed: 100 (all className-only edits inside `web/src/**`).

## Verification

- `npx tsc --noEmit`: exits 1 with **2 pre-existing errors** in `src/lib/hooks/auction-queries.ts:685-686` (`Property 'imageUrl' does not exist on type 'AuctionMarketItem'`) — file untouched by me; verified absent on a clean baseline (stash test). Belongs to another agent's in-flight work — flagging for orchestrator.
- Scoped `npx eslint` on all 100 touched files: clean, exit 0.
- Re-grep confirms remaining occurrences are exactly the 13 legit + 4 ambiguous + 15 normalized + 3 excluded className cases (+ the globals.css rule).

## Integration requests

1. `components/review/ReviewComposer.tsx:132` defect left for reviews-surface owner (dir is `review/`, exclusion glob said `reviews/`).
2. `orders/list/OrdersSearchBar.tsx:21` and `bag/BagPromoCodeInput.tsx:91` defects reported to owning agents.
3. Pre-existing tsc errors in `lib/hooks/auction-queries.ts` (imageUrl) — not mine; whoever owns it this wave needs to fix before wave gate.
