# Wave 34 — status

HEAD at write time: tree clean post-H6 commit. Source: `.flagship/wave33/H-report.md` track list.

| Track | Result | Commit |
|---|---|---|
| H-1 seller live-bid telemetry (P0 host bid-blindness) | `subscribeToBids` + `lot_update` DTO merge into `lots[]` w/ monotonic/version guards; terminal sweep states; resnapshot recovery; 11 tests | `5c857fbb` |
| H-2 seller UX hardening | end-stream `ConfirmationSheet` (copy verified against real end semantics), shared host chat composer, role-gated "Go live" affordance; 12 tests | committed |
| H-3 mobile visual-search honesty parity | `matchMethod`/`embeddingRanking`/`matchCount`/`refinementGuides` consumed; quiet provenance line, no badges; 5 tests | `b9ed0cc6` |
| H-4 regions[] contract + native aspect | `regions:[r]` contract-aligned; forced 1:1 gallery crop removed; union facets honestly singular; multi-frame UI documented as separate build | `2f936802` |
| H-5 backend engagement contracts | likes (rate-limited, `live.like`), real buy-now (`buy_now_price_minor` + shared checkout machinery), pinned chat; 15 tests, 66/66 regressions | committed |
| H-6 viewer wiring | likes affordance + events, buy-now action gated on price, pinned-chat render + host controls, resnapshot re-seed; 22 tests | committed |
| H-7 host mid-show ops (P2) | deferred — per-lot reserve/duration, lot reorder, camera flip, uplink chip | — |

## Salvaged alongside

- `verificationRecords.ts` → exported `*Op` shim refactor (unblocks ops-console JWT plane) `5164d10f`
- `listing_events` migration 356 — `/feed/trending` 42P01 `50e19071`
- `336` wallet-ledger uniqueness tuple +`amount` (co-own gross/net legs) `048f8865`
- `feed.ts` `avatar` column alias — silent seller-less live tiles `b5b3e916`
- CORS credentials for vitals beacon + public PDP read routes + EntryBand catalogue read `d10eed17`

## Still open

- 31-B live verification (migrations 346–357, live smoke) — blocked on Docker daemon.
- Ops-console inspector UI — backend plane now reusable post-shim; needs the `/ops/v1` workforce surface to adopt the ops.
- Multi-frame region crop UI (mobile) — documented separate build.
- Signup-wall `'like'` action for guest taps (small follow-up).
- H-7 P2 host ops.
