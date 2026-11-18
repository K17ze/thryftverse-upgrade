# Product capability and parity index

`capabilities.json` is the machine-checkable register for the 75 findings in
[`docs/audits/2026-10-29-feature-parity/findings.json`](../audits/2026-10-29-feature-parity/findings.json).
It records observed native/browser entrypoints, backend handler and route
references, shared contract modules, semantic test commands, implementation
assessment evidence, prerequisites, and remaining runtime limits.

The `assessment` field is an evidence label, not a runtime availability claim.
`reported_implemented` means a dated implementation report **that this repository
contains** describes the work; it does not mean external providers are configured
or a production user can reach every state. `report_cited_but_absent` means the
register names a report it cannot present: the file is not in the working tree and
`git log --all --diff-filter=A` finds no commit that ever added it. That label is
about the register's evidence chain, not about the capability — a capability with
that label may work perfectly well; nothing here can cite the report that claimed
it. `audit_snapshot_unverified` means this register has no implementation report or
semantic verification evidence for that finding. `reported_partial` and
`platform_scoped` preserve known browser/editor/platform limits. Paths and commands
are inputs to the verifier; file existence by itself never upgrades an assessment.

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

### What is actually citable from this repository

Measured by `npm run product:capabilities:check` on 2026-11-10 at `3e6da4b7`:

- The 15 reports the register used to cite under
  `docs/audits/2026-10-29-feature-parity/implementation/` are **not in this
  repository**. That directory contains only `findings.json`, and
  `git log --all --diff-filter=A --name-only -- <path>` returns nothing for each
  of the 15 paths, so they were never added on any ref. They are recorded in
  `registerIntegrity.citedReportsAbsentFromRepository` with the capabilities that
  cited them, which is why 66 findings now carry `report_cited_but_absent`
  instead of an implementation claim.
- What does resolve: the 22 named semantic checks in `checks{}`, every one of
  which maps to a script its named package defines and to test files that exist.
  70 of the 75 findings link at least one such check and all 70 resolve. Those
  test commands are the live evidence route for every finding in this register.
- One source-reference claim was removed rather than left dangling:
  `QA-01` pointed at `web/scripts/_ux-parity-probe.mjs`, a file this repository
  has never held. The removal is recorded in `registerIntegrity.removedClaims`.

The original 29 October audit (`findings.json`) remains unchanged as historical
evidence. This index records which findings have evidence **in this tree**, which
rest on reports the tree does not hold, and which carry an explicit platform or
mode limit. Recovering the 15 reports means writing them again from current
source and current test runs — not restoring a path.
