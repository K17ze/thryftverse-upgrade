# W28-E — Visual-search encoder seam activation

Evidence: W26-G — the embedding leg is wired but dormant: mediaEmbeddings worker emits zero-vector placeholders (status='placeholder'), no request-time image→embedding encoder exists.

## Requirements
- Investigate thoroughly first: backend/api/src/lib/mediaEmbeddings.ts, workerRuntime/worker handlers, any embedding provider config (env vars, config.ts), whether ANY real encoder integration exists anywhere in the repo (CLIP, Vision API stubs, external service calls), and whether an encoder could plausibly run (e.g. an HTTP seam to a service that exists in infra config).
- If a real encoder can be wired (config/service exists): implement upload→embed for visual-search queries + backfill path for listing media.
- If not: deliver the honest substrate instead — (a) a registered-encoder interface so dropping in a provider later is a config change, (b) backfill job that becomes live the moment an encoder registers, (c) admin/ops visibility of embedding coverage %, (d) remove any dead placeholder machinery that obscures the gap. Do NOT fake embeddings.
- Report precisely what's blocked and what would activate it.
