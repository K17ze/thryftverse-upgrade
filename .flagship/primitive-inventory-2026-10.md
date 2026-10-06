# Primitive inventory — web (2026-10 baseline, pre-upgrade)

## Tokens (globals.css)
Inter + Playfair. ~45 color namespaces. Radius: sm4/md8/lg12/xl16/chat20/sheet20.
20 type roles (micro10…display40). No named spacing tokens (intentional).

## Primitives
Button: primary/secondary/quiet/danger/outline × sm(36)/md(44)/lg(52), rounded-md.
Chip: h-9 rounded-full. IconButton: h-11 rounded-full, contained/onMedia/transparent.
Icon: Ionicons ~110 names. AppImage, EmptyState, Skeleton, Tabs, Badge,
Avatar, Spinner, SoldOverlay, Sheet, Toast, CountBadge.

## Drift baseline
- Hand-rolled pills/buttons: ~31 inline-flex rounded-full + 66 rounded-md + 7 border pills.
  Hotspots: EnhanceControls ×3, BulkActionBar ×4, PromotionListRow ×3, ChatTurns ×2.
- Radius usage (~1467): md544, full427, lg327, xl80, sm71, chat17, arbitrary ×1.
- Type roles well-adopted; arbitrary text-[…] ×7 (Logo 22px, AuthShell 26px,
  GalleriaHero 56px, PdpBuyDock/TileMetadata 11px duplicates of text-meta).
- Weights: semibold 1030, medium 638, bold 100, normal 34, extrabold 4.
- On-media `rounded-md bg-overlay px-2 py-1 text-meta font-semibold` hand-rolled in ≥12 files.

## Tile duplication
10 card components. ProductTile / ClosetTile / SellPreviewCard / EditableClosetTile
share one grammar but don't compose a common base. OutfitCard/UserCollectionCard
near-identical collage cards differing in radius+aspect. AuctionCard/Runway/
SupportingTile = three auction silhouettes.

## Header
h-14/h-16 sticky; search h-10 rounded-full bg-surface-alt max-w-xl; rotating hint;
DepartmentNav + md–lg rail; IconButtons incl. create (+); Sell Button sm pill-override.

## Upgrade wave decisions applied (this spec)
- Tile → Vestiaire structure + eBay "Was" (brand/title/size·cond/price+strike; seller off).
- MediaBadge consolidates ≥12 on-media pills. SectionHeader consolidates 5 headers.
- Rail: snap + scroll-px + peek + hover arrows replaces fade mask (Baymard).
- Uniform 3:4 grid for browse/search/category (6 cols ≥1440, Depop density).
- Button stays rounded-md; stray rounded-full overrides removed.
- Theme: System/Light/Dark three-way.
