# W29-E — Report: small truth/accessibility residuals

## 1) 14th advisory detector — `aria-label-text-mismatch`

**File:** `web/scripts/anti-patterns.mjs` (lines ~364–492, plus a Refinement-notes bullet)

New report-only check `aria-label-text-mismatch` (`check(id, title, true)` — WARN, never
fails the gate). Structure follows detector 13's forward tag-scan with brace-aware tag-end
finding, extended into an open-element stack so inner text accumulates upward and a closing
tag pops/evaluates each entry.

Heuristic:
- Scope is **controls only** — native interactive tags (`a button input select textarea
  summary label option`), ARIA widget roles, de-facto controls (`onClick`/`tabIndex` on a
  generic), and components (aria-label passes through). Landmark/structure elements
  (`section`, `aside`, `nav`, `form`, `role="group|radiogroup|status|…"`) are out of scope:
  their `aria-label` is the region's *name*, which correctly differs from its content.
  Without this scoping the run produced 71 hits that were all legitimate landmark naming.
- Flags only when a static string-literal `aria-label` shares **no significant token**
  (real words ≥3 chars, minus a small stopword set; entities like `&times;` stripped as
  glyphs) with rendered inner text — raw JSX text + `{'literal'}` containers.
- Skipped: icon-only controls (no visible inner text), dynamic labels (`aria-label={expr}`),
  `aria-hidden` subtrees, and long inner text (>8 tokens / >100 chars = region content,
  not a control label).

**Detector output sample** (`node web/scripts/anti-patterns.mjs`, exit 0):

```
WARN aria-label-text-mismatch 1 (report-only)
12/12 enforced detectors clean — 0 violations
```

Single hit: `web/src/components/inbox/GroupInfoHero.tsx:117` —
`<button aria-label="Group description">` whose visible text is the dynamic description +
an "Edit" affordance; statically the only visible label text is "Edit". Legitimate advisory
catch (the name does not contain the visible "Edit" label). Report rows written to
`.flagship/upx-2026-10/upx2-anti-patterns.md` as usual.

## 2) Mobile accessibility statement link

**File:** `frontend/src/screens/HelpSupportScreen.tsx` — Help & Support → "Legal"
`SettingsSection` (~line 511).

Added a `SettingsRow` "Accessibility" (`icon="accessibility-outline"`) between "Privacy
Policy" and "Thryftverse Blog", wired through the screen's existing
`handleOpenExternal` → `Linking.openURL` pattern to `https://thryftverse.com/accessibility`
(literal absolute URL, matching the sibling Terms/Privacy/Blog rows — no WEB_BASE constant
exists in this surface; `PROFILE_WEB_BASE` is scoped to `hooks/userprofile`). Target page
verified: `web/src/app/accessibility/page.tsx` (W28-I4 statement). No in-app statement
exists, so the web URL is the link target.

## Verification

- `node web/scripts/anti-patterns.mjs` — runs clean, exit 0, new detector = 1 WARN hit.
- `npx tsc --noEmit` in `frontend/` — **1 error, pre-existing and unrelated**:
  `src/components/promotions/ShopBoostSection.tsx(187,1): error TS1005: '}' expected`.
  That file is untracked (`??`), truncated mid-write by a parallel wave-29 workstream
  (sibling: `web/src/components/seller/promotions/ShopBoostSection.tsx`); not owned by
  this brief and left untouched. `HelpSupportScreen.tsx` itself has zero errors
  (tsc reports no diagnostics for it; standalone transpile-module syntax check: 0 errors).

## Notes for parent

- `web/DESIGN-SYSTEM.md` §"Anti-pattern register" table does not yet list
  `aria-label-text-mismatch` — outside my owned surface; add a row if the register doc
  should track the 14th detector.
- Pre-existing latent bug in detector 13 (not touched): `stack.lastIndexOf(tag)` compares a
  string against `{tag, live}` objects → always -1, so its stack never pops and `live`
  sticks once set. Detector 14 uses a correct backward scan for matching tags.
