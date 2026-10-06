# W26-H — Listing templates (sell flow) — Report

## Status: complete

Reusable listing templates landed end-to-end: `listing_templates` storage
(migration 346), a member-scoped route module, and a minimal honest UI loop
in the sell composer — "Start from a template" picker + "Save as template".

## Backend

- `src/db/migrations/346_listing_templates.sql` / `346_listing_templates_down.sql`
  - `listing_templates(id, seller_id → users.id ON DELETE CASCADE, name,
    payload jsonb, use_count, last_used_at, created_at, updated_at)` +
    `(seller_id, updated_at DESC)` index. Payload is the persisted-draft
    field subset — no `title`/`photos` columns.
- `src/routes/listingTemplates.ts` — new small route file, register*
  convention (deps `{ app, db, readDb, resolveAuthenticatedUserId }`,
  zod-validated):
  - `GET /listing-templates` — caller's rows, `last_used_at`/`updated_at` order
  - `POST /listing-templates` — create; `.strict()` fields schema 422s on
    `photos`/`media`/`title`/unknown keys (media can never persist);
    50-per-seller ceiling → 409 `TEMPLATE_LIMIT_REACHED`
  - `PATCH /listing-templates/:templateId` — rename/replace fields,
    owner-scoped 404
  - `POST /listing-templates/:templateId/apply` — bumps the honest usage
    signal the list ordering reads
  - `DELETE /listing-templates/:templateId` — idempotent, owner-scoped
- `src/index.ts` — 1 import line + 1 call line added:
  `registerListingTemplateRoutes({ app, db, readDb, resolveAuthenticatedUserId });`
  next to `registerListingIntelligenceRoutes`. No collisions (checked the
  smoke-test literal guard).

## Web

- `src/components/sell/model/listingTemplate.ts` — `ListingTemplateFields`
  (SellDraft minus `photos`/`title`), `templateFieldsFromDraft`,
  `normaliseTemplateFields` (wire/local normaliser), `draftPatchFromTemplate`
  (restores through the same `canonicalCategoryId`/`canonicalSubcategoryId`/
  `canonicalCondition` canonicalisers as draft resume).
- `src/lib/hooks/sell/listingTemplateStore.ts` — fixture-mode store: the
  same versioned localStorage mechanism `useSellDraftPersistence` uses
  (`thryftverse.sell-templates`), SSR-guarded, silent on storage failure.
- `src/lib/api/services/listingTemplates.ts` + one re-export line in
  `services/index.ts` — live `fetchJson` client for the four routes.
- `src/lib/hooks/sell/useListingTemplates.ts` — one hook, two backends:
  fixture → local store; live → service, degrading to the local store for
  the session when the endpoint is absent/unreachable. Optimistic delete
  with restore; apply telemetry fire-and-forget.
- `src/components/sell/SellTemplates.tsx` — the composer affordance:
  - quiet two-button bar (matches `EditListingPicker` grammar — muted
    caption buttons, `layers`/`bookmark` glyphs)
  - picker `Sheet` with skeleton rows (loading), retry `EmptyState`
    (error), authored empty state, and name/meta rows with Apply + delete
    (44px `IconButton` targets)
  - save `Sheet` with name input, honest scope copy ("photos and title
    always stay per-item"), disabled until a name + at least one field
    exist; toasts via `useToast` (en copy, matching sell siblings which
    are en-only until they adopt `t()`)
- `src/components/sell/SellFlow.tsx` — `<SellTemplates draft onApply={update}/>`
  rendered inside the form above `PhotosSection` (all controls
  `type="button"`).

## Verification

- `backend/api`: `npx tsc --noEmit` — clean.
- `web`: `npx tsc --noEmit` — clean.
- `node --import tsx --test src/routes/routeRegistration.smoke.test.ts` —
  all 10 tests pass (route literals collision-guarded). ioredis
  ECONNREFUSED noise is pre-existing (no local Redis in this env) and
  unrelated — the suite passed identically.

## Concerns

- `index.ts` registration was additive (1 import + 1 call) but the file is
  touched by parallel agents — watch for merge churn around the registrar
  import block and the call site near `registerListingIntelligenceRoutes`.
- No runtime DB was available; migration is written idempotent
  (`IF NOT EXISTS`) matching sibling conventions but was not executed.
- Templates intentionally exclude `title` (per-item identity) — if product
  wants title boilerplate later it's a schema-free payload addition.
- The picker's apply overwrites the draft's templated fields by design;
  photos/title carry no key in the patch and are never touched.
