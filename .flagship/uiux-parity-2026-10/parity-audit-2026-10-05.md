# Parity audit — 2026-10-05 (post wave-24 re-audit)

**Question asked: is parity 100% fixed? Answer: NO.** ~178 requirements checked
across 5 research docs. ~98 DONE, ~128 PARTIAL, ~55 MISSING. Many PARTIALs are
deliberate documented divergences; the MISSING set is real work.

## Deterministic token-grammar audit (orchestrator, web/src)

| Check | Result |
|---|---|
| rounded-full | 322 — audited W23, all chip/avatar/circular roles |
| rounded-[Npx] | 0 real (1 comment) |
| text-[Npx]/leading-[N]/tracking-[N]/gap-[N]/duration-[N] | 0 |
| shadow-* utilities | 0; 1 box-shadow (inset border substitute) |
| backdrop-blur | 4 — sticky chrome (GAP: spec wants hairline) |
| bg-gradient | 36 — scrims (verify decorative use) |
| aspect-[N] | 0; aspectRatio literals ~10 bypass rungs |
| animate-spin/pulse | 19 — button loaders, ok |
| p-[/m-[ residuals | ~7, all justified (density vars/safe-area) |
| uppercase | ~19 sites, positive tracking (deliberate Vestiaire grammar) |
| aria-live 49 · aria-busy 188 · Skeleton 1335 · EmptyState 341 | strong |
| :root custom props | ~343 (target ≥400, floor 202 → above floor, below target) |
| Dark mode | DONE (data-theme + prefers-color-scheme + settings) |
| Anti-pattern register | 8 detectors, exits clean — NOT WIRED INTO CI |
| Mobile checks in CI | DONE (frontend-ci.yml: token lint, scroll, residue, domain, ssl) |

## Missing/partial by severity (merged from 5 auditors)

### P0 — real capability gaps
- BidContractLegend: all truth exists backend, no unified published legend (web+mobile)
- PreBid object: scheduled-lot pre-bid mechanism absent entirely
- Server-authoritative bundle discount: `postage_bundle_discount` persists but prices nothing (inert)
- Published rulebook surfaces: /help/ranking, /help/promotion, /help/verification, fee rate card — none
- SlateOptimizer `/feed/discover` exists but web explore/home consume chronological `/feed/home`
- Shipping trust taxonomy (verify-then-ship/pre-verified/instant) + payout-on-verification event
- VerificationRecord/QC artefact: no itemised checklist, 3-state verdict, dual-visible report

### P1 — programme/surface gaps
- Top Seller programme: thresholds+progress exist, dead code (nothing grants evidence, no UI)
- MarketDataPanel: no public bid/ask book, spread, per-level counts, size history
- RelatedContinuation: moodboard + collection detail dead-end
- Etsy-style attribution engine: deliberately divergent (flat £/day) — RULED: keep model, publish it
- Dispute ladder: different constants (deliberate); missing auto-refund-on-silence (documented)
- URL pagination: infinite scroll only, page index not in URL, no <ol>+aria-current
- MIND DataTable: seller tables are <ul>, no aria-sort/thead contract
- VideoReceipt: no order-attached sale-moment clip
- Web anti-patterns + ui-contract not in CI; no hex/primitive-ref detector
- Saved sellers not in /saved; no Offers tab in inbox
- backdrop-blur ×4 on chrome; desktop header 64px (<71 floor); ~10 aspectRatio literals
- Visual search: heuristic matcher ignores pgvector; no mobile long-press entry; no multi-object
- Offers-to-likers not a bulk table action; no QR drop-off; no listing templates; no on-sale facet
- Fee truth bug: seeded support article claims sellers pay 5%+£0.70 — ledger gives sellers 100%
- Mobile LiveLotDock doesn't render extensionCount

### Deliberate divergences (keep, documented)
- Offer windows 48h–168h + 30min reservation (vs Depop 14d) — marked published-only already
- First-accept-wins multi-offer (vs listing stays purchasable)
- Hover = bg mutation not ::after overlay (documented in globals.css)
- Type/radius/height vocabularies: own closed grammar (36/44/52 etc.)
- Mobile bottom tab bar: deliberate 1:1 port of native TabNavigator (04-doc even specs it)
- Masonry: grid-flow + ResizeObserver vs DAG solver (equivalent outcome, needs tests)

## Wave-25 scope (this session)
A: BidContractLegend web+mobile + ext n/max
B: Rulebook surfaces (/help/ranking|promotion|verification|fees) + fee-truth seed fix
C: Chrome grammar (backdrop-blur×4, header h, PDP hashtag links)
D: Member surfaces (saved sellers, offers inbox tab, on-sale facet)
E: Mobile gaps (LiveLotDock ext count, long-press search image)
F: Enforcement (web CI job, hex/primitive/aspect detectors, aspect-literal fixes)
G: Wire /feed/discover into web explore/home (investigate contract first)
H: RelatedContinuation on moodboard + collection detail

Deferred to wave-26+ (need product decision or multi-day scope):
PreBid object; bundle-discount pricing engine (needs %/tier schema + checkout math);
MIND DataTable; URL pagination; @thryft/tokens compiler package; public bid/ask book;
VideoReceipt; multi-object visual search; Boost Shop; QR drop-off; listing templates.
