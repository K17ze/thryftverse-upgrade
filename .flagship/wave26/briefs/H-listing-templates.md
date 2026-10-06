# W26-H — Listing templates (sell flow)

Evidence: Depop/eBay audit — bulk list + importer + ready gate exist; reusable listing templates absent (seller tooling gap).

## Requirements

1. Read the sell flow: web/src/app/sell/** or web/src/components/sell/** (useListingAutoFill, PhotoAutoFillReview, SellForm sections, draft persistence hooks/sell/useSellDraftPersistence.ts) and the bulk surface (app/seller-hub/bulk/page.tsx).
2. Backend: add `listing_templates` storage (new migration after 345, up/_down convention): seller_id, name, and the template payload (category, attributes/fields, description boilerplate, price defaults — reuse the draft shape if a draft schema exists rather than inventing a second). Routes under an existing route file convention (listings.ts or a new small routes/listingTemplates.ts registered where siblings register — match the register* pattern; if registration must touch index.ts keep it to one additive line). GET list / POST create / DELETE at minimum; PATCH optional.
3. Web UI minimal honest loop: in the sell composer add "Save as template" (captures the current form's category+fields+description into a named template) and a "Templates" picker at the top of the form that applies a template's fields (never photos — photos are per-item). Both must degrade gracefully when the endpoint is absent/fixture mode (fixture: keep templates in the existing fixture/store mechanism the drafts already use — find it).
4. Empty/error/skeleton states per ui/ primitives; i18n per siblings.

## Constraints
- Templates store form fields only — no media.
- Do NOT touch: promotions, offers, auctions, feed, visualSearch, sellerHub.ts (parallel agents), checkout.
- Verify: backend tsc + web tsc clean; run adjacent tests if the route file has a test pattern.
- Report: .flagship/wave26/H-report.md; return status, files changed, verification summary, concerns.
