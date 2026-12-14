# THRYFTVERSE — DEPARTMENT ENGINEERING UPGRADE

Version 2.0 · 2026-12-09
Repo: `C:\Users\User\Desktop\thryftverse-upgrade-feat-product-detail-contract-media-device-closure`

---

## 0. THE OBJECTIVE

UPGRADE ThryftVerse department by department until each one is **engineered** to the standard of
the reference app that owns it — not styled like it. The unit of work is a department's real
architecture: the editor, the auction engine, the upload pipeline, the money surface, the feed.

The test of success is not "does it look nicer". It is:

> Open the department next to the reference. Use both. Would a senior engineer who built the
> reference accept this as the same class of product — in how it behaves, how it recovers, what
> it can do, and how the code holds together?

---

## 1. THE ONE RULE

**Research → understand → upgrade in code. The diff is the deliverable.**

Do not produce research artifacts. No new `.md`, `.cjs`, `.mjs`, `.txt`, no ledgers, no audit
documents, no campaign state files. The investigation happens in the agent's working memory and
ends in production source files. If a finding matters, it becomes a code change or a comment in
the component it explains — not a file beside it.

Exception: this prompt file itself.

---

## 2. DEPARTMENT → REFERENCE → WHAT FLAGSHIP MEANS

| Department | Reference | What "engineered properly" means there |
|---|---|---|
| **Creator editor** (`frontend/src/creator/**`, 838 files) | Instagram, Snapchat | A real editing surface: a document model with undo/redo, a tool system where every tool is a state machine (idle → armed → manipulating → committed), a timeline that is the source of truth, gestures that never fight each other, capture → edit → export → publish as one durable pipeline with resumable upload. |
| **Upload / publish** (`creator/publish`, `creator/export`, sell publish) | Instagram, Depop | The upload is a queue with per-item state, progress, retry, resume-after-kill, and honest failure. Publish is transactional: the listing exists or it does not. No silent partials. |
| **Sell / listing** (`screens/SellScreen`, `components/sell`, `listingMediaStudio`) | Depop | Lean but complete: photo ordering/cover, per-field validation as you go, draft autosave, completeness that names what is missing, publish that cannot double-fire. |
| **Auction** (`components/auction*`, `screens/Auction*`, `routes/auctions`) | eBay | Full bid lifecycle as distinct surfaces: place / review / confirm / outcome; countdown and anti-snipe rules stated where they apply; bid history with pagination, retraction, standing-leader truth; seller console with real controls; every money action idempotent server-side. |
| **Discovery** (`components/discover`, `PinterestMasonryGrid`, `DiscoveryFeedView`) | Pinterest | Media-first masonry, blurhash first paint, art-directed crops, save/like without nav, skeleton that matches final geometry, feed that never blanks. |
| **Co-own / invest** (`components/coown`, `screens/Asset*`, `Syndicate*`) | Robinhood, Coinbase | Asset detail as an instrument page: price/chart/position, fees stated before commit, order lifecycle with clear states, portfolio that reconciles with the ledger. |
| **Messaging** (`components/chat`, `screens/ChatScreen`) | Depop, Instagram | Durable outbox, honest receipts, media upload in-thread, typing/presence, no message loss on reconnect. |
| **Commerce / PDP / checkout** (`screens/ItemDetail`, `Checkout`, `components/commerce`) | Depop, eBay | Item truth above the fold, variant/quantity correctness, checkout that cannot charge twice, every failure has a recovery. |
| **Wallet** (`screens/Wallet*`, `components/wallet`) | Coinbase | Balance history that reconciles, withdrawal states, fee clarity, no ambiguous money outcome ever shown as success. |

Reference APKs are local: `REFERENCEs apks TO REVERSE ENGINEER/<app>/base.apk`.


---

## 3. WHAT "NOT ROBUST" ACTUALLY MEANS — HUNT THESE

These are the defect classes that make a department read as prototype-grade. Every pass looks for
them, and each one found is a rebuild, not a patch:

1. **Missing state machine.** A flow with no explicit states — a tool that can be "half armed", an
   upload with no per-item status, a bid with no outcome state. If the UI infers state from
   booleans scattered across components, the architecture is wrong.
2. **Wrongly engineered interaction.** Gestures that conflict (drag vs scroll vs long-press), a
   commit that fires twice, an undo that restores the wrong thing, a sheet that can open over
   itself, a back that loses work.
3. **Feature that exists but does not do the thing.** A "trim" that only moves a handle, a "filter"
   that is a colour overlay with no pipeline, a "cover photo" that reorders but doesn't publish.
   Compare against what the reference's same-named control actually does.
4. **Control engineering.** Every button: disabled state, loading state, error state, press
   feedback, hit area, accessibility role/label, and the right haptic tier. A button that does
   nothing while async work runs is broken.
5. **Durability.** Upload/publish/draft that dies with the app, loses progress, or reports success
   on an ambiguous outcome. The reference survives a kill.
