# W28-B — Dual-thumb price slider (eBay SRP parity)

Evidence: matrix row D — the only remaining eBay SRP control gap is the dual-thumb price range slider; our price filter is min/max inputs only.

## Requirements
- Investigate: web/src/components/search filter components (RefinementRail, facet panels), existing range-input primitives, how priceMin/priceMax flow to the URL/query (useResultPage era code).
- Build a real dual-thumb slider: two <input type="range"> overlaid (or pointer-drag handles), keyboard accessible per thumb (arrow keys step, PageUp/Down larger steps), aria-label per thumb ("Minimum price"/"Maximum price"), role/aria-valuetext truthful, min≤max enforced, debounced commit to URL/query state (not per-keypress history spam), mobile-friendly 44px touch targets, histogram-optional (only if facet data already provides price distribution — check if the API returns price buckets; if not, skip histogram honestly).
- Respect reduced-motion; no decorative chrome; hairline/track grammar per DESIGN-SYSTEM.md.
- Keep min/max text inputs in sync both directions.
