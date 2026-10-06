# Deep-craft audit — web vs. competitor design systems (2026-10-05)

Post-wave-23 audit. Foundation layer verified flagship-grade; findings below are the residual layer where we still diverge from flagship systems.

## Verified already-strong (do not re-litigate)

| Layer | Evidence |
|---|---|
| Focus ring | `:focus-visible` 2px brand / 2px offset, keyboard-only, text-input double-render prevented (globals.css:460-480) |
| Press grammar | `.pressable` transform-only `scale(0.975)` 120ms, reduced-motion respected |
| Motion | opt-in utilities only, capability-gated (`hover:hover`), reduced-motion backstops on every path |
| Density | `data-density` system (regular/compact/editorial), geometry-only contract |
| Icons | Ionicons single family, outline/filled pairs, 11-rung size band after W21 |
| Radius/stroke | 5-rung radius grammar, hairline `border-border-subtle` discipline |
| Pills | two-role rule enforced (W23): chips + count badges only |
| Sections | canonical `ui/Section.tsx` + `ModuleSection`/`SettingsSection` specializations |

## Competitor findings applied

**Linear redesign principles** (linear.app/now/how-we-redesigned-the-linear-ui): smaller icons, fewer icons, softened borders, nav recedes behind task. → our W21/W23 already did this; the remaining Linear principle is *chrome retreat on scroll*.

**eBay evo-web**: Filter Chip 4.1 consolidation (Quick Filter + Chips → one family). → matches our chip-role enforcement; eBay also collapses header chrome on scroll.

**Pinterest Gestalt**: single-row chrome (~60-80px), masonry virtualized, capability-gated hover actions. → our hover grammar matches; chrome budget does not.

**Red Hat DS / WCAG 2.4.7**: solid ≥2px focus indicator, 3:1 contrast — our 2px/2px compliant; not a gap.

**Press/tactile feedback research**: 0.97 scale + ~120-150ms is the documented sweet spot — our 0.975/120ms matches.

**Whatnot live commerce**: bidding echoes and lot state must overlay video with sub-second confirmation — our live surfaces already render bid echo; latency is a backend matter, not UI.

## Remaining gaps (ordered by impact)

1. **No skip-to-content link.** `main#main-content tabIndex={-1}` exists in AppShell — the *target* is prepared, the link was never rendered. Every flagship app ships it. A11y hole + trivial fix.
2. **Chrome budget: ~126px pinned on home** (65px header + 61px sticky feed bar) vs. Pinterest ~70px. Second sticky row stays fixed while scrolling — Linear/eBay pattern is collapse-on-scroll-down, reveal-on-scroll-up.
3. **`aria-current` coverage thin** — 6 sites only; DepartmentNav has it, need audit of rail navs/tabs/links for missing current-state semantics.
4. **27 raw alpha/hardcoded color leaks** (`rgba(`, `black/`, `white/` literals in components outside scrim utilities) — bypasses theme/accent tokens.
5. **Sparse-surface first viewport** — my-bids shows 2 rows then dead whitespace to footer; audit all board surfaces for end-of-list quietness vs. dead space.
6. **TrendingTopics dead component** — explore mobile no longer renders it (useTopicCover still feeds rail); prune.
7. **media-zoom coverage** — 26 files use it; audit tile/rails that don't (consistency of hover grammar).
8. **Notice-banner grammar** — verify SellerNote/AuctionEndedState vs ProfileInfoBanners all share one `rounded-xl border bg-surface-alt` notice treatment.
9. **Scroll affordances** — horizontal rails lack edge-fade/arrow affordances (Pinterest/eBay use fade + chevron buttons on desktop).
10. **Strategic (not UI)**: live-data mode benchmarking — fixture sameness is the last "AI feel" driver; blocked on backend env.
