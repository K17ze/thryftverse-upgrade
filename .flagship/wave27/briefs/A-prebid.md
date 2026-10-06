# W27-A — PreBid: scheduled-auction pre-bid lifecycle

Evidence: Whatnot/Grailed/eBay audits — scheduled lots accept absentee/max bids before going live; our auctions only accept bids on live lots. Discovery/PDP surfaces show scheduled auctions but there is no pre-bid object, no pre-bid API, no "bids placed before go-live" carry into the live book.

## Scope
- Investigate auctions schema + bid lifecycle (backend auctions.ts + migrations around auctions/bids; the BidContractLegend contract; web/mobile scheduled-auction surfaces).
- Add a PreBid object: pre-bids on scheduled lots (max bid, bidder, created_at) stored separately or as bids with a pre-live flag; on go-live they fold into the book in time order (earliest wins ties per contract); retract window rules per published contract.
- API: place/cancel/view-own pre-bids on scheduled lots; seller/spectator surfaces show a truthful count ("12 pre-bids"), never amounts.
- Web+mobile: scheduled-lot cards/PDP gain a real pre-bid affordance (not a fake), wired to the API.
- Fixture boundary: fixture mode may simulate locally but never present as server-confirmed.
