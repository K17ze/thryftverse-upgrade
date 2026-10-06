# W30-E — Staging reference encoder (embedding leg activation path)

W28-E shipped the fail-closed encoder seam (registerImageEncoder + HTTP
adapter + env activation). Ship a REFERENCE encoder so the leg can be
exercised end-to-end in staging/dev — honestly labelled non-production.

New file backend/api/eval/ or scripts/ (match where eval tooling lives):
`reference-encoder-server.mjs` — a small zero-dep HTTP server implementing
the documented encoder contract (check lib/mediaEmbeddings.ts +
visualQueryEmbeddings.ts for the exact request/response shape + dims).
Encoder = deterministic feature vector from image bytes: downsampled
perceptual-hash + color-histogram features packed to the contract dimension,
L2-normalised. It is a REAL encoder (deterministic, dimension-correct) —
document clearly it's a weak baseline for pipeline verification, not a
quality model; production = CLIP-class service same contract.
Wire: npm script `encoder:reference` + .env.example comment block
(VISUAL_EMBEDDING_* pointing at the local port) + a smoke test script that
posts an image and validates dims/finite/L2 norm ≈ 1.
Verify: node test runs clean; dims validation; backend tsc unaffected
(mjs script — no tsc surface).
