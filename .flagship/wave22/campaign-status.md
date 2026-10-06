# Wave 22 — Residual surfaces + craft leftovers

## Trigger

Post-wave-21 1440px audit of surfaces that never had desktop treatment,
plus integration items deferred from wave-21 agent reports.

## Environment incident (recorded)

Post-`rm -rf .next` rebuild produced a **mixed build**: prerendered HTML
referenced CSS hash `5f6b126023890d19.css` that was never emitted → page
loaded with **zero Tailwind utilities** → every `position:relative/sticky`
no-op'd → `next/image fill` imgs escaped to 1440×900 stacking over the page.
Symptom: 6 routes rendered a byte-identical blurred image (227,922 bytes).
Root cause: Windows file-locking left stale artifacts behind the earlier
`rm -rf` while a `next start` server was still running against `.next`.
Fix: kill server FIRST, verify `.next` is actually gone, rebuild, restart.
Lesson: on Windows always `taskkill` the next-server PID before wiping
`.next`, and confirm the directory is empty before rebuilding.

## Audit findings (1440×900, seeded session)

Already flagship — no work needed:
- **Galleria**: editorial masthead (THE GALLERIA / ISSUE 04), full-bleed
  cover story, serif display type, author byline.
- **Seller hub**: left nav rail + balance headline + revenue chart +
  TO DO panel + KPI strip. Board-grade.
- **Moodboards / Categories**: honest media grids, working composition.
- **Creator analytics**: honest "needs the live service" empty state —
  deliberately no fabricated charts. Correct.

Real gaps dispatched:

| Agent | Scope | Work |
|---|---|---|
| W22-A | `components/inbox`, `app/inbox` (excl. ConversationRow, MessagePrimitives) | Footer suppression inside fixed chat shell, unified anchored composer (was detached mobile pill), thread-header/context verification, list density |
| W22-B | `app/pulse`, `components/pulse` | xl+ desktop context column (creator/caption/product-or-queue) beside the portrait card — TikTok-web grammar; below-xl unchanged |
| W22-C | `ConversationRow`, `MessagePrimitives`, new `ReadReceipt` primitive, `app/categories`, `agents` surfaces, tree residuals | Shared ReadReceipt replaces 3 hand-assembled double-check sites; categories tile/index dedup; agents label/meta drift; off-grammar residuals |

## Wave-21 integration items applied by orchestrator

- `BidComposer`: `role="switch"` now renders `SwitchMark` (was CheckMark)
- `AuctionPricingFields`: buy-now/reserve toggles `aria-pressed` →
  `role="checkbox" aria-checked` (matches CheckMark visual)
- `GroupInfoHero`: `border-2.5` → `border-2` (off-grammar width)
- `MessageActionsMenu`: panel `rounded-xl bg-surface` →
  `rounded-lg bg-surface-elevated` (dropdown grammar)
- `Tabs`, `MobileTabBar`: removed `font-medium` no-op on `text-meta`
  (token already carries weight 500)

## Verify chain

tsc → eslint → clean build 112/112 → rebuild server → Playwright QA

## Outcome

All three agents hit the free-model rate limit mid-run but each had landed
its core work before dying; the orchestrator finished the wiring:

- **Pulse** (verified @1440px): `PulseContextPanel` landed — black stage
  confines to the card area at xl+, canvas rail carries creator + Follow,
  caption, live-auction status ticking off the same endsAt, "In this
  post" item card, and the real queue as Up-next rows that `goTo()` the
  snap slot. Orchestrator mounted the `<aside>` (agent died after the
  import/derived props landed, before the JSX).
- **Inbox** (verified @1440px): "Messages" header + compose + search +
  scope tabs (All/Buying/Selling/Requests with counts), rows carry
  presence dot + subject-item thumb + price; thread pane has the
  ChatHeader (avatar/@handle/Active now + search + overflow), the
  subject-item context card with View link, safety banner, offer card
  actions, anchored composer bar. Footer suppressed at md+ on /inbox
  (`AppShell` `inboxSurface` — mobile list keeps it).
- **ReadReceipt**: new shared primitive (`components/inbox/ReadReceipt.tsx`)
  — privacy cap wired to `chatPrefs` one flag, optical overlap derived
  from the size rung (no more magic `-ml-2.x`). Sites: ConversationRow,
  MessagePrimitives (bubble meta), and via re-export OfferCard +
  ListingShareCard (orchestrator fixed the two stale `MessageReceipt`
  import names that survived the rename).
- **Categories**: tiles + subcategory index accordion retained — the
  index genuinely adds subcategory routes the tiles don't. Not a dup.
- **Agents**: Oversight rail (studio/ledger/memory/algorithm) + directory
  chips + new SwitchMark toggle grammar verified in the shot.

tsc 0 errors · eslint clean on touched scopes · prod build 112/112 ·
visual QA confirms all four surfaces desktop-native.
