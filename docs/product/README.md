# Product capability and parity index

`capabilities.json` is the machine-checkable register for the 75 findings in
[`docs/audits/2026-10-29-feature-parity/findings.json`](../audits/2026-10-29-feature-parity/findings.json).
It records observed native/browser entrypoints, backend handler and route
references, shared contract modules, semantic test commands, implementation
assessment evidence, prerequisites, and remaining runtime limits.

The `assessment` field is an evidence label, not a runtime availability claim.
`reported_implemented` means a dated implementation report describes the work;
it does not mean external providers are configured or a production user can
reach every state. `audit_snapshot_unverified` means this register has no
implementation report or semantic verification evidence for that finding.
`reported_partial` and `platform_scoped` preserve known browser/editor/platform
limits. Paths and commands are inputs to the verifier; file existence by itself
never upgrades an assessment.

Verify the register from the repository root:

```sh
npm run product:capabilities:check
```

Run the executable shared request/response corpus across API, native, and web:

```sh
npm run parity:contracts
```

## Runtime entrypoints and modes

- `npm run frontend:web` starts the canonical Next.js browser client in `web/`.
  It supports browser-specific payment, service-worker, streaming and storage
  adapters, subject to each feature's live backend/provider configuration.
- `npm run frontend:web:preview` calls Expo's `web:preview` script and launches
  the React Native app through React Native Web. This is a preview surface, not
  the browser parity acceptance client. Native SDK capabilities such as Stripe
  PaymentSheet, LiveKit React Native and SQLite-backed durable storage are not
  implied to work in this preview.
- Native app development uses `npm run frontend:start` followed by a platform
  run (`frontend:android` or `frontend:ios`). Non-development Expo builds are
  forced to production mode by `frontend/src/constants/runtimeFlags.ts`.
- Next.js accepts `NEXT_PUBLIC_DATA_MODE=live|fixture`. In production it
  requires an API URL unless the deploy explicitly sets fixture mode for a demo.
  A fixture build is a design/demo deployment, not a live account environment.
- Fixture persistence is feature-specific. Web fixture query-cache persistence
  is local browser storage and can be unavailable; standalone pool fixtures are
  not a PostgreSQL durability test. Use authenticated live mode for cross-client
  contract and persistence acceptance.

## Evidence boundaries

The register separates source references, implementation reports, executable
semantic tests, and deployment requirements. Review the named report for test
commands and what they actually cover. A passing typecheck or a route component
does not establish workflow completion. Provider-backed Stripe, OAuth, LiveKit,
S3, VAPID and real-account paths require their corresponding runtime setup.

Parity reports are current-worktree evidence as of 31 October 2026. The original
29 October audit remains unchanged as historical evidence; this index records
which findings have a report, which remain partial, and which have no closure
evidence in the current report set.
