# Backend/Docker checkpoint

Docker Desktop's Linux engine was initially unavailable. Starting the installed application temporarily restored eight healthy containers: API, ML service, key service, Postgres, Redis, MinIO, Meilisearch and PgBouncer. Later checks again found the engine pipe missing. A local HTTP request to `http://localhost:4000/health` was refused. A further Docker application launch did not establish stable endpoint availability.

Container health is not application/data integrity evidence. No creator publication, media finalization, monetary mutation, authorization check, transaction race or reconciliation scenario was verified live in this slice. No production system or real payment was mutated. The initial persistence pass did not change backend files. The following export pass changes compositionRenderer and creatorPublicationService, plus focused regressions; unrelated backend edits are preserved.

Next: establish a stable isolated local stack, inspect actual runtime configuration without exposing credentials, and replay synthetic authenticated media/publication flows against persisted rows. Money and ownership surfaces need their own transaction/idempotency/concurrency acceptance tests before any readiness claim.
