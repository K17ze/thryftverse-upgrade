# W29-F — LiveKit per-lot clip egress (investigate then implement seam)
W28-A shipped the VideoReceipt seam: order_sale_receipts + gating + states,
but only whole-show recording URLs exist. Investigate the real LiveKit setup:
- Find the egress/recording integration (grep backend for livekit, egress,
  room composite, recording). Check .env.example / config for LK creds.
- If EgressClient exists: wire per-lot clip start/stop — when a lot goes live
  in liveLotEngine (find the lot-start transition), start a TrackEgress or
  segmented room egress scoped to the lot; on lot end hammer/sold, stop it
  and persist the resulting object URL onto the sale-receipt seam so
  GET /orders/:id/sale-receipt can answer 'available' instead of relying on
  the whole-show URL. Keep bounded retention (60d default already modeled).
- If NO egress infra exists: implement the honest substrate — a
  startLotEgress/stopLotEgress module gated behind env config
  (LIVEKIT_EGRESS_*), registered no-op when unconfigured, status surfaced in
  the receipt metadata so 'recording_disabled'/'pending' stay truthful. Do
  NOT fabricate clip URLs.
- Either way: the receipt route must only return clip URLs that were
  actually persisted by a real egress callback/webhook or API-confirmed
  egress info, never assumed.
Verify: backend tests for the seam (config absent → disabled verdict; mocked
client → start/stop called at lot boundaries; receipt reflects persisted URL);
tsc clean.
