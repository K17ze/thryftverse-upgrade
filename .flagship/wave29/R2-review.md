# W29-R2 — Scoped review of T2 (IconButton) + T3 (Notice)

Reviewer: adversarial verification pass over implementer claims. Method: read
both primitives, diffed all 24 touched files vs HEAD, spot-checked 10 T2 + 9
T3 migration sites, ran `npx tsc --noEmit` (exit 0) and
`node scripts/anti-patterns.mjs` (12/12 enforced PASS, 0 violations;
sole WARN `aria-label-text-mismatch` is report-only and in a foreign file).

## T2 — IconButton: CONFIRMED-CORRECT

- `href` branch (`ui/IconButton.tsx:90-105`) renders a real `next/link`
  `<Link>`; `type`/`disabled` are destructured out so no `type` leaks onto
  the anchor; `aria-*`/`onClick` pass through `rest` (line 100). Focusable /
  Enter-activatable identically to the Links replaced.
- Mutual exclusivity is a real discriminated union
  (`IconButtonChromeProps`, lines 29-47) — `onMedia + onMediaFilled +
  contained` in combination is a compile error, not stackable booleans.
- forwardRef widened to `HTMLButtonElement | HTMLAnchorElement` (line 56)
  with per-branch ref casts — correct for both element kinds.
- `onMediaFilled` = `bg-overlay text-scrim-text-primary hover:opacity-80`
  (line 77) — the media-contrast grammar per DESIGN-SYSTEM.md:314.
- Spot-checked 10/13 migration sites — all render IconButton, zero leftover
  hand-rolled `h-11 w-11 rounded-full` in touched files (grep clean):
  explore:211 (href), notifications:233 (href), PosterClient:62/72
  (onMediaFilled + correct `max-lg:hidden` rewrite of `hidden lg:flex`),
  highlight/[id]:205/215 (same), MediaField:210/218 (onMediaFilled on bare
  media preview), HostLiveRoom:93 / HostScheduledRoom:33 /
  HostBroadcastRoom:157 / HostBroadcastBackstage:34,81 (href / onMediaFilled),
  ProfileCoverBand:35,113 (onMedia over media, default on flat canvas —
  correct per-surface split), RequestRow:74, SearchHeaderBar:84,
  HeaderSearchForm:207 (`type="submit"` honoured on button branch).
- F3 convergence verified: PosterBottomScrim:73 send now `onMedia`
  transparent + drop-scrim inside the gradient scrim, matching
  LiveChatRail:112's transparent scrim-text target. `type="submit"`,
  disabled and aria-label all preserved.
- DESIGN-SYSTEM.md:79/314 contract respected: 44px hit, 20-24px glyph,
  containment only for media contrast/inputs.

### T2 minor observations (non-blocking)
- `web/DESIGN-SYSTEM.md:156` still documents the old prop list — stale
  contract doc (implementer flagged it; needs a doc-owner update).
- Anchor branch silently drops `disabled` if ever combined with `href`
  (anchors can't disable); no caller does this — latent only.
- SearchHeaderBar:84 now returns null when `isLanding` — dedup vs the
  labeled row at SearchLanding:218 (verified present), reasonable but a
  behaviour change the T2 report doesn't mention. Same for PosterBottomScrim
  input restyle (rounded-full→rounded-md, `ring-white/60`→scrim token) —
  beyond send-button scope but a token improvement.
- ~25 remaining icon-button clones documented as backlog in T2-report —
  consistent with the brief's ownership line ("listed clone files only").

## T3 — Notice: CONFIRMED-CORRECT

- `ui/Notice.tsx` uses only house tone tokens (`TONES` map lines 20-26):
  `*-subtle` / `*-border` / `*-text` namespaces; zero hex or arbitrary
  values. `info`→`commerce-trust` mapping is documented (no `info-*`
  tokens exist — verified in globals.css).
- `edge` contract matches brief: card = `rounded-md border` + tone border +
  subtle fill; band = `border-y` hairline + subtle fill (lines 41-44).
  icon 16px meta glyph; `action` is a ReactNode slot — both usages are
  text-weight/quiet (BagPromoCodeInput:52 text button; PartialDataBanner:30
  outline chip preserved verbatim from the original).
- Spot-checked 9/11 sites: VisualSearchDropzone:181 (danger, role=alert,
  title+body), SendComposer:282 (danger, role=alert, recovery Buttons
  preserved), BeneficiaryForm:263 (danger, role=alert, server-error list
  preserved), ExchangeFormSection:285 (danger, role=alert), WalletBalanceHero:109
  (`/30`+`/20` opacity hack verified gone), AssetDetailView:149/156/163
  (edge=band, warning×2+danger, role=status), OrderTimeline:52/66 (danger
  cards, role=status added), CheckoutAside:173 (danger, role=alert,
  ref+tabIndex forwarded — focus/scroll path intact), DemandEvidenceForm:115
  (warning, lock), BagPromoCodeInput:48 (success + dynamic aria-label).
- ExchangeFormSection:195 swap clone → `IconButton contained` using the
  pre-extension API only — no props added to IconButton (cross-track
  boundary respected).
- PartialDataBanner public props (`icon/message/actionLabel/onAction`)
  unchanged; internals re-authored on Notice. Correct skips: milestone
  dots (OrderTimeline:122), inline field errors (SendComposer:273).

### T3 minor observations (non-blocking)
- WalletBalanceHero privacy toggle lost its `title` attr (aria-label kept —
  duplicate-tooltip removal) and `focus:outline-none` (a11y improvement);
  incidental cleanup beyond the listed line, benign.
- Sweep backlog of ~18 genuine notices in foreign-owned files documented
  for a follow-up wave.

## Verdicts
- T2: CONFIRMED-CORRECT — API contract, union exclusivity, href Link
  branch, F3 scrim convergence and all listed migrations verified.
- T3: CONFIRMED-CORRECT — token purity, tone×edge contract, action-slot
  restraint and all listed migrations verified.
- Gates: tsc clean, anti-patterns 0 violations, eslint clean on touched
  files. No DEFECTs found; only doc-debt (DESIGN-SYSTEM.md:156 stale API
  table) and undocumented-but-benign incidental edits noted above.
