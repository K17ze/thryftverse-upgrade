# ThryftVerse Web

The canonical Next.js browser application for Thryftverse. It shares product
domains and backend contracts with the Expo app, while platform support and
feature depth vary by workflow. It is the supported browser acceptance target;
the Expo React Native Web runtime is a preview and does not imply browser parity.

- **Stack:** Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS v4 ·
  TanStack Query · Zustand · Zod
- **Design:** `DESIGN-SYSTEM.md` is the binding contract — dark-first luxury,
  editorial typography (Inter + Playfair), media-first surfaces.
- **References:** Pinterest (masonry/media), Vinted (commerce), eBay (trust),
  Instagram (social/inbox).

## Run

```bash
npm run frontend:web        # from the repository root
# or: cd web && npm install && npm run dev
```

`npm run frontend:web:preview` starts Expo's React Native Web preview. Use that
for layout/platform previews; use this Next.js application for browser-specific
payments, background push, streaming, and persistent browser storage.

The browser dependency boundary is checked with `npm --prefix web run
typecheck:standalone`. It verifies types with root and native `node_modules`
excluded from resolution, so a web-only install cannot accidentally rely on the
Expo app's packages. Pure shared creator geometry, artwork and effect recipes
remain source dependencies in the repository.

Data modes (`.env`):

```env
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000  # backend/api base
NEXT_PUBLIC_DATA_MODE=live                      # or "fixture" for the demo dataset
```

`NEXT_PUBLIC_DATA_MODE` is never a silent default: an API base alone selects
`live`, and a production build with neither an API base nor an explicit mode
fails the build (`src/lib/dataMode.ts`). `fixture` is an explicit demo choice —
a production fixture deployment renders a persistent "Demo deployment" strip
(`FixtureModeBanner`) so the bundled dataset never passes for a live product.

### Live mode

Set `NEXT_PUBLIC_DATA_MODE=live` and `NEXT_PUBLIC_API_BASE_URL` to the shared
backend (`backend/api`, Fastify). Supported features call the same authenticated
backend domain contracts as native clients. Some workflows remain platform
limited or have different editing depth; consult the [capability index](../docs/product/README.md)
and its implementation evidence rather than inferring parity from a route or
service module.

Auth session persists in `localStorage` (Bearer tokens, refresh-on-401). In
live mode sign-in/sign-up/sign-out use the backend session. Fixture mode keeps
the bundled design dataset and browser-local demo persistence; that behavior is
not a cross-device or backend durability check. Production builds must explicitly
choose `live` or an intentional fixture demo, and live mode requires an API URL.

Co-Own syndicates, annual statements, recurring orders and agent ledger flows
have live backend integrations. External provider credentials and backend
configuration still determine which runtime actions can complete. Fixture and
live coverage can differ; unavailable capabilities should remain visible as
unavailable/error states, never be inferred from demo data.

## Map

```
src/
  app/            routes — home, explore, search, item/[id], sell, inbox,
                  notifications, profile, u/[username], saved, orders,
                  checkout, bag, wallet, offers, settings, live, galleria,
                  categories, look/poster/moodboard viewers, static pages
  components/
    ui/           primitives — Icon (semantic Ionicons), Button, IconButton,
                  AppImage (CachedImage), Avatar, Chip, Badge, Sheet, Toast,
                  Skeleton, EmptyState
    layout/       AppShell, Header, MobileTabBar, Footer
    cards/        ProductTile (canonical listing tile)
    feed/         MasonryGrid (balanced-column Pinterest feed), FeedUnits,
                  StoryRail, SegmentedControl
    <dept>/       department components (pdp, inbox, profile, sell, …)
  lib/
    contracts/    domain types — mirrors frontend/src/domain + contracts
    api/          data client — fixture | live (backend/api routes)
    data/         fixture dataset (design mode source of truth)
    hooks/        TanStack Query hooks — the only data path for screens
    store/        zustand — wishlist, saved, bag, liked looks
    session/      session provider — user / guest states
    utils/        price/time formatting, media geometry & focal points
  theme/          tokens.ts — port of mobile designTokens + colors
```

## Design rules (short)

- Media is the color; flat canvas + hairlines; restraint over decoration.
- One icon family (`Icon`, io5), one chip, one button grammar, one radius grammar.
- 44px hit targets, 20–24px glyphs, `drop-scrim` on media — no chrome circles.
- `tnum` on all money. `pressable` on all interactive elements. No emojis.
- Every surface: loading skeleton + empty state + populated state.

See `DESIGN-SYSTEM.md` for the full contract.
