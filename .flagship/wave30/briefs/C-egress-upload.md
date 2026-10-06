# W30-C — Egress cloud output (fetchable clip URLs)

W29-F wired per-lot egress; clips only yield fetchable URLs if egress writes
to cloud storage. Read backend/api/src/lib/streaming/lotEgress.ts +
routes/streaming.ts webhook first.

Task: when env LIVEKIT_EGRESS_S3_* (bucket, region, access key, secret,
endpoint optional for S3-compatible stores like R2/B2) is configured, the
room-composite egress uses EncodedFileOutput with an S3Upload so the file
lands in object storage. Derive the persisted clip_url from the confirmed
egress result (webhook egress_ended carries file results with location) —
still only persisted via the verified webhook path, never assumed.
No S3 config → current behaviour unchanged (egress starts, webhook refuses
non-fetchable results honestly). Update .env.example with the new vars and
a comment that cloud output is what makes clips retrievable.

Tests: S3-configured → output includes upload block; unconfigured → plain
file output; webhook path unchanged. tsc clean.
