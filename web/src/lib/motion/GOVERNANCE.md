# Motion governance (web)

Port of the mobile motion contract (`frontend/src/theme/MOTION_GRAMMAR.md`,
`motionTokens.ts`, `motionPresets.ts`) for the web app. `MOTION` in
`tokens.ts` is the single source of truth for durations and easings.

## The rules

1. **Three tiers only.** `instant` (0), `micro` (~120ms), `deliberate`
   (~200–280ms). Nothing above 400ms except rare hero/page transitions.
2. **Motion as feedback, not decoration.** Only interactive state changes
   animate — press, toggle, sheet, tab, list reveal, media load. Static
   content never animates; mount animations are capped to one viewport
   (`MOTION.stagger.maxItems = 8`).
3. **Easing direction.** Entries ease out, exits ease in, state changes
   are symmetric. Never the reverse.
4. **Reduced motion collapses everything to instant.** The global
   `prefers-reduced-motion` block in `globals.css` owns this for CSS;
   `useReducedMotion()`/`prefersReducedMotion()` cover JS-driven motion.
   Do not add a second reduced-motion implementation.
5. **Use tokens, not magic numbers.** A new raw duration or bezier in a
   component is a bug unless the comment justifies the physics.

## What does NOT exist here (by explicit product decision)

- No confetti, lottie, particles, or celebration primitives.
- No CSS spring physics on web — timing functions only. The mobile spring
  table stays in `frontend/` for parity audits.
- No `InteractionIntensity.S4` primitive — the level exists for parity but
  there is no celebratory animation to back it; surfaces should treat S4
  as S3 until a designed moment exists.

## Existing utilities already in globals.css

`pressable` (short-2 rung), `fade-in` (short-3), `sheet-enter` (medium-1),
`toast-enter`/`toast-exit` (short-3), `hint-in`/`hint-out` (medium-1/short-3),
`poster-heart`, `media-zoom` (medium-2), `skeleton` shimmer. These are
the sanctioned vocabulary — reach for them before adding new keyframes.
Every duration in them resolves to a `--motion-duration-*` rung, never a
bare millisecond literal.

## The one vocabulary (2026-11 consolidation)

Three duration vocabularies used to coexist: `MOTION.duration` (JS semantic
tiers), `--motion-duration-*` (CSS frame-locked rungs), and ungoverned
literals (Tailwind `duration-150/200/300/500` classes, inline `ms` styles,
Tailwind's own 150ms/cubic-bezier(0.4,0,0.2,1) transition defaults). The
third is gone:

- **CSS** consumes `var(--motion-duration-<rung>)` or the `duration-<rung>`
  utilities (`duration-short-3`, `duration-medium-2`, …) generated from the
  `--transition-duration-*` theme aliases in globals.css.
- **`--default-transition-duration`/`--default-transition-timing-function`**
  are repointed at `short-3`/`--ease-standard`, so a bare `transition-*`
  class can no longer fall back to Tailwind's defaults.
- **JS** consumes `MOTION.duration.*` / `MOTION.transitions.*` (the
  drift-checked mirror of `packages/tokens/tokens.json`); the CSS comment
  in globals.css documents the semantic→rung map.
- Typing-dot phase offsets use `TYPING_DOT_STAGGER_MS` (= `crawl / 3`,
  the mobile TypingIndicator rhythm).

Values with no canonical rung — choreographed keyframe timings
(`check-*`, `poster-heart`), loopers (`shimmer`, `animate-spin`,
indeterminate progress), JS watchdog/dwell timers, vendored react-bits
props, and content data (video-clip `transitionDurationMs`, creator text
effect presets) — are documented exceptions, not a fourth vocabulary.
