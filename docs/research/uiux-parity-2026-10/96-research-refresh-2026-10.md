# Research refresh — 2026-10-05 (wave 28)

Purpose: re-open the three benchmarks this campaign scores itself against (accessibility tooling,
eBay's design system, Pinterest-style quality gates), record what moved on *their* side since the
snapshot in [95-parity-matrix.md](95-parity-matrix.md), and record what that changed in our build.
Everything below is either a fetched source or a measurement taken in this repository; nothing is
inferred from memory.

> **Read forward:** this is the 2026-10-05 snapshot and it is now seven days behind the working
> tree. For the current measured position of this product against the same three benchmarks —
> including layout stability, grid alignment, hierarchy and interaction depth, measured in a browser
> on our surfaces and theirs with one instrument — see
> [97-root-cause-diagnosis-2026-10-12.md](97-root-cause-diagnosis-2026-10-12.md). Scores quoted
> here are not re-measured values.

---

## 1. Benchmarks moved — verified today

### 1.1 axe-core 4.14.0 shipped the same day as this research date

`axe-core` 4.14.0 was published **2026-10-05T17:40:39Z** ([npm](https://www.npmjs.com/package/axe-core),
[repo](https://github.com/dequelabs/axe-core)). Our gate resolves the package from `node_modules`, so
the audit ran on 4.14.0 in the same 24 hours the rules changed. That is the practical meaning of
"keeping up with the benchmark": the checker a competitor runs tomorrow is the checker we ran today.

Four changes in that release touch us directly, and each one is confirmed below by a rule firing (or
deliberately not firing) on our own surfaces:

| Change in 4.14.0 | What it means for us | How we confirmed it here |
|---|---|---|
| `label-content-name-mismatch` is on by default under the WCAG 2.x tags | A control whose visible words are not inside its accessible name is now a *serious* finding, not a best-practice hint. This is SC 2.5.6 (Label in Name) territory. | It fired 8 nodes on `/u/mariefullery` and 1 node on `/inbox` in the fresh run (§3). |
| `target-size` gained EN 301 549 v4 tags | The 24×24 CSS px floor (SC 2.5.8) is now reported under the procurement standard tags our gate runs, not only under WCAG-only tags. | It fired 2 nodes at 96.5×21 px on the profile followers/following links. |
| `aria-allowed-attr` flags non-lowercase ARIA values | `aria-Busy`-style casing or a bad token in an ARIA value is a hard finding. | Zero nodes across 16 surfaces — our ARIA values are lowercase and legal. |
| `aria-hidden-focus` now suggests removing `aria-hidden` | The fix hint changed from "make it focusable" to "don't hide a focusable thing at all". | Zero nodes; the pattern is already avoided. |

### 1.2 eBay's live design system is the npm package, not the GitHub repo

`@ebay/skin@19.37.0` is npm `latest`, published from the monorepo `eBay/evo-web`, with SLSA build
provenance and package keywords that include **"eBay MIND Patterns"**
([npm](https://www.npmjs.com/package/@ebay/skin)). The GitHub repo `eBay/skin`'s newest tag is
**v19.2.0 (2025-03-28)** and is archived — so a benchmark that watches the repo is one release-train
behind ([GitHub](https://github.com/eBay/skin)).

The part that matters for our axis O (quality gates) is inside the package's own scripts:
`stylelint src/sass`, a separate `lint:css`, and **`percy storybook:start`** — visual snapshots run
*from the design-system package itself*, so a consumer of the design system gets the regression harness
as part of the design system, not as a CI recipe each team re-invents.

That is the standard our new `web-visual-regression` job is measured against. We are not at parity
with it yet: our baseline is screenshot files we own, not per-component snapshots published with the
system. Recorded as the remaining gap in §4 axis O.

### 1.3 W3C's accessibility-statement guidance (for our public statement page)

[https://www.w3.org/WAI/planning/statements/](https://www.w3.org/WAI/planning/statements/) (HTTP 200)
gives the structure we followed for `/accessibility`:

- **Minimum content**: a statement of commitment, the standard applied (WCAG 2.2), and a contact route.
- **Advisable**: known limitations, the measures taken, technical prerequisites and test environments,
  and — where relevant — references to national law.
- Write in the **user's language**: "item photos are not described", not "SC 1.1.1 Level A not met".
- A statement is **not a declaration of conformity**; it must not imply a conformity level we have not
  established.
- Link to it **consistently from the footer, help and about pages**, on web *and* mobile.

`https://www.w3.org/TR/WCAG-EM-10/` returned **404** on 2026-10-05 — the evaluation-methodology
citation in our older notes points at a page that no longer exists and must not be cited forward.

Consequence for us: `/accessibility` is now a real route in the build, linked from the footer.
**Open gap:** the same linkage does not yet exist in the mobile app (footer/settings). That is a
W3C-listed expectation, not a nice-to-have, and it is the top item in §5.

---

## 2. New finding: our CSS build had no source boundary

Evidence, from this build:

- `next build` printed `Found 1 warning while optimizing generated CSS:` with
  `border-radius: var(--radius*);` — `Unexpected token Delim('*')` — on every build (see
  `research/audit-views/gate/build-wave28-fix.txt`).
- The only occurrence of that string anywhere in the repository is a **documentation string inside
  our own gate script** (`web/scripts/anti-patterns.mjs`, the `radius-off-vocabulary` explanation).
  A repo-wide content search returned exactly one code-documentation hit and no component using it.

So Tailwind v4's automatic content detection compiled a class name out of the prose that describes
our radius vocabulary, emitted an invalid declaration, and Lightning CSS dropped it — a permanent
warning caused by the design system reading its own documentation as source.

Why this is an architectural item and not a lint nit: a token-governed system's utility vocabulary is
defined by its components. If any prose anywhere in the project can create CSS, then (a) a future
document can silently add a rule — including one with a raw hex value, which our own
`raw-hex-in-component` detector would never see because it scans components, and (b) "which classes
exist" stops being answerable from the component tree.

Fix applied in `web/src/app/globals.css`:

```css
@import "tailwindcss" source(none);
@source "../";
```

Detection is off; the scanned roots are stated. The effect is measured in §4: the emitted stylesheet
dropped 8 843 B (137 533 B → 128 690 B) and the warning disappeared. That removed CSS was generated
from prose, not from components — no component source lives outside `web/src` (whole-tree file search),
and the visual gate over the captured surfaces is the check that nothing a component renders was lost.

---

## 3. Rule semantics we proved by running them (house fix grammar)

These are the sentences that now govern how the fix is written, each backed by a node in a gate report
or by a probe in `web/scripts/_a11y-grammar-probe.mjs`:

1. **Name from content.** `label-content-name-mismatch` requires *all* rendered visible text to be
   contained in the accessible name. A "summarising" `aria-label` on a text-bearing control is a
   defect, not a shortcut. The correct shape is to leave the visible text as the name and append
   context **after** it: `<span className="sr-only"> — open the reviews section</span>`.
   Six earlier fixes in this repo already follow it (`wallet/LedgerList.tsx`,
   `collections/UserCollectionCard.tsx`, `auctions/AuctionAttentionStrip.tsx`,
   `layout/MobileTabBar.tsx`, `home/modules/EntryBand.tsx`, `search/RefinedResults.tsx`); three more
   landed in wave 28 (profile stats strip, shop rail card, chat header).
2. **A target ≥24×24 px passes outright.** `target-size` is satisfied by the target itself being large
   enough; relying on axe's neighbour-spacing exemption is fragile. Inline links *inside a sentence*
   are exempt by SC 2.5.8's inline exception — a row of adjacent controls is not.
3. **`aria-busy` belongs on controls, not on the node that carries announcement text** inside a live
   region (it suppresses the announcement). 24 sites in the codebase carry `aria-busy` on buttons and
   pass; the announcement paragraph is `role="status"` without `aria-busy`. Detector 13
   (`busy-without-live-region`) is what keeps this from drifting.
4. **A scrollable region only needs its own tab stop when its content is not otherwise
   keyboard-reachable.** `scrollable-region-focusable` produced zero nodes across 15 surfaces: axe
   flags image strips and table wrappers, not content-owning panels. Hand-rolled `tabIndex={0}` on
   every rail was therefore rejected as a fix.
5. **`aria-prohibited-attr` is narrower than "aria-label on a div"**: it fires for a role-less element
   whose subtree yields no accessible content. `role="status" | "region" | "group"` with a label passes.
6. **A hand-rolled `role="tablist"` must contain real tabs.** `aria-required-children` fired where a
   tablist held `<Chip>` buttons; chips belong in a `role="group"` with `aria-pressed`.

---

## 4. What this changes in our scores

Re-scores against [95-parity-matrix.md](95-parity-matrix.md) (the matrix table itself stays as the
snapshot; the deltas belong here and in that file's delta section).

| Axis | Before | Now | Evidence | Still missing for a 4 |
|---|---|---|---|---|
| **B — Visual craft** | 3 | 3 | 13 detectors (12 enforced + 1 advisory); visual capture+gate green 15/15 with byte-identical determinism proven across processes | Per-component snapshots shipped *with* the system, as `@ebay/skin` does |
| **L — Performance** | 2 | 3 | `web/scripts/perf-gate.mjs`: per-surface budget baseline + ">5% growth fails" + absolute lab thresholds (TTFB 800 / FCP 1800 / LCP 2500 / CLS 0.1); CI job wired (`continue-on-error` until a baseline is committed) | Field-data budgets. The lab gate is not the field claim; `lib/vitals.ts` remains the field source |
| **M — Accessibility** | 3 | 3 → 4 pending statement linkage on mobile | axe-core **4.14.0** blocking gate over 16 surfaces, dark and light; 16 blocking findings removed to 3 and those 3 fixed; public `/accessibility` statement built to the W3C structure; SC 2.5.8 measured at 24 px | AT manual pass (OATMEAL), and the footer link from **mobile** |
| **N — Design tokens** | 3 | 3 | Compiler `tokens/tokens.json` → generated CSS regions + mobile constants, drift-gated; source boundary now declared so the vocabulary can only come from components | A published 3-tier package |
| **O — Quality gates** | 3 | 4 (self-assessed) | Three new CI gates in `.github/workflows/ci-gates.yml`: `web-accessibility` (blocking, dark + light, artifacts), `web-visual-regression` (baseline-cached per runner OS, blocking after the first run), `web-runtime-performance`; declared CSS source roots; 21 jobs validated with `yaml.safe_load` | Component-level VRT rather than page-level screenshots |

Judgement recorded, not deferred: the 15 `<Button aria-busy={pending}>` sites **stay**. The alternative
— a `ui/LoadingRegion` abstraction invented to satisfy a rule — was rejected after the probe showed
the pattern is legal where it is used. The guard is the detector plus the probe, not a new component.

Measured effect of the source boundary (same day, same build inputs otherwise):

| | Before (`@import "tailwindcss"`) | After (`source(none)` + `@source "../"`) |
|---|---|---|
| Main stylesheet | 137 533 B | 128 690 B (**−8 843 B, −6.4 %**) |
| Build warning | `Unexpected token Delim('*')` on every build | none |
| CSS generated from documentation prose | yes (any `.md` or script under the scanned root) | no |

The 8.8 KB that disappeared was utility CSS generated from prose — class names quoted inside our own
research notes and gate scripts — not from components: the repository contains no component source
outside `web/src` (verified by a whole-tree file search), and the visual gate over the 15 captured
surfaces is the check that no class a component actually renders was lost.

---

## 5. Next-wave candidates (ranked, carried from this refresh)

1. **Accessibility statement linkage on mobile.** W3C expects the statement to be reachable from the
   footer/help/about surfaces on web *and* mobile. Web is done (`Footer.tsx`, `app/sitemap.ts`,
   `route-smoke.mjs`, visual surface `statement-1440`); `frontend/` has no equivalent link. Until it
   does, axis M cannot be called a 4.
2. **Component-level visual regression.** Move from page screenshots to per-component snapshots, in the
   direction `@ebay/skin` takes with `percy storybook:start`: a component's appearance travels with the
   component. Our current gates (16 surfaces, cached baselines, drift 2 % / block 8-per-255) are the
   right substrate for that step.
3. **Field-performance budgets.** The perf gate is lab-only by design. The next step is to feed
   `lib/vitals.ts` output into per-surface budgets so the gate measures users, not a cold lab run.
4. **Search-eval expansion.** `npm run eval:search` judges 16 queries (wave 28 Track H). A
   benchmark-grade evaluation set needs query classes (typo, brand, attribute, price intent, negative
   intent) and a stability measure across runs, not just a count.
5. **Manual assistive-technology pass.** axe's coverage is not human coverage. The OATMEAL-style manual
   triage (`npm run a11y:triage`, 18 scans over 9 routes × 2 themes, all clean) is automated scan
   work, not NVDA/VoiceOver testing. A short scripted AT pass is the remaining evidence for axis M.
6. **A 14th detector for name-vs-content.** `label-content-name-mismatch` produced 9 findings across two
   surfaces in the pre-fix baseline and it is the same defect class in three different components. A
   static detector — a text-bearing control carrying an `aria-label` whose words are not a superset of
   its visible text — would catch it before a browser run. Advisory first, then enforced once it is
   quiet across the tree.
7. **Statement conformance check.** A gate that asserts `/accessibility` still names a standard, a
   contact route, and a review date, and that the footer link exists — so the statement cannot rot into
   a page that no longer meets the structure it was written to.

---

## 6. What this refresh did *not* change

- No claim of WCAG conformance or of "accessible". The statement page says what we tested, what we know
  is not yet met (live selling streams are not captioned), and where to report a problem. The
  `wcag22aa` tag on the page marks the *target*, not an achieved certification.
- No new abstraction. Two defects were fixed by removing an attribute (`aria-label` overriding visible
  text) and one by making a target 24 px tall. No component was introduced to satisfy a checker.
- No other agent's work stashed or reverted. All ~890 dirty entries in the tree, including waves 27–28
  Tracks A–H, remain in place; this wave only added its own files and edits.
- The visual/perf/anti-pattern baselines were not silently overwritten. The `creator-1440` baseline is
  re-recorded only with a stated reason (the followers/following link target grew 21 px → 24 px), and
  a new surface records its first baseline rather than comparing against an invented one.
