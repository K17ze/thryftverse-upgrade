# W29-T2 — IconButton API holes + circular-button clone migration

## Status: DONE — all gates green

## API changes (`web/src/components/ui/IconButton.tsx`)
- `href?: string` → renders `next/link` `<Link>` with the identical className/aria contract; `type`/`disabled` lifted out so only `type="button"`-era attrs reach the button branch (`type={type ?? 'button'}` now honours `type="submit"`).
- New chrome state `onMediaFilled` — filled `bg-overlay text-scrim-text-primary` circle + `hover:opacity-80` for controls on bare media.
- `onMedia`/`onMediaFilled`/`contained` remodelled as a discriminated union (one axis, mutually exclusive — `onMedia + onMediaFilled` is now a compile error). All existing callers pass a single flag; no breakage.
- `onMedia` hover converged to `hover:bg-scrim-text-primary/10` (the grammar every on-media clone already authored; old `hover:bg-surface-alt` rendered a theme-surface circle over imagery).
- forwardRef widened to `HTMLButtonElement | HTMLAnchorElement`; per-branch ref casts.

## Migrations (all listed sites)
- explore/page.tsx — camera Link → `href` IconButton (canvas variant; bespoke `text-secondary`/`bg-brand-subtle` hover converged to standard grammar).
- notifications/page.tsx — settings Link → `href` IconButton (was already exact grammar).
- PosterClient.tsx + poster/highlight/[id]/page.tsx — frame arrows → `onMediaFilled`; `hidden lg:flex` rewritten as `max-lg:hidden` (TW4 emits `.inline-flex` after `.hidden`, so base-`hidden` would lose to the component's `inline-flex`; `max-*` variant wins inside the media query — same pattern as MediaLightbox's `max-sm:hidden`).
- MediaField.tsx — replace/remove pair `bg-media-overlay-scrim` → `onMediaFilled` (`bg-overlay` ≈ same 0.6 scrim fill).
- HostLiveRoom / HostScheduledRoom / HostBroadcastRoom / HostBroadcastBackstage — `/live` back Links → `href` IconButton; backstage camera-preview close (was 36px `h-9 w-9`, sub-44 hit) → `onMediaFilled` 44px target.
- ProfileCoverBand — both cover-edit Links → IconButton (`onMedia` on media; default on flat canvas). Brief cited line 175 — file is 122 lines; only the two Link sites existed.
- RequestRow — block button → IconButton + `hover:text-danger-text` (idle glyph converges muted→primary; muted cannot override `text-text-primary` in TW4's sorted cascade).
- SearchHeaderBar — photo-search Link → `href` IconButton.
- HeaderSearchForm — submit button → `type="submit"` IconButton, `hover:text-brand` preserved (different property than base `hover:bg-*`, no conflict).
- PosterBottomScrim — F3: send converged from filled `bg-overlay` to `onMedia` transparent + drop-scrim (scrim-region grammar, matches LiveChatRail).

## Verification
- `npx tsc --noEmit` — clean (exit 0).
- `npx eslint` on all 15 touched files — clean.
- `node scripts/anti-patterns.mjs` — 0 violations (pre-existing report-only WARN unchanged).
- Keyboard: `href` branch is a real `<a href>` — focusable + Enter-activatable identically to the Links it replaced.

## Concerns
- Remaining clone inventory (outside ownership, for a follow-up wave): LiveReactions.tsx:111, GalleriaBanner.tsx:81, MarketRow.tsx:57, AuctionWatchButton.tsx:75, ModuleSection.tsx:176, ComposerInputBar.tsx:159, OrdersSearchBar.tsx:28, ClosetGrid.tsx:143, OutfitCard.tsx:84, FeedUnits.tsx:104, VisualSearchResultsGrid.tsx:92, EditableMoodboardGrid.tsx:145–168, SearchLanding.tsx:266, ConvertFormSection.tsx:133, ArchiveCards.tsx:122/130, saved/page.tsx:361, alerts/AlertRow.tsx:135, CreateFlow.tsx:329, LookClient.tsx:318/326, FeedItemMenu.tsx:184, SortablePhotoStrip.tsx:234/244, SellPreviewCard.tsx:47, EditGroupSheet.tsx:130/171, GroupInfoHero.tsx:56/107, ProfileHeroIdentity.tsx:178, BackToTop.tsx:34 (bespoke bordered variant), MediaAttachment.tsx:44 (span, not control).
- `web/DESIGN-SYSTEM.md:151` documents the old API (`onMedia`, `contained`) — outside T2 ownership; doc needs a wave owner update to add `href`/`onMediaFilled`.
- Tone deltas from convergence: explore/SearchHeaderBar camera (secondary→primary glyph, brand-subtle→surface-alt hover), coverless-profile camera (muted→primary), RequestRow block (muted→primary). All deliberate single-grammar outcomes.
- Transient foreign edits observed mid-run (TradeFormComposer import path, livehost files) — left untouched per charter.
