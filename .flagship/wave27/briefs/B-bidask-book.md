# W27-B — Public bid/ask market-data book

Evidence: StockX/GOAT audits — marketplace trust comes from a public order book: highest bid / lowest ask / last sale per SKU-style item. Thryftverse has ask/bid mechanics scattered (offers, auctions) but no aggregated public market-data panel.

## Scope
- Investigate: listing_price_history / offers / sales data available; decide the honest unit of aggregation (per-listing for unique items is 1-deep — the StockX analog only makes sense on repeatable catalog items; check whether catalog/SKU entities exist).
- If repeatable items exist: per-catalog market panel — highest open offer, lowest ask, last N sales, spread. If not: scope down honestly to per-listing "bid/ask + sale history" panel where data exists.
- Privacy: public aggregates only; never leak bidder identity or pending private offers.
- Surface: PDP-adjacent market section on catalog items (or documented divergence if catalog entities don't exist).
