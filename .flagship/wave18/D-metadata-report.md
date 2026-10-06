# Wave 18 · Task D — Route-family metadata coverage

## Summary

The audit's "metadata in 1 place" was stale: a prior wave had already added
`export const metadata` / `generateMetadata` to every server `page.tsx` under
`web/src/app/` (auth, settings, co-own, support, verification, search, all
`[param]` detail routes, etc.). The real gap was the ~28 route families whose
pages are client components (`'use client'`) and therefore cannot export
metadata.

This pass covered every remaining family by adding thin **server** `layout.tsx`
files that export `metadata` and render `{children}` inside a bare fragment —
zero DOM change. Where a server layout already existed (`seller-hub`), the
metadata export was added to it. One server shell page (`outfits/builder`)
received metadata directly.

Titles follow the existing house style — short plain names that resolve
through the root layout's `%s · ThryftVerse` template. Descriptions are one
honest sentence each, grounded in the pages' own header comments (no live-data
promises on fixture-mode surfaces).

## New layout.tsx files (client-page families covered)

| Layout | Title | Covers |
|---|---|---|
| `agents/layout.tsx` | Agents | `/agents`, `[id]`, `algorithm`, `builder`, `ledger`, `memory`, `studio` |
| `appeal/layout.tsx` | Appeal | `/appeal` |
| `auctions/layout.tsx` | Auctions | `/auctions`, `create`, `my-bids` (`[id]` keeps its own `generateMetadata`) |
| `bag/layout.tsx` | Bag | `/bag` |
| `categories/layout.tsx` | Categories | `/categories` |
| `checkout/layout.tsx` | Checkout | `/checkout` |
| `collections/layout.tsx` | Collections | `/collections` |
| `creator-analytics/layout.tsx` | Creator analytics | `/creator-analytics` |
| `explore/layout.tsx` | Explore | `/explore` (`collection/[id]` keeps `generateMetadata`) |
| `galleria/layout.tsx` | Galleria | `/galleria` (collection/editorial `[id]` keep `generateMetadata`) |
| `help/layout.tsx` | Help centre | `/help` |
| `inbox/layout.tsx` | Inbox | `/inbox`, `[id]`, `[id]/info`, `join` |
| `invite/[code]/layout.tsx` | Invite | `/invite/[code]` (`/invite` server page keeps its own) |
| `live/layout.tsx` | Live shopping | `/live` (create/host/replay server pages keep their own) |
| `moodboards/layout.tsx` | Moodboards | `/moodboards` |
| `notifications/layout.tsx` | Notifications | `/notifications` |
| `offers/layout.tsx` | Offers | `/offers` |
| `orders/layout.tsx` | Orders | `/orders`, `[id]`, `[id]/receipt` |
| `outfits/layout.tsx` | Outfits | `/outfits`, `[id]` |
| `poster/layout.tsx` | Poster | `archive`, `highlight/[id]`, `[id]/activity` (`[id]` keeps `generateMetadata`) |
| `profile/layout.tsx` | Profile | `/profile`, `edit` |
| `pulse/layout.tsx` | Pulse | `/pulse` |
| `review/[orderId]/layout.tsx` | Write a review | `/review/[orderId]` |
| `saved/layout.tsx` | Saved | `/saved` |
| `u/[username]/followers/layout.tsx` | Followers | `/u/[username]/followers` |
| `u/[username]/following/layout.tsx` | Following | `/u/[username]/following` |
| `wallet/layout.tsx` | Wallet | `/wallet`, `convert`, `exchange`, `history`, `payouts`, `send`, `withdraw` |

**27 new layout files.**

## Existing files extended

- `seller-hub/layout.tsx` — server layout already existed; added
  `export const metadata` (`title: 'Seller hub'`). Covers `/seller-hub` and all
  12 client sub-pages (`analytics`, `auctions`, `bulk`, `earnings`,
  `fulfilment`, `fulfilment/label`, `listings`, `listings/[id]`, `promotions`,
  `quick-replies`, `settings`, `storefront`; `import` is a server page that
  already had its own).
- `outfits/builder/page.tsx` — server shell (not client); added
  `export const metadata` directly (`title: 'Outfit builder'`).

## Already covered (no change)

- Every server `page.tsx` already exported `metadata` or `generateMetadata`:
  `about`, `auth/*`, `browse`, `buyer-protection`, `category/[slug]`,
  `co-own/**` (hub + all sub-routes + `[id]` generateMetadata chain),
  `collection/[id]`, `create`, `explore/collection/[id]`,
  `galleria/{collection,editorial}/[id]`, `invite`, `item/[id]`,
  `live/{create,host/[id],[id]/replay}`, `look/[id]`, `moodboard/[id]`,
  `onboarding`, `poster/[id]`, `privacy`, `search/*`, `sell`,
  `seller-hub/import`, `settings/**`, `support/*`, `sustainability`, `terms`,
  `u/[username]` + `bundle`, `verification/**`, and the root layout.
- `settings/layout.tsx` — left unchanged; every settings page already exports
  its own metadata, so a family-level export would be dead code.

## Skipped / noted

- `src/app/page.tsx` (home) — client component, but its only enclosing layout
  is the root layout, which is out of scope ("don't touch root"). The root
  layout's default title/description already covers `/` correctly.
- Per-route `generateMetadata` for param routes — explicitly out of scope; no
  new data fetching was added. Param routes under client families inherit
  honest family-level titles (`Orders`, `Poster`, `Inbox`, …) from the new
  layouts, while server param pages keep their richer per-item
  `generateMetadata`.

## Verification

- `cd web && npx tsc --noEmit` → exit 0.
- `npx eslint` on all 29 touched files → exit 0, no warnings.
