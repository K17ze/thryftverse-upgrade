# W29-T3 — ui/Notice primitive + inline-alert migration (P1)

## Problem
~20 inline status/alert bands across web/ are hand-rolled with ≥4 divergent grammars: `rounded-lg border-*-border bg-*-subtle`, `rounded-md bg-*-subtle` borderless, `border-y` bands, and `/20`-`/30`-opacity hacks (`WalletBalanceHero.tsx:108`). No shared primitive — classic assembled-not-authored tell.

## Required changes
1. Create `web/src/components/ui/Notice.tsx` — study `ui/Badge.tsx`, `ui/Button.tsx`, `globals.css` tone tokens (`*-subtle`, `*-border` namespaces e.g. `bg-danger-subtle`/`border-danger-border`, `text-danger`) for exact token names before writing classes. Contract:
   - `tone: 'info' | 'success' | 'warning' | 'danger' | 'neutral'` (default neutral)
   - `edge?: 'card' | 'band'` — card = rounded-md + 1px tone border + subtle bg; band = `border-y` hairline + subtle bg, edge-to-edge
   - `icon?: AppIconName` (ui/Icon, 16-18px meta glyph)
   - children body text (`text-sm`/meta grammar), optional `action` slot (ReactNode — render a text-weight action, not a filled button)
   - compact, single responsibility, `'use client'` not needed if purely presentational — match sibling primitive conventions (read 2-3 ui/ files first)
2. Migrate these alert sites (verify each is a real status/notice before converting — informational banners, warnings, errors, disclosures):
   - `components/visualsearch/VisualSearchDropzone.tsx:180`
   - `components/wallet/send/SendComposer.tsx:283`
   - `components/wallet/send/BeneficiaryForm.tsx:264`
   - `components/wallet/exchange/ExchangeFormSection.tsx:285`
   - `components/wallet/WalletBalanceHero.tsx:108` — kill the `/30`+`/20` off-token opacity hack
   - `components/coown/asset/AssetDetailView.tsx:150,159,168`
   - `components/orders/OrderTimeline.tsx:51,64`
   - `components/checkout/CheckoutAside.tsx:176`
   - `components/checkout/PartialDataBanner.tsx:26`
   - `components/verification/response/DemandEvidenceForm.tsx:114`
   - `components/bag/BagPromoCodeInput.tsx:47`
   - Sweep for more of the same shape: `grep -rn "bg-danger-subtle\|bg-warning-subtle\|bg-success-subtle\|bg-info-subtle" web/src/components web/src/app` — convert genuine notices; skip components that are structurally different (sheet headers, badges, chips).
3. In `ExchangeFormSection.tsx` (~:193) there is also a hand-rolled circular icon button (`pressable h-11 w-11 rounded-full`) — migrate it to the existing `ui/IconButton` (you own this file this wave; do NOT add href/onMedia props to IconButton — another track extends it; use current API).
4. Do NOT invent a Notice if an existing primitive (Badge, banner patterns in flagship/) already covers the role — check first; if something fits, document why you didn't create a new primitive.

## Ownership
`ui/Notice.tsx` (new) + the listed files only. Not IconButton.tsx beyond usage; not globals.css.

## Verify
`cd web && npx tsc --noEmit` clean; `npx eslint` touched files clean; `node scripts/anti-patterns.mjs` 0 violations (raw-hex / token detectors will catch off-token colors — use tone tokens).

## Report
Write `.flagship/wave29/T3-report.md` via heredoc. Return ≤10 lines.
