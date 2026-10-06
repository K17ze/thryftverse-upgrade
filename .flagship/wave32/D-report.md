# wave32 · Task D — dead code, design-doc debt, gate wiring audit

Scope: findings O23 (dead hooks), O28 + O19/O15 (DESIGN-SYSTEM.md factual
errors + thin primitive specs), O21 partial (continue-on-error wiring —
record only, no flips).

## Findings → actions → evidence

| Finding | Action | Evidence |
|---|---|---|
| **O23 — `useSearchSubmit.ts` dead code (0 importers)** | **No-op — file does not exist.** Verified absent on disk and in git history on every branch; nothing to delete. | `find . -iname "*SearchSubmit*"` (excluding node_modules) → 0 files. `git grep "useSearchSubmit" HEAD` → 0 hits in `web/`, `frontend/`, `backend/` (sole repo hit is the wave31 plan doc itself, `docs/superpowers/plans/2026-10-06-flagship-uiux-wave31-web.md:105`). `git log --all --raw` → no commit ever added/removed a matching path. The finding was written against a stale snapshot. |
| **O23 — `useStableFrameCallback.ts` stale comment naming deleted `TrendingTopics.tsx`** | **No-op — file does not exist.** Hook and consumer both absent; no comment to fix, nothing to inline. | Same sweep: `find . -iname "*StableFrame*"` → 0 files; `git grep "useStableFrameCallback" HEAD` → only the plan doc. `grep -rn "TrendingTopics" web/src frontend/src` → 0 hits, so no live comment references the deleted file either. |
| **O28 — ":102 says 'four aspect ratios' beside five rungs"** | **Fixed defensively.** The literal phrase was already absent (never committed — `git log -S "four aspect"` empty); the rung list already enumerates five. Made the count explicit so the section is self-evidently correct: `web/DESIGN-SYSTEM.md:109` now reads `Aspect rungs (five):` | `grep -n -iE "four" web/DESIGN-SYSTEM.md` → 0 hits before the edit. Rungs listed: `aspect-product`(4/5), `aspect-portrait`(3/4), `aspect-landscape`(4/3), `aspect-hero`(16/10), `aspect-story`(9/16) = 5 (`web/src/app/globals.css` `aspect-*` rungs). |
| **O19/O15 — thin primitive specs: IconButton, Chip, SegmentedControl one-liners; Notice, DataTable, RangeSlider, Section undocumented** | **Expanded in place, grounded in source.** All seven components exist in `web/src/components/ui/`; every claim in the new text is read from the implementation — no aspirational APIs documented. | `IconButton` (DESIGN-SYSTEM.md:162–173) — now documents `h-11 w-11` hit / `size` glyph px (default 22), the disjoint chrome union (`onMedia`/`onMediaFilled`/`contained`), disabled-link inert branch, `.pressable` (IconButton.tsx:29–47, 73–110). `Chip` (177–187) — h-9 pill + `::after` 44px hit pad, three modes (toggle/removable-token/link), `max-w-72` token cap, selected/disabled fills (Chip.tsx:24–28, 46–54, 79–111). `SegmentedControl` (188–196) — pill-group chrome, `aria-pressed` not tablist, selected-thumb grammar, count meta, `::after` ±6px pad (SegmentedControl.tsx:21–56). `Notice` (204–215) — tone→token triplet map, `card`/`band` edges, 16px icon, text-weight-only `action` slot, role guidance (Notice.tsx:20–54). `Section` (216–226) — landmark + `SectionHeader` h2, `See all`/`action` affordances, `bordered` hairline, zero-fill rule, ModuleSection/SettingsSection pointers (Section.tsx:32–69; both siblings exist: `components/home/modules/ModuleSection.tsx`, `components/settings/SettingsSection.tsx`). `DataTable` (227–243) — real `<table>` semantics, tri-state sort cycle, `hideBelow` fold rule, inert-on-loading, measured `role="group"` scroll tab stop (DataTable.tsx:4–28, 117–129, 153–162). `RangeSlider` (244–260) — overlaid native inputs, 44×44 hit over 18px disc + focus halo (globals.css:731–804), structural min≤max clamp, `onChange`/`onCommit` split, keyboard steps, aria-hidden `histogram` (RangeSlider.tsx:4–26, 91–141, 180–211). |
| **O21 (partial) — which gates are continue-on-error** | **Recorded only — nothing flipped.** All four are report-only today: | `.github/workflows/ci-gates.yml` — `css:coverage`: step-level `continue-on-error: true` (:129) inside the blocking `web` job (runs `npm run css:coverage -- --strict`); `perf:budget`: job-level `continue-on-error: true` on `web-perf-budget` (:142); `vitals:gate`: step-level `continue-on-error: true` (:168) in the same job — also fails open (exit 0) on an empty field window and needs `VITALS_API_BASE_URL`/`VITALS_ADMIN_TOKEN`; `perf:gate`: job-level `continue-on-error: true` on `web-runtime-performance` (:342), first run on an uncached image records a baseline rather than blocking. Blocking today: `web` job (tsc, eslint, anti-patterns, style-literals, chrome-budget, a11y:statement), `web-accessibility`, `web-a11y-triage` (harness-blocking, findings advisory), `web-visual-regression`, `token-drift`. Promotion of the four report-only gates is a policy decision — left for the orchestrator. |

## Verification

- `cd web && npx tsc --noEmit` → **clean, 0 errors** (the wave-31
  LeadSpotlight mid-refactor errors noted in `.flagship/wave31/F-report.md`
  are gone — that work landed).
- `npx eslint src/components/ui/{IconButton,Notice,DataTable,RangeSlider,Section,SectionHeader,SegmentedControl,Chip}.tsx`
  → **clean, 0 warnings/errors** (the files the new doc text describes).
- Only `web/DESIGN-SYSTEM.md` was edited (Markdown — no code path touched);
  `.github/workflows/ci-gates.yml` carries a pre-existing local modification
  from the wave-31 gate wiring, not from this task.
- Post-edit re-grep: `useSearchSubmit|useStableFrameCallback` → 0 hits
  outside `docs/superpowers/plans/`; `four` → 0 hits in DESIGN-SYSTEM.md.

## Deliverables

- `web/DESIGN-SYSTEM.md` — aspect-rung count made explicit (five);
  IconButton/Chip/SegmentedControl entries expanded; Notice, Section,
  DataTable, RangeSlider entries added with real state/motion/hit-area
  specs sourced from the components.
- `.flagship/wave32/D-report.md` — this report.

## Notes for the orchestrator

- **O23 is already resolved** — both hook files are absent from disk and
  git history; recommend closing the finding rather than re-dispatching.
- The O28 "four aspect ratios" line was likely written against a stale
  snapshot — no such text ever existed in committed history. The count is
  now explicit, which also satisfies the wave-29 T1 brief's doc line.
- Gate promotion candidates (all currently `continue-on-error`):
  `css:coverage` (blocked on CLASS_VARIABLE over-match + bg-canvas /
  border-border-default), `perf:budget` (awaiting CI burn-in),
  `vitals:gate` (awaiting secrets + real field traffic), `perf:gate`
  (awaiting baseline stability). Inline comments mark each promotion path.
