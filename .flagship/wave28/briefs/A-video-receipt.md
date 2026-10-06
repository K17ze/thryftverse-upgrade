# W28-A — VideoReceipt: order-attached sale clip (Whatnot parity)

Evidence: 05-competitor-adjacent-set.md:116,168 — every live purchase exposes a clip of the sale moment, retrievable for a bounded retention window (competitor: 60 days, app-only). Anchor on `livekitUrl` (backend/api/src/config.ts), `live_lot_events`, `/orders/[id]`.

## Requirements
- Investigate: whether LiveKit egress/recordings exist today (search livekit, egress, recording in backend), the live_lot_events schema, and how orders link to lots (orders→auction/lot linkage).
- If real recordings exist or a recording seam exists: wire order→lot→recording segment with a bounded `receipt_expires_at` (60d), serving a signed/authorized clip URL only to buyer+seller. If no real recordings exist: ship the data model + API + UI that honestly renders "no recording captured" state — never fabricate a clip.
- Timeline: expose the lot's sale-moment event timeline (bid→sold sequence) as part of the receipt — this part is real data we have.
- Surfaces: order detail (web+mobile where feasible), gated to buyer+seller only.
- Migration after 348. Never leak the clip URL publicly.
