# Wave 16 — H: /sell audit & implementation report

Scope: `web/src/app/sell/**`, `web/src/components/sell/**`, `web/src/components/media/**` (read-only elsewhere; no lib/ edits).

## What already existed (wave 14 + earlier)

- Real autosave: `useSellDraftPersistence` (lib hook, out of scope) debounce-writes a versioned localStorage record, flashes `draftSavedVisible`, restores via `DraftResumeBanner`, reconciles the seller-hub draft shelf. No fake autosave added — persistence is real.
- Pricing guidance: `priceCompsFor`/`pricePosition` in `model/sellPricing.ts` already drew from `LISTINGS` (the same fixture dataset search surfaces use), labelled "similar live listings" — honest (no sold-data claims).
- A static shot-list line in `PhotosSection` (not count-aware), upload progress rings, camera sheet, canvas edit, drag/arrow-key reorder, preview-as-real-tile aside.
- Taxonomy is client-side available (`TAXONOMY_SEED` + `useTaxonomy` live swap) — task 2 was implementable.

## Changes made

### 1. Photo quality guidance — `PhotosSection.tsx`

- `shotGuidance(count)` — count-driven hints replacing the static line:
  - 0: unchanged essentials line (front/back/label/flaws).
  - 1: "Add a back view next — then the label and any flaws."
  - 2: "One or two more angles help — a close-up of the label and any flaws."
  - 3: "A label or flaw close-up still helps — buyers check both before asking."
  - 4+: silent. Suggestions keyed only to count — no fake CV about shot content.
- Low-resolution warning: `PhotoMediaState` gained `resolved?: { width?: number | null; height?: number | null } | null` (structurally compatible with the lib hook's `ResolvedMedia`). A probe effect fetches each local (blob:/data:) image once and runs `probeImageDimensions`; live-mode entries use the verified `resolved` dims instead. Quiet inline meta line names the exact photos when longest edge < 800px (`LOW_RES_LONG_EDGE` — eBay's 500px floor plus headroom). Videos and unmeasurable/remote sources never warn — unknown stays silent.
- Maps to: Etsy min-resolution + framing feedback at upload; eBay 3+ photo lift.

### 2. Category suggestion — `taxonomy.ts`, `details/CategoryFields.tsx`

- `suggestCategoryFromTitle(title)` in `taxonomy.ts`: whole-word keyword → root-category map (kids/men/women ordered first so gendered terms win ties; designer/electronics/home/entertainment/hobbies/sports follow). Cars and yachts deliberately carry no keywords — "car"/"boat" collide with toys/parts and a suggestion chip costs nothing to dismiss but a wrong root pollutes the pickers. Ties and <3-char titles return null.
- `CategoryFields.tsx`: while `draft.category` is empty and the title suggests a root, a quiet row under the pickers renders "Suggested from your title:" + `Chip` (sparkles icon) + "Not this" dismiss. Accept runs the exact same `applyCategory` reset path as the select (clears subcategory/size, retires disallowed conditions). Dismissal is keyed by category id so a different suggestion can still surface. Never auto-applied.

### 3. Pricing guidance — `model/sellPricing.ts`, `PriceSection.tsx`

- `priceCompsFor(category, brand?)` now returns `PriceComps { min, max, median, count, branded }`: when ≥2 same-brand listings exist in the category pool it narrows to them (a two-listing range is still truthful); otherwise the category pool stands.
- `pricePosition(price, category, brand?)` compares against the same displayed pool.
- `PriceSection` label: branded pools read "£X–£Y · N Nike listings"; otherwise unchanged ("N similar live listings in women"). No sold-price claims — the dataset has no sold records.
- Honest note: fixture `LISTINGS` only covers `women`/`men` (+ dead fixture roots `sneakers`/`bags`/`accessories` that no canonical category id selects), so comps appear only for Women/Men drafts and most brands never reach the 2-listing brand pool. Feature is real but dataset-thin; live mode would need a comps endpoint to widen coverage.

### 4. Autosave honesty — `useSellFlowWorkflow.ts`, `SellHeader.tsx`, `SellFlow.tsx`

- Persistence is real, so the indicator is real: the workflow latches `draftSavedAt: Date` on each `draftSavedVisible` flash (the lib hook owns the write and exposes only the flash — latching in scope avoids touching lib).
- `SellHeader` now shows a persistent quiet `Draft saved · 14:32` (check icon, `text-caption text-text-muted`, `aria-live="polite"`) instead of the 1.6s flash. Between debounced writes it still reads the true last-saved time. Nothing renders before the first real write.

## Verification

- `npx tsc --noEmit` (from `web/`): **exit 0, no output**.
- `npx eslint` on all 8 touched files: **exit 0, no output**.

## Limitations

- Shot guidance is count-only by design — the composer honestly cannot know whether "label" or "flaw" shots exist.
- Low-res check fires only where dims are knowable (local blobs probed; live entries use verified upload dims). Remote staged photos (edit mode) aren't probed — CORS/network cost vs. benefit; they're already server-validated media.
- `draftSavedAt` latches on the flash signal rather than the write itself; during the ~600ms debounce window it shows the previous write time — still factually "last saved at".
- Category keywords are a fixed conservative map; ambiguous items (e.g. "trainers" → Sports) may occasionally suggest a debatable root — acceptable since it's a one-tap suggestion, never applied.
- Brand-narrowed comps rarely trigger in fixtures (most brands appear once per category); the threshold (≥2) keeps single-listing "ranges" from rendering as a range.

## Integration requests

- None required. Optional future work (owner: lib): `useSellDraftPersistence` could return `lastSavedAt` directly so the latch in `useSellFlowWorkflow` isn't needed; and a live-mode `/listings/comps?category=&brand=` endpoint would widen pricing guidance beyond women/men.
