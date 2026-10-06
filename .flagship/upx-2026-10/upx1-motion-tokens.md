# UPX-1 — Motion + tracking + state-layer token system

**Owner file:** `web/src/app/globals.css` (only file touched)
**Branch:** `feat/product-detail-contract-media-device-closure` @ `05fddc78`
**Status:** complete — `npx tsc --noEmit` clean (exit 0), full Tailwind compile smoke-tested.

---

## 1. Tokens added (+23 design tokens, net +22 after the label migration)

### Frame-locked motion durations (8) — 60fps frame multiples, plain `:root` (lines ~417–424)

| Token | Value | Frames |
|---|---|---|
| `--motion-duration-instant` | 17ms | 1 |
| `--motion-duration-short-1` | 50ms | 3 |
| `--motion-duration-short-2` | 83ms | 5 |
| `--motion-duration-short-3` | 167ms | 10 — **default interaction transition** |
| `--motion-duration-medium-1` | 250ms | 15 — browse-surface ceiling rung |
| `--motion-duration-medium-2` | 333ms | 20 |
| `--motion-duration-medium-3` | 500ms | 30 |
| `--motion-duration-long-1` | 667ms | 40 |

Nothing on a browse surface exceeds 300ms; the scale is documented with the
JS-side tier map (`src/lib/motion/tokens.ts`: touch/fast → short-2, normal →
short-3, slow → medium-1).

### Named easings (6 new; 7 total, cap 8) — plain `:root` (lines ~429–434)

`--ease-quick-enter` `cubic-bezier(0,0,0,1)` · `--ease-quick-exit`
`cubic-bezier(1,0,1,1)` · `--ease-soft-enter` `cubic-bezier(0,0,.7,1)` ·
`--ease-soft-exit` `cubic-bezier(.3,0,1,1)` · `--ease-bounce`
`cubic-bezier(.3,0,0,1.25)` · `--ease-linear: linear`.
`--ease-standard` kept where it was (`@theme inline`). The two ad-hoc
`cubic-bezier(0.4,0,1,1)` exit curves in the file were consolidated onto
`--ease-soft-exit`.

### State-layer opacities (4) — plain `:root` (lines ~441–444)

`--opacity-state-hover: 0.04` · `--opacity-state-focus: 0.04` ·
`--opacity-state-press: 0.08` · `--opacity-state-active: 0.12`.
Documented inside the existing interaction-state grammar comment block
(lines ~32–42) as the canonical wash strengths that `hover:bg-row` /
`hover:bg-surface-alt` / `hover:bg-surface-raised` / `hover:bg-brand-subtle` /
`active:bg-row-pressed` implement. **No component hover classes were
changed** — the tokens formalize the existing grammar's strengths.

### Unitless tracking ratios (4 new + 1 migrated) — plain `:root` (lines ~456–466)

| Token | Value |
|---|---|
| `--tracking-ratio-tight` | -0.02 |
| `--tracking-ratio-snug` | -0.01 |
| `--tracking-ratio-normal` | 0 |
| `--tracking-ratio-wide` | 0.01 |
| `--tracking-label` | **0.08** (migrated from `0.08em`) |

Consumption contract: `letter-spacing: calc(var(--tracking-ratio-*) * 1em)` —
one ratio tracks correctly at any font size (Etsy model, research doc §5.4).

**Naming deviation, deliberate and verified:** the bare rung names
`--tracking-tight/-normal/-wide` are Tailwind v4 **default namespace keys**.
The compiled output proves `.tracking-tight { letter-spacing: var(--tracking-tight) }`
reads the var raw — a unitless value there emits invalid CSS and silently
breaks 35 live call sites (22 tight / 9 wide / 4 normal). An empirical
scratch build also showed `@utility` overrides of default namespace
utilities get double-emitted with the generated declaration last (winning),
so they cannot be overridden either. The ratio ramp therefore ships as
`--tracking-ratio-*`; the em-based `tracking-tight/normal/wide` utilities
already scale with font size (the directive's stated goal) and are untouched.

**`--tracking-label` migration (86 call sites preserved):** the `0.08em`
entry was removed from `@theme inline` and replaced by the unitless ratio
`--tracking-label: 0.08` on `:root` plus a hand-written utility:

```css
@utility tracking-label {
  --tw-tracking: calc(var(--tracking-label) * 1em);
  letter-spacing: calc(var(--tracking-label) * 1em);
}
```

This mirrors Tailwind's generated utility shape exactly (`--tw-tracking` set
+ `letter-spacing`), preserving the `text-label` composition handoff
(`letter-spacing: var(--tw-tracking, <role value>)`). Verified in the
compiled output: `.tracking-label` emits the single calc rule; rendered
tracking is identical at every font size (0.08 × font-size ≡ 0.08em).

