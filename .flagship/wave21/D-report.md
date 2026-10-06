# Wave 21 — D Report: button/nav chrome, text-glyph hunt

Date: 2026-10-02. Scope: `web/src/components/layout/**`, `web/src/components/ui/{Button,IconButton,Chip,Tabs,SectionHeader}.tsx`, `header/CountBadge.tsx`, text-glyph buttons across `web/src`. Icon.tsx (W21-A), Switch.tsx (W21-B), hover:bg fills (W21-C) untouched.

## Glyph swaps

**1 site, 2 glyphs** — the only real text-glyph-as-icon left in `web/src`:

- `src/components/inbox/bubble/MessageActionsMenu.tsx:261` — reaction-row expander rendered `{moreOpen ? '×' : '+'}` as a text span. Now `<Icon name={moreOpen ? 'close' : 'plus'} size={18} />`; `Icon` imported. `aria-expanded`/`aria-label` already correct, the state styling (`text-brand` open / `text-text-muted` closed) still drives the glyph via currentColor.

The brief's flagged "+ Sell now" was already normalized before this pass — `HeaderUtilities.tsx:82-92` renders `<Button variant="primary" icon="plus">`. No `bg-black`/`bg-white` button fork exists anywhere: all literal `bg-black`/`bg-white/*` hits are media scrims and player surfaces (pulse, live, poster, lightbox, crop overlay) — correct usage, left alone.

### Glyph inventory (audited, judged legitimate — NOT swapped)

- `·` middots (~30 sites) — metadata separators, correct typography.
- `—` em-dashes (~10 sites) — empty-value placeholders in tables/metrics.
- `+`/`−` — numeric sign prefixes (`MovePill`, `coown/format.ts`, `ledgerFormatting`, `TransactionList`, `BuyoutOfferCard`).
- `×` — multiplication in copy ("units × price", "2×2 collage").
- `••••` — card/key masking strings.
- `…` — loading labels (`PollBlock`, `StickyFooter`).
- `›`/`‹`/`→`/`←`/`✕`/`✓`/`&entities;` — zero occurrences in JSX text in `web/src` (all arrow hits are code comments).

## Sites normalized

| File | Change |
|---|---|
| `layout/CommandPalette.tsx:220` | `bg-surface-muted` → `bg-row`. `surface-muted` is not a theme token — the ⌘K active-row highlight silently rendered nothing. `bg-row` is the canonical row-highlight (AccountMenu, SearchSuggestions). |
| `layout/header/CountBadge.tsx` | Rewrote to the charter §35.6 unread grammar (MobileTabBar parity): alert tone — `count===1` renders a bare 8px `bg-danger` dot, `≥2` the 18px count pill (was: always a 16px pill). Neutral/bag always shows the real count (inventory, not alarm). Added `border border-header` separation ring — the badge overlaps the 22px glyph's top-right quarter on the 44px target and had no cut-line (the tab bar uses the same `border-surface` trick). Placement mapped to tab-bar geometry: dot `right-1.5 top-2`, pill `right-0.5 top-1`. |
| `layout/DepartmentNav.tsx:163` | `FlyoutPanel` `shadow-subtle` → `shadow-floating` — the floating-panel elevation tier, matching `AccountMenu` (`rounded-lg border bg-surface-elevated shadow-floating`). |
| `layout/DepartmentNav.tsx:297` | Active-nav indicator `bottom-0 left-2.5 right-2.5 rounded-t-full` → canonical `inset-x-2 -bottom-px h-0.5 rounded-full` — identical class string to `ui/Tabs.tsx:131` and `HomeControlBar.tsx:144`. |
| `layout/header/HeaderDepartmentRail.tsx:31` | Same indicator normalization (`inset-x-3 bottom-0` → `inset-x-2 -bottom-px`). |
| `layout/SearchSuggestions.tsx:113` | `shadow-subtle` → `shadow-floating` — same anchored-dropdown skin as FlyoutPanel/AccountMenu. |

## Verified already-consistent (audited, no change needed)

- **Tabs ↔ HomeControlBar** (brief item 4): indicator grammar is byte-identical — `inset-x-2 -bottom-px h-0.5 rounded-full bg-text-primary`, same `px-3 py-3 text-body-emphasis` labels, same roving-tabindex/APG keymap. The lg segmented reskin is one DOM tablist — correct single-source pattern.
- **SectionHeader** (item 5): "See all" already carries `<Icon name="forward" size={16} />` — no text arrow.
- **HeaderUtilities** (item 2): zero ad-hoc button markup — all `IconButton`/`Button`; Sell CTA is `variant="primary"` (`bg-brand`).
- **Flyout label grammar** (item 3): `min-w-37` columns with `text-label text-text-muted` eyebrows match the footer's column-title grammar; `wide` two-col grid is a contained variant; `rounded-lg` matches the other two anchored panels.
- **MobileTabBar/Footer** (item 7): icons 24px in-band, hairline `border-border-subtle` tops, footer `text-label` column headers — consistent.

## Left for other waves (deliberately not touched)

- **W21-C (hover fills)**: noted sites inside my files — `FlyoutPanel` rows `hover:bg-row`, `AccountMenu` rows `hover:bg-row`, `IconButton` `hover:bg-brand-subtle` vs `contained → hover:bg-surface-raised`, `Button quiet → hover:bg-brand-subtle`, `Chip → hover:bg-surface-raised`, flyout/search-row `hover:bg-row` vs `focus:bg-row`. All deferred to the hover-fill rule.
- **W21-A (Icon.tsx)**: no edits; `plus`/`close`/`forward`/`back` all exist in `ICONS`.
- **Integration request** — `MessageActionsMenu.tsx:235` panel skin (`rounded-xl bg-surface shadow-floating`) forks the anchored-dropdown grammar (`rounded-lg bg-surface-elevated`). Defensible as a floating context menu vs an anchored panel, but flagging for whoever owns inbox/sheet chrome if a single panel skin is wanted.
- `SectionHeader`'s default `actionLabel='See all'` is a hardcoded English literal (pre-existing; call sites pass localized labels where needed) — flagged, not changed.

## Verification

- `npx tsc --noEmit` — clean (0 errors).
- `npx eslint src/components/layout src/components/ui src/components/inbox/bubble/MessageActionsMenu.tsx` — clean (0 errors/warnings).
