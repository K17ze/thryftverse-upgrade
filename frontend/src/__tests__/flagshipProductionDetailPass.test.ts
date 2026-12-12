import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";

const SRC = path.resolve(__dirname, "..");
const ROOT = path.resolve(__dirname, "../../..");

function readSource(relativePath: string) {
  return fs.readFileSync(path.join(SRC, relativePath), "utf8");
}

describe("neutral flagship production detail pass", () => {
  it("keeps the neutral palette canonical in the design contract", () => {
    const design = fs.readFileSync(path.join(ROOT, "Design.md"), "utf8");
    expect(design).toContain("Neutral Flagship Native Design System");
    expect(design).toContain("do not introduce decorative champagne or gold");
  });

  it("uses real media metadata with an honest portrait 3:4 fallback (2026 Poshmark standard)", () => {
    const geometry = readSource("utils/listingMediaGeometry.ts");
    const mapper = readSource("services/listingMapper.ts");
    // 2026 standard: portrait 3:4 imagery (Poshmark March 2026 redesign).
    // The fallback uses AspectRatio.portrait; real media geometry is still honoured.
    expect(geometry).toContain("AspectRatio.portrait");
    expect(geometry).toContain("listing.mediaAspectRatio");
    expect(geometry).not.toContain("charCodeAt");
    expect(mapper).toContain("mediaAspectRatio:");
    expect(mapper).toContain("mediaWidth:");
    expect(mapper).toContain("mediaHeight:");
  });

  it("does not fabricate masonry shapes from listing IDs", () => {
    const masonry = readSource("components/discover/PinterestMasonryGrid.tsx");
    const home = readSource("screens/HomeScreen.tsx");
    const vm = readSource("presentation/homeDiscoveryViewModel.ts");
    expect(masonry).toContain("resolveListingMediaAspectRatio(item)");
    expect(masonry).toContain("useWindowDimensions");
    /* Reduced motion is no longer read here. It used to be: the grid fetched the
       preference and passed it down so every tile could hand it to its own image
       component, which each tile could also have ignored. The preference is now
       enforced by the single media owner every feed unit decodes through, and the
       behaviour is asserted in `discoveryMediaStates.test.tsx` (instant swap under
       reduced motion, the published crossfade otherwise) rather than by the
       presence of a call in a file that no longer needs it. */
    expect(masonry).not.toContain("charCodeAt");
    // Phase 5: aspect ratio resolution moved to the presentation view model
    expect(vm).toContain("resolvePrimaryListingMediaAspectRatio(listing, primaryMediaUri)");
    expect(home).not.toContain("resolveTileAspectRatio");
  });

  it("keeps product cards legible, truthful and accessible", () => {
    const card = readSource("components/ProductCard.tsx");
    const heart = readSource("components/AnimatedHeart.tsx");
    // Sustainability chip must never appear when sold or when a price drop
    // is shown. The consolidated badge cascade enforces this through priority
    // ordering: price drop > sold > condition > sustainability.
    expect(card).toContain("price drop > sold > condition > sustainability");
    expect(card).toContain("showSustainabilityChip");
    expect(card).not.toContain("Thryftverse seller");
    expect(card).not.toContain("item.likes > 0 ? item.likes : '—'");
    expect(card).toContain('accessibilityHint="Opens item details"');
    expect(heart).toContain(
      "accessibilityLabel={isActive ? 'Remove from wishlist' : 'Add to wishlist'}",
    );
    // Wave-34 item 8 (DEP-010/DEP-014): a price drop is encoded in the
    // price row — a fixed micro price-tag glyph beside the struck-through
    // original, with the drop named in the card's accessibility label.
    // The corner text badge must not come back; the corner belongs to the
    // sustainability chip.
    expect(card).toContain('concept="tag"');
    expect(card).toContain("textDecorationLine: 'line-through'");
    expect(card).toContain('discounted from');
    expect(card).not.toContain("styles.priceDropBadge");
    const homeCard = readSource("components/discover/HomeDiscoveryCard.tsx");
    expect(homeCard).toContain('concept="tag"');
  });

  it("labels filter-based visual-search results without simulating image matching", () => {
    // The check runs on the owner layer — the screen was decomposed into
    // hooks/visualsearch/* and components/visualsearch/* (orchestrator pattern).
    const visualSearch = [
      readSource("screens/VisualSearchScreen.tsx"),
      ...fs
        .readdirSync(path.join(SRC, "hooks/visualsearch"))
        .filter((f) => f.endsWith(".ts"))
        .map((f) => readSource(path.join("hooks/visualsearch", f))),
      ...fs
        .readdirSync(path.join(SRC, "components/visualsearch"))
        .filter((f) => f.endsWith(".tsx") || f.endsWith(".ts"))
        .map((f) => readSource(path.join("components/visualsearch", f))),
    ].join("\n");
    // The words a person sees for a filter-only result are the point of this
    // gate. That copy lives in the English bundle now, so the gate reads both
    // ends: the owner layer must select the key, and the key must carry the
    // copy that says filters rather than pretending to match the image.
    expect(visualSearch).toContain("t('results.noteFilterCache')");
    const en = JSON.parse(fs.readFileSync(path.join(SRC, "i18n/locales/en.json"), "utf8"));
    expect(en.visualSearch.results.noteFilterCache).toBe(
      "Showing matches from your category, brand, and description filters.",
    );
    expect(en.visualSearch.results.noteFilterOnly).toBe(
      "Results matched by category, brand & description.",
    );
    expect(visualSearch).not.toContain("coming soon");
    expect(visualSearch).not.toContain("setInterval");
    expect(visualSearch).not.toContain("Analysing image");
    // The endpoint is called via the listingsApi client, not directly via fetchJson in the screen.
    expect(visualSearch).not.toContain("fetchJson('/visual-search'");
    // Preview-image error still flips previewFailed — extracted through the
    // header's onPreviewError prop into the screen's handler.
    expect(visualSearch).toContain('onError={onPreviewError}');
    expect(visualSearch).toContain('setPreviewFailed(true)');
    expect(visualSearch.match(/setPreviewFailed\(false\)/g)?.length).toBeGreaterThanOrEqual(3);
  });
});
