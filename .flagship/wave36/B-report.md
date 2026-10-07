# Wave 36 — Agent B report: comms / support / notifications chrome

Scope owned: `web/src/components/inbox/**`, `notifications/**`,
`convsearch/**`, `appeal/**`, `report/**`, `support/**`, `review/**`.

## The change — quiet text for state, thin strokes for actions, flat canvas for lists

The audit found the comms lane was already largely on the Wave 35 grammar:
flat `divide-y` rows, hairline strips, legitimate iMessage bubbles with
asymmetric tail corners, brand primary actions, `aria-live` arrival regions,
and `ui/Chip` already outline-styled. What remained was a consistent set of
small tells — containers and fills doing the label's job a second time:

- **Status pills on objects that already carry the state** — the "Countered"
  badge on the offer card, "Sold" badges on listing surfaces, ticket status
  badges. The card/strip is the containment; a filled chip inside it is a
  second box.
- **Grey-filled secondary chrome** — `variant="secondary"` Counter and
  Contact support buttons; filled `bg-surface-alt` link-buttons and chips.
- **Card-in-list containment** — the request row rendered a tinted
  `bg-brand-subtle` card inside a `divide-y` list; the AI trust disclosure
  was a bordered box inside an assistant bubble.
- **Duplicated counts/labels** — a `+N` pill restating "X and N others…",
  a Support subtitle enumerating the three sections below it.