---

## 2. Duration conversions (old → new, with line refs in the edited file)

| Line (edited file) | Rule | Old | New |
|---|---|---|---|
| ~575–582 | `.pressable` transition ×6 properties | 120ms | `var(--motion-duration-short-2)` (83ms) |
| ~637 | `.skeleton` shimmer | 1.6s | **kept** — loop period, not a transition; token-comment added |
| ~661 | `.img-fade` | 300ms | `var(--motion-duration-medium-1)` (250ms) |
| ~684 | `.anim-check-circle` | 420ms | `var(--motion-duration-medium-2)` (333ms) |
| ~688 | `.anim-check-tick` | 260ms | `var(--motion-duration-medium-1)` (250ms) |
| ~695 | `.anim-check-ring` | 700ms | `var(--motion-duration-long-1)` (667ms) |
| ~814 | `fade-in` utility | 200ms | `var(--motion-duration-short-3)` (167ms) |
| ~830 | `sheet-enter` utility | 200ms | `var(--motion-duration-short-3)` (167ms) |
| ~853 | `toast-enter` utility | 200ms | `var(--motion-duration-short-3)` (167ms) |
| ~856 | `toast-exit` utility | 160ms | `var(--motion-duration-short-3)` (167ms) + `var(--ease-soft-exit)` |
| ~886 | `hint-in` utility | 280ms | `var(--motion-duration-medium-1)` (250ms) |
| ~889 | `hint-out` utility | 180ms | `var(--motion-duration-short-3)` (167ms) + `var(--ease-soft-exit)` |
| ~895 | `media-zoom` utility | 300ms | `var(--motion-duration-medium-1)` (250ms) |
| ~923 | `.tile-alt` transition | 200ms | `var(--motion-duration-short-3)` (167ms) |

Notes:
- **Animation delays kept raw** (60/380/340ms on the check choreography) —
  they are sequencing, not durations; a comment marks the distinction.
- Stale prose comments updated to the new values (motion-grammar header,
  toast, media-zoom, img-fade).
- Remaining literal durations in declarations: only the 1.6s shimmer loop
  (intentional) and the 0.01ms reduced-motion squash (intentional).
- Out of scope (component-owned, flagged for a later wave): `duration-200` /
  `duration-300` utilities used by .tsx files, and inline
  `transform 200ms var(--ease-standard)` strings in
  `CollapsibleChrome.tsx` / `PdpLightbox.tsx` / `Sheet.tsx` — the new tokens
  are their conversion targets.

---

## 3. Reduced motion — verified, already present

The global `prefers-reduced-motion: reduce` block exists (lines ~640–655)
and is **stricter** than the directive's floor: it squashes every
animation/transition to 0.01ms globally, disables the skeleton shimmer,
kills the `.pressable` scale, and the per-utility block (~935–950) zeroes
`fade-in`/`sheet-enter`/`toast-*`/`hint-*`/`media-zoom`/`tile-alt`
including transform movement. No changes needed.

---

## 4. Token count

| Measure | Count |
|---|---|
| Baseline (task-stated, verified pre-edit by the same grep) | 319 |
| Removed: em `--tracking-label` in `@theme inline` | −1 |
| Added: 8 durations + 6 easings + 4 opacities + 4 ratios + 1 label | +23 |
| Added: utility-internal `--tw-tracking` registration in `@utility tracking-label` | +1 |
| **New count (same line-start `--…:` convention, incl. 3 wildcard resets)** | **342** |
| **Design tokens (excluding the utility-internal registration)** | **341** |

---

## 5. Verification

- `cd web && npx tsc --noEmit` → **exit 0, no errors** (expected — CSS-only change).
- Full Tailwind/PostCSS compile of the real `globals.css`: all new tokens
  emitted on `:root`; `.tracking-label` emits the calc rule;
  `.tracking-tight/normal/wide/widest` unchanged; no raw ad-hoc durations
  in any emitted transition/animation from globals.css.
- No existing semantic token renamed or removed; no component files touched.
