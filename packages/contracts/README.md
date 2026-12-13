# @thryft/contracts — shared wire contracts

Framework-independent, versioned wire shapes for the ThryftVerse API —
the single place a request/response payload is *declared*. Consumed by
three clients of the same backend:

- **mobile** — `frontend/src/services/*` (`import type` + re-export under
  the names screens already use)
- **web** — `web/src/lib/contracts/*` (type aliases to the canonical
  shapes; client derivations stay local) and `web/src/lib/api/services/*`
  (boundary mappers + runtime parsers)
- **API tests** — `backend/api/src/__tests__/*Contracts*.test.ts` run the
  `.js` parsers against `.responses.json` fixtures

## The one rule

**Wire shapes live only here.** A field the backend serializer emits is
declared once, in the domain's `.d.ts`. Clients never hand-port a second
declaration — they alias, extend, or narrow the canonical type. When a
serializer changes, the contract changes first and every client follows
by construction, not by parallel edit. Drift between three hand-maintained
copies is the failure mode this package exists to delete.

What does **not** belong here: view models, fixture data, derived
lifecycle phases (`'funded'` is computed, never stored), client-only
verdict unions that merely *extend* a wire union, and UI copy. Those stay
in the client layer that owns them.

## Layout

```
<domain>.d.ts              types only — the contract
<domain>.js                optional runtime parsers (parseCoOwn*, etc.)
<domain>.responses.json    optional shared fixtures for parser tests
<domain>.schema.json       optional JSON-schema artefacts
<domain>Window.d.ts/.js    satellite modules when a domain outgrows one file
```

Type-only domains ship just the `.d.ts` — most do. Domains whose clients
parse at the fetch boundary also ship the `.js` parser pair (declared in
the `.d.ts`, implemented in the `.js`, exercised by `*.test.ts` against
`.responses.json`).

## Adding a domain — the pattern

1. **Find the serializer.** Read the backend route file(s) (read-only)
   and identify every function responses are built by — e.g.
   `serializeSyndicate` in `backend/api/src/routes/coOwnSyndicates.ts`,
   or the per-surface row mappers behind `GET /auctions` in
   `backend/api/src/index.ts`. List *every* key they emit, including
   the nullable lifecycle columns and viewer-private fields.
2. **Extend or create the `.d.ts`.** One file per bounded context; a
   sub-domain of an existing context extends that file (syndicates live
   inside `coown.d.ts` next to the asset reads they pool over). Header
   comment cites the serializer and route lines — it is the audit trail.
3. **Declare the whole surface, not just the happy read.** Entity,
   member/child rows, list page, mutation envelopes, request bodies,
   error envelopes (`code` + `issue` verdicts), and any response-only
   flags (`funded` on contributions). If a field is always emitted,
   declare it; if it can be absent on older payloads, mark it optional —
   optionality documents wire reality, not convenience.
4. **Update shared fixtures.** `.responses.json` entries should carry the
   full emitted shape so parser tests prove the whole projection.
5. **Alias the client hand-port.** In `web/src/lib/contracts/<domain>.ts`,
   replace duplicated interfaces with `export type X = CanonicalX` (or
   `interface X extends CanonicalX` when the client narrows optionals to
   required). Keep functions, constants and derived types — they are not
   wire. In mobile services, `export type { … } from '…/contracts/<domain>'`
   under the existing local names.
6. **Typecheck the touched graph.** `tsc --noEmit` over the contract file,
   the client contract file and its direct consumers. Web deps may be
   absent — a scoped tsconfig with `paths: {"@/*": ["./web/src/*"]}` is
   enough for the contracts graph.

## Conventions

- **Names.** Read projections that clients treat as opaque carry a
  `*Contract` suffix inside mixed files (`CoOwnSyndicateReadContract`);
  purpose-named files use plain domain names (`ListingOffer`,
  `ChatMessagePayload`, `NotificationEvent`). Pick the file's existing
  dialect and stay in it.
- **Envelope honesty.** `ok: true`/`ok: false` discriminates success
  bodies; error bodies declare `code` (stable machine vocabulary) and
  `issue`/`details` only when the routes actually emit them.
- **Money.** GBP amounts are major-unit `number`s on the wire — never
  minor units, never scaled strings. Document the unit in the header.
- **Time.** ISO-8601 strings; `null` is a stated absence, never a
  fabricated epoch.
- **Enums.** Closed vocabularies are unions; free-form DB columns the
  backend treats as open get `(string & {})` tails or stay `string` with
  a comment naming the known values — match what the serializer does,
  not what the UI hopes for.
- **Idempotency.** Money-moving request bodies carry `idempotencyKey`;
  declare it required — the routes reject without it.

## Domains

| File | Surface | Serializer source |
| --- | --- | --- |
| `chat.d.ts` | conversations, messages, read state | chat routes |
| `checkoutReview.d.ts` | checkout review-section server-driven component tree (D2 v1, flag-gated additive field on POST /shipping/quote) | `lib/checkoutReviewTree.ts` + `index.ts` shipping/quote route |
| `coown.d.ts` / `coownWindow.d.ts` | co-own assets, orders, syndicates, windows | `routes/coOwn*.ts` |
| `listingTemplates.d.ts` | listing template CRUD + schema | listing-template routes |
| `notifications.d.ts` | notification events, preferences | notification routes |
| `offers.d.ts` | listing offers | offer routes |
| `orders.d.ts` | commerce orders | order routes |
| `profile.d.ts` | profile reads/writes | profile routes |
| `searchSuggestions.d.ts` | search suggestion reads | search routes |
| `sustainabilityTags.d.ts` | sustainability tag taxonomy | tag routes |
| `transfers.d.ts` | asset transfers | transfer routes |
| `auctions.d.ts` / `auctions.js` / `auctions.responses.json` | board, home, watchlist, detail, bid ledger, pre-bids, my-bids, bid terms, buy-now, winner payment, lifecycle echoes, 1ZE rates, facets | `index.ts` auction routes + `routes/auctions.ts` + `routes/auctionBidTerms.ts` |

The auctions domain is the second parser-backed domain (after
`coown`): five distinct row projections share one universal card
(`AuctionCardContract`) — board list, home rails, watchlist and detail
each add only what their serializer selects, so the lighter surfaces
stay honest about what they omit. Post-end vocabulary lives in the raw
`status` column and `terminalReason`; the client's 3-phase display
lifecycle is derived, never declared here.

## Parser boundary note

`.js` parsers validate the fields they were written against and pass
unknown keys through, so a `.d.ts` may declare newer optional fields
before the parser learns them. Tightening parser coverage for newly
declared fields is a deliberate follow-up, not an automatic consequence
of extending the `.d.ts` — call it out in the change that adds them.