- **Off-token surfaces** — `bg-surface` (#F5F5F5 in light) rendering the
  item-context strip and commerce cards as grey blocks on a white canvas,
  and four named-entity fields using the search-well fill instead of the
  app `bg-input` field token.

## What changed (file:line)

### Inbox — the offer card and thread context
- `inbox/OfferCard.tsx` — the "Countered"/status `Badge` is now quiet
  semibold text in the same semantic tones (`STATUS_TONE`, L30–40); the
  card itself is `bg-surface-elevated` (a real card white/lifted surface,
  not the grey `bg-surface` fill, L114); Counter moved
  `variant="secondary"` → `variant="outline"` (L193). Accept stays
  `variant="primary"` — the one filled action.
- `inbox/panel/ChatListingContext.tsx` — the item-context strip drops
  `bg-surface`: flat canvas + the existing `border-b` hairline (L30);
  "Sold" is now quiet meta text, not a `Badge` (L46–48). Doc comment
  corrected — it is a context line, not a card.
- `inbox/ListingShareCard.tsx` — same commerce-object surface:
  `bg-surface` → `bg-surface-elevated` (L107); "Sold" badge → quiet text
  (L86–88). The bordered tile is retained — it is a deep-linkable listing
  object embedded in the stream, the meaningful-containment case.
- `inbox/ConversationRow.tsx` — the deal-context lozenge
  (`rounded-md bg-surface-alt`) is now quiet trailing meta text
  (L227–246): title · price/state inline on the preview line, no fill.
- `inbox/list/RequestRow.tsx` — flattened: the tinted card
  (`rounded-lg border-l-2 border-brand bg-brand-subtle`) inside the
  divided Requests list is gone; the row is a flat `px-4 py-3` list row
  with the stretched link, inline Decline(outline)/Accept(primary) dock
  and focus-parking `data-request-row` marker unchanged (L34–86). The
  section label and the action buttons already communicate "request".
- `inbox/panel/ChatStreamUtils.tsx` — `NewMessagesDivider` drops the
  `bg-brand-subtle` lozenge: brand text between the two brand hairlines
  (L91–109).
- `inbox/GroupInfoHero.tsx` — "Add group description" is now a quiet
  brand text action, not a `bg-brand-subtle` chip (L133).
- `inbox/newMessage/NewMessageMembersStage.tsx` (L65–84) and
  `inbox/AddMembersSheet.tsx` (L93–111) — selected-member tokens moved to
  the shared removable-token `ui/Chip` grammar (`selected` stroke, inert
  label, named remove button, `aria-describedby`) replacing bespoke grey
  `bg-surface-alt` buttons. Identity is carried by the username (the
  unique key); removal is a dedicated `removeLabel` affordance rather
  than a whole-chip press.
- `inbox/composer/ComposerBanners.tsx` — edit/reply staging bars
  `bg-surface` → `bg-surface-elevated` (L46, L72): brand edge + border is
  the containment; the fill now matches the commerce-object token.

### Notifications
- `notifications/NotificationRow.tsx` — removed the `+N` aggregated pill:
  the composed sentence already reads "X and N others liked your item";
  the pill was a badge restating the copy (L99–102).

### Convsearch
- `convsearch/AITrustSignal.tsx` — the disclosure was a bordered card
  inside the assistant bubble; now a flat group separated by a hairline
  (`border-t`, L55–66). The "Demo" marker is plain label text, not a
  bordered mini-chip (L73–75). Confidence dot + label, source line and
  progressive-disclosure chevron unchanged.
- `convsearch/ChatTurns.tsx` — "Open these results" was a filled
  `bg-surface-alt` link-button; now a quiet semibold brand link with the
  forward glyph and a `::after` 44px hit pad (L237–248).
- `convsearch/ChatComposer.tsx` — the prompt field now uses the app
  `bg-input` token (white/1px border field grammar, L41) instead of the
  `bg-surface` grey.

### Support
- `support/TicketListRow.tsx` — the trailing `Badge` is quiet status text
  (`STATUS_INK` maps `statusMeta.badge` → semantic ink, L15–22, L67–69).
  The leading status icon is retained — it is the row's glyph, not a
  duplicate container. Row `aria-label` still names topic + case status.
- `support/TicketThread.tsx` — the header `Badge` is now an icon +
  semibold text status in the same ink mapping (L27–33, L49–58); case
  ref, timeline sidebar and message thread carry the rest.
- `support/SupportHub.tsx` — Contact support moved
  `variant="secondary"` → `variant="outline"` (L218); dropped the h1
  subtitle "Cases, answers and ways to reach us." — it enumerated the
  three sections rendered directly below (duplicate-label tell).

### Review / report / appeal
- `review/ReviewPublishedView.tsx` — published-review tags were a row of
  filled `bg-surface-alt` chips performing chip-ness on read-only record;
  now a quiet `·`-separated meta line (L59–66).
- `appeal/AppealView.tsx`, `report/**` — audited, no changes needed:
  fields already run `bg-input` + 1px border, selected report-reason rows
  use `bg-brand-subtle` as a genuine selection fill, and submit actions
  are `variant="primary"` throughout.

### Field grammar alignment
- `inbox/EditGroupSheet.tsx` (L230, L245) and
  `inbox/newMessage/NewMessageDetailsStage.tsx` (L66, L83) — the group
  name/description fields moved `bg-surface-alt` → `bg-input`, matching
  the support/report/review form token (they already carried
  `border border-border` and `text-input-text`).

## Deliberately retained patterns

- **Notice/mode bands** — `ChatSafetyBanner`, `MessageRequestBanner`,
  `PinnedMessageBar`, `ChatSearchRail` and the group-description strip all
  keep `bg-surface-alt` + `border-b`: one consistent transitory-band
  grammar at thread level, earned by state, not a card.
- **Chat bubbles** — `rounded-chat` + asymmetric tails, no shadow; the
  sanctioned iMessage grammar per the brief.
- **Unread markers** — dot (1) / count pill (>1, muted dims), typing
  dots, delivery glyphs, online dot, group `+N` mosaic overlay, pin/mute
  icons: functional state signals, kept.
- **Selection fills** — active conversation row, `PermissionsSection`
  options, `NotificationFilterSheet` active row, `ReportReasonList`
  selected tile, `MessageReactionChips` reacted state: containment for
  selection meaning.
- **Functional media overlays** — video play badge + scrim, shared-media
  selection rings, `ReviewPhotoStrip`/`ReportEvidenceGrid` count/check
  overlays, cover-edit camera buttons, `MediaLightbox`: real media
  affordances, not labels.
- **Composer/search wells** — the chat input bubble, `VoiceRecordingBar`,
  search fields (`border-transparent bg-surface-alt` +
  `focus:border-border`): the app's deliberate input-well grammar,
  distinct from the `bg-input` named-field token.
- **Floating surfaces** — menus/sheets keep `bg-surface`/`elevated` +
  `shadow-floating`: legitimate overlays.
- **Notification kind badge** — the accent icon badge on the actor thumb
  (mobile breakpoint) is the sole type coding in the row and aids
  scanability; kept per its embedded rationale. Desktop already shows a
  bare accent glyph.
- **Jump-to-latest pill** — `bg-brand` + shadow is a floating action,
  not chrome.

## Gates

- `npx tsc --noEmit` — **clean** (exit 0).
- `npx eslint` on all 20 touched files — **clean** (no output).
- `node scripts/anti-patterns.mjs` — **13/13 enforced detectors clean —
  0 violations**. Report-only advisories unchanged from Wave 35
  (`on-media-status-token-advisory` 38, pre-existing).
- No `variant="secondary"` or `ui/Badge` imports remain anywhere in the
  owned directories.

## Screenshots (server :3021)

- `research/audit-views/wave36-live/post-b-inbox-1440.png`
- `research/audit-views/wave36-live/post-b-inbox-390.png`
- `research/audit-views/wave36-live/post-b-inbox-c1-1440.png` — the
  countered-offer thread (fixture `c1`) evidencing the OfferCard fix
- `research/audit-views/wave36-live/post-b-inbox-c1-390.png`
- `research/audit-views/wave36-live/post-b-notifications-1440.png`
- `research/audit-views/wave36-live/post-b-notifications-390.png`
- `research/audit-views/wave36-live/post-b-help-1440.png`
- `research/audit-views/wave36-live/post-b-help-390.png`

## Concerns

- **`orders/OfferRow.tsx`** (L238) renders the same offer action matrix
  with a `variant="secondary"` Counter and `ui/Badge` status — the
  /orders lane's copy of the pattern I just fixed in inbox; flagged for
  the orders owner, not edited (out of scope).
- `ui/Badge`, `ui/Button` shared primitives are untouched by design —
  call sites moved to quiet text / outline rather than the primitives
  being reshaped.
- Selected-member tokens now render without the tiny leading avatar
  (`ui/Chip` has no leading-media slot and a `<div>` inside the label
  `<span>` would be invalid nesting). Usernames are the unique identity;
  flagged in case the token grammar later grows a media variant.
- `_w36-shots.mjs` remains an untracked capture script in `web/` — kept
  for the audit trail (now emits `post-b-*` for the three routes +
  thread).
- During verification a parallel lane left `orders/DispatchExtensionBanner.tsx`
  and `orders/list/OrdersListContent.tsx` mid-edit broken (JSX comment
  inside an opening tag), which briefly 500'd the shared dev server. They
  self-corrected at ~17:32; `tsc --noEmit` was re-run clean project-wide
  and all captures were re-taken after recovery.
