# W25-C — Chrome-grammar residuals (web)

Source: token-harvest benchmark (docs/research/uiux-parity-2026-10/01 §3): headers separate with a 1px hairline — not shadow, not backdrop-filter; desktop header 71-98px.

## Requirements

1. Remove `backdrop-blur` from all 4 sticky-chrome sites and replace with the hairline+opaque pattern (opaque bg + `border-b border-border-subtle`):
   - `web/src/components/layout/MobileTabBar.tsx:75` — `bg-header/85 backdrop-blur-xl` → `bg-header` opaque (it sits over feeds; opaque is the spec).
   - `web/src/components/profile/ProfileTabs.tsx:67` — `bg-background/95 backdrop-blur-sm` → `bg-background`.
   - `web/src/components/search/RefinedResults.tsx:242` — same fix.
   - `web/src/components/coown/asset/AssetMobileTradeDock.tsx:29` — `bg-header/95 backdrop-blur-xl` → `bg-header`.
   Verify each looks right at 1440px+390px conceptually (opaque over content is what Grailed/Vinted ship). If any surface NEEDS translucency for correctness (media overlay), leave it and justify in the report.
2. Desktop header height: `web/src/components/layout/Header.tsx:46` — `md:h-16` (64px) is under the 71px floor. Raise desktop to 72px (Tailwind v4 `md:h-18` = 4.5rem works — verify it's used/generated; if not, check how header height is tokenized and use the sanctioned path). Keep mobile h-14 (56px, in the 50-71 band). Check for 