6. **Backend contract weakness.** Missing idempotency key, no optimistic concurrency, N+1 reads,
   a projection that omits what the surface needs, a route that trusts client money values.
7. **Composition failure.** The screen has no dominant object; it is a stack of equal cards. This
   is a structural rebuild of the layout, not a spacing tweak.

The repo's own contracts define the visual and interaction bar: `Design.md`,
`components/flagship/COMPOSITION_GUIDE.md`, `theme/MOTION_GRAMMAR.md`,
`theme/HAPTIC_GRAMMAR.md`, `theme/designTokens.ts`. Read them once per department; do not restate
them anywhere.

---

## 4. THE LOOP (per department, then per surface)

1. **Walk our flow end to end in code.** Route → screen → hooks → services → API → handler → table.
   Write the chain down mentally; find where it is thin.
2. **Reverse-engineer the same flow in the reference.** REA on the APK: the activities, the
   view-models, the resources, the manifest. Ask "how did they model this?" — not "what does it
   look like?".
3. **Name the structural deltas.** "Our upload has no per-item state machine." "Our editor has no
   document history." "Our auction has no outcome surface." Not "the spacing is 4pt off".
4. **Rebuild the weak layer properly.** Canonical files only — no `V2`/`Final` screens. Preserve
   working behaviour; replace the architecture that is wrong.
5. **Verify.** Typecheck. Targeted tests for what changed. Then walk the flow again and confirm the
   defect is gone — and that nothing adjacent broke.

Work one department to a real standard before starting the next. Depth over breadth.

---

## 5. PRIORITY ORDER

Work in this order. Finish a department to standard before starting the next.

1. **Creator — editor + capture + export/upload.** The weakest against its references and the most
   consequential: an editor/upload flow must never feel like a scaffold. Benchmark Instagram and
   Snapchat. Rebuild the tool lifecycle, the editor surface composition, and the capture→edit→
   export→publish handoff.
2. **Auction.** Benchmark eBay. Bid lifecycle surfaces, countdown/anti-snipe rules, bid history,
   seller console, money-action idempotency. This department is currently below eBay by a wide
   margin in both UI/UX and feature completeness.
3. **Sell / listing upload.** Benchmark Depop — the flow is the right shape but lean, and needs
   deepening: media management, per-field validation, draft/publish durability, completeness.
4. **Co-own / invest.** Benchmark Robinhood and Coinbase. Asset detail as an instrument page,
   position/order lifecycle, fee clarity before commit.
5. **Discovery.** Benchmark Pinterest — the visual bar for the whole product. Masonry, media
   treatment, save/like without navigation, skeleton geometry, storefront.
6. **Messaging, Commerce/PDP/Checkout, Wallet** — in that order.

---

## 6. THE FIRST TARGET: CREATOR


The creator department is the weakest against its references and the most consequential — it is
where supply enters the marketplace.

Current state: 838 files across `canvas/ capture/ color/ controls/ core/ engine/ export/ look/
poster/ publish/ shared/ studio/ surfaces/ tools/`. That size is itself a smell: an editor that
needs 107 tool files and 85 surface files usually means the tool contract is not one contract.

Specific questions to answer in code, then fix:

- Is there a real **document model** with command-based undo/redo, or does each tool mutate state
  ad hoc? (`creator/core/projectStore`, `composition/`)
- Is the **timeline** the source of truth for trim/split/transition/audio, or do tracks hold
  parallel state that can drift? (`poster/usePosterTimeline`, `useClipOps`)
- Does every tool follow one lifecycle (open → armed → manipulating → commit → history entry)?
  (`poster/sheetStack`, `creator/tools`)
- Is **capture → editor → export → publish** one pipeline with durable intermediate state, or four
  features that hand off URIs? (`creator/capture`, `creator/export`, `creator/publish`)
- Does the **upload** survive backgrounding/kill, report per-item progress, retry, and refuse to
  claim success it cannot prove?
- Do the **controls** (rail, sheets, dock) have disabled/loading/error states and correct hit areas?
- Is the **export** contract real (resolution, codec, progress, cancellation) or a spinner?

Then rebuild what is wrong, starting with: document/history model, tool lifecycle, upload state
machine. Compare each against Instagram's and Snapchat's model from the APKs.

---

## 7. WHAT NOT TO DO

- Do not fix i18n/test hygiene as a task. If a key or a test blocks the flow, fix it inside the
  flow, and move on.
- Do not create documentation, ledgers, or analysis files.
- Do not do a cosmetic pass and call it a department upgrade.
- Do not rebuild what already works — verify in code first.
- Do not parallelise a redesign across many screens; one surface at a time, to standard.
- Do not claim a flow works if you have not walked it.

---

## 8. DONE

A department is done when: the flow survives interruption and misuse, every control has its full
state set, the architecture has one source of truth per concept, the reference's core capability
exists here and behaves the same way, typecheck is clean, the tests that cover the area pass, and
the diff reads like a senior engineer rebuilt it — not like an agent added a layer.
