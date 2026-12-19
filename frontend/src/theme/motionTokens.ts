/**
 * Motion tokens for Thryftverse — the single global motion contract.
 *
 * Inspired by Linear's 120-180ms spring-based precision, Instagram's
 * physics-based motion that mimics human movement, and the 2026 flagship
 * timing rules in AGENTS.md §27.2:
 *
 *   50–100ms  instant feedback (button press highlight)
 *   100–200ms simple state change (toggle, checkbox, icon swap)
 *   200–300ms standard transition (page slide, sheet appear, tab switch)
 *   300–500ms complex transition (layout rearrangement, shared element)
 *   500ms+    elaborate animation (onboarding, celebratory moments)
 *
 * ── Three motion tiers (2026 Apple HIG + AGENTS.md §27.2) ──────────────
 *
 *   instant   (0ms)     — no visible motion; reduced-motion fallback.
 *   micro     (100–200) — interactive state feedback: button presses,
 *                         toggles, icon swaps, list item reveals.
 *   deliberate(250–400) — structural transitions: sheet presentations,
 *                         tab switches, screen pushes, modal entrances.
 *
 * Nothing above 400ms except rare celebratory/onboarding moments (crawl).
 *
 * `tier` is not a second scale. It is a semantic alias of three `duration`
 * entries — `instant`→`duration.instant`, `micro`→`duration.fast`,
 * `deliberate`→`duration.slow` — derived from them below, so a tier can never
 * drift from the duration it names.
 *
 * ── Two entry curves, not one shared curve ─────────────────────────────
 *
 * Entries and state changes are different jobs and no longer share a shape:
 *
 *   easing.entrance = cubic-bezier(0.17, 0.17, 0, 1)   — elements arriving.
 *     Instagram's house curve at four independent sites (`X/C0R3T.java:91`,
 *     `X/C0b8Q.java:27`, `X/C0T9x.java:20`, `X/C0C9D.java:452`); y(.25)=0.675
 *     against out(cubic)'s 0.578, so an entrance is 17% further along at a
 *     quarter of its duration — perceptibly snappier at the same ms.
 *   easing.standard = cubic-bezier(0.3, 0, 0.36, 1)    — state changes.
 *     M3 standard, three sites (`X/C0nCZ.java:15`, `X/C0X50.java:14`,
 *     `X/C0Ts3.java:14`); y(.25)=0.259. Deliberately slower off the mark than
 *     `entrance`, because a state change should be legible, not eager.
 *
 * `smooth` (inOut ease), `crisp` (inOut cubic), `exit` (in cubic) and `easeOut`
 * (out quad) remain exported for the call sites that already use them. New work
 * picks `entrance` for arrival, `standard` for a state change, `exit` for
 * departure.
 *
 * ── Spring metrics (the arithmetic contract) ───────────────────────────
 *
 * `springMetrics()` below turns "does this feel right" into three numbers, and
 * `SPRING_METRICS` publishes them for every exported spring. The budget:
 *
 *   overshoot ≤ 0.15 (15%) and settleMs ≤ 700, for every row.
 *
 * The 15% ceiling is a correction of our own stated intent, not a copy:
 * Instagram's most aggressive delivered tension overshoots 13.17%
 * (`FlyingReactionView.java:31`, `OvershootInterpolator(2.0f)`). Before this
 * contract existed, `snapTo` measured 29.16% while its comment promised
 * "minimal overshoot", and `deleteDismiss` measured 35.58% while its comment
 * promised "fast, decisive".
 *
 * ── Reduced-motion contract ────────────────────────────────────────────
 *
 * This file publishes the *variants*; the runtime gate is `useMotionConfig()`
 * (`hooks/useMotionConfig.ts`), which reads `useReducedMotion()` and returns
 * `REDUCED_SPRING` / `REDUCED_TIMING` in place of full motion. There is no
 * second runtime check here, and this file must not grow one.
 *
 *   - Every spring token resolves to `REDUCED_SPRING` under reduced motion —
 *     `useMotionConfig()` collapses by key set (`Object.keys(Motion.spring)`),
 *     so a spring added here is covered on arrival, `sheetFlagship` included.
 *   - Every duration token collapses to 0 — `useMotionConfig()` collapses by
 *     key set (`Object.keys(Motion.duration)`), so every rung added here,
 *     the `anim*` set included, is covered on arrival. `duration.instant`
 *     is already 0.
 *   - `tier.*` and `stagger.*` collapse (all tiers to 0, all stagger delays to
 *     0). `transitions.listItem/sheet/tabSwitch/crossfade/mediaLoad` collapse
 *     to duration 0 with travel zeroed. `transitions.shimmer` has **no**
 *     published reduced variant — every consumer must guard it (all 21
 *     `withRepeat` sites in the app do; audit §5.6).
 *   - `mapping` and `gestures` are not motion — they are a routing table and
 *     threshold gates, and pass through unchanged. `Gesture` below is physics,
 *     not animation; it is likewise unaffected by the preference.
 *   - Easing curves are not collapsed. At duration 0 a curve is unobservable.
 *
 * A spring or duration added here without a line in this section is a defect:
 * the token is unreachable from the reduced-motion policy.
 *
 * ── Motion discipline (AGENTS.md §17) ──────────────────────────────────
 *
 *   - Motion as feedback, not decoration.
 *   - No motion on static content — only on interactive state changes.
 *   - Spring-based for interactive feedback; timing for entrances/exits.
 *   - 120-180ms for state changes (fast enough to feel responsive, slow
 *     enough to perceive).
 *   - Nothing snaps, everything settles.
 *   - Reduced motion collapses to instant / simple fade (see useMotionConfig
 *     and useReducedMotion). Every animated surface must branch on
 *     useReducedMotion() or consume useMotionConfig().
 *
 * No local "magic" values unless interaction physics require them and are
 * documented. Standardized transitions (audit §Motion architecture):
 *   - FadeInDown for list items
 *   - slide for sheets
 *   - spring for interactive feedback
 */
import {
  Easing,
  type EasingFunction,
  type EasingFunctionFactory,
} from 'react-native-reanimated';

/**
 * The identity curve — total, callable, never `undefined`.
 *
 * Last-resort value for an environment that ships neither `bezierFn` nor
 * `bezier` nor the built-in curves this file falls back to. A design token that
 * is not a function is a crash waiting for the first call site, so the
 * guarantee is "always a usable easing function", not "usually the right one".
 */
const IDENTITY_EASING: EasingFunction = (t: number) => t;

/**
 * Capability probes, evaluated once at module load.
 *
 * `Easing.bezier` and `Easing.bezierFn` are optional in practice: Reanimated's
 * own build has both, but several of this repo's test doubles for
 * `react-native-reanimated` model only the curves their subject happens to use
 * (`src/__tests__/setup.ts` used to be one of them; the doubles inside
 * `messageBubbleA11y`, `TextLayerContent` and `InlineTextEditor` still are).
 *
 * A design token must never be able to throw during import because an optional
 * platform helper is missing — the failure mode is a white screen for every
 * screen in the module graph, not a missing animation. Probing the two builders
 * once, here, is what keeps `Motion` total.
 */
const HAS_BEZIER_FN = typeof Easing.bezierFn === 'function';
const HAS_BEZIER = typeof Easing.bezier === 'function';

/**
 * The closest shipped curve to each house curve, used only when this
 * environment has no bezier builder at all. Documented degradation: the curve
 * shape changes (entry decelerates on the built-in quad-out, the state change
 * runs symmetric cubic in-out), the token stays a function, and nothing is
 * `undefined`.
 */
function fallbackCurve(kind: 'entrance' | 'standard'): EasingFunction {
  const builtIn: EasingFunction | undefined =
    kind === 'entrance'
      // Decelerate into rest — closest built-in to cubic-bezier(.17,.17,0,1).
      ? typeof Easing.out === 'function'
        ? Easing.out(Easing.quad)
        : undefined
      // Symmetric state change — closest built-in to cubic-bezier(.3,0,.36,1).
      : typeof Easing.inOut === 'function'
        ? Easing.inOut(Easing.cubic)
        : undefined;
  return typeof builtIn === 'function' ? builtIn : IDENTITY_EASING;
}

/**
 * Builds a cubic-bezier easing curve as a plain `EasingFunction`, from whichever
 * builder this environment actually shipped.
 *
 * Order — `bezierFn`, then `bezier`, then a built-in approximation:
 *
 *   - `bezierFn(x1,y1,x2,y2)` returns the callable curve directly (a worklet, in
 *     the shipped library).
 *   - `bezier(x1,y1,x2,y2)` returns an `EasingFunctionFactory` — `{ factory() }`
 *     — whose `factory` worklet turns the four control points into the same
 *     callable curve (`Bezier()`; also a worklet, so the result is safe to hand
 *     to `withTiming` on the UI runtime). Some harnesses model this call as a
 *     plain function instead, so both shapes are accepted.
 *   - with neither, `fallbackCurve(kind)`.
 *
 * The real curve values are unchanged in every branch that has a bezier
 * builder: entry `cubic-bezier(0.17, 0.17, 0, 1)`, state change
 * `cubic-bezier(0.3, 0, 0.36, 1)`.
 *
 * The exported curves are functions rather than factories because the easing
 * tables in this codebase are typed `EasingFunction`, and a factory silently
 * widens every caller.
 */
function cubicBezier(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  kind: 'entrance' | 'standard',
): EasingFunction {
  if (HAS_BEZIER_FN) {
    const direct: EasingFunction = Easing.bezierFn(x1, y1, x2, y2);
    if (typeof direct === 'function') {
      return direct;
    }
  }
  if (HAS_BEZIER) {
    const built = Easing.bezier(x1, y1, x2, y2) as
      | EasingFunctionFactory
      | EasingFunction;
    if (typeof built === 'function') {
      return built;
    }
    if (built && typeof built.factory === 'function') {
      const curve = built.factory();
      if (typeof curve === 'function') {
        return curve;
      }
    }
  }
  return fallbackCurve(kind);
}

// ============================================================================
// SPRING METRICS — closed forms, so overshoot stops being an opinion
// ============================================================================

/** The physical triple every spring in this file is. */
export interface SpringConfig {
  readonly damping: number;
  readonly stiffness: number;
  readonly mass: number;
}

/** What a spring config actually does, in three numbers. */
export interface SpringMetrics {
  /** Damping ratio ζ. < 1 underdamped (overshoots), 1 critical, > 1 overdamped. */
  readonly zeta: number;
  /** Peak overshoot as a fraction of travel (0.15 = 15% past the target). */
  readonly overshoot: number;
  /** Milliseconds for the decaying envelope to fall inside a 2% band. */
  readonly settleMs: number;
}

/** 2% settling band, the conventional engineering definition. */
const SETTLE_BAND = 0.02;

/**
 * Derives ζ, peak overshoot and 2%-band settle time from `{damping, stiffness,
 * mass}`. For a mass–spring–damper driven by a unit step — `m·x'' + c·x' + k·x
 * = k`, so x → 1 — the closed forms are:
 *
 *   ωn = √(k/m)                        natural frequency (rad/s)
 *   ζ  = c / (2·√(k·m))                damping ratio
 *   ωd = ωn·√(1 − ζ²)                  damped frequency (ζ < 1)
 *
 *   x(t) = 1 − e^(−ζωn·t)·[cos(ωd·t) + (ζ/√(1−ζ²))·sin(ωd·t)]
 *
 * The first extremum after the step is at t = π/ωd, which gives peak overshoot
 *
 *   Mp = exp(−π·ζ / √(1 − ζ²))         (fraction of travel)
 *
 * Overdamped and critically damped systems cannot overshoot, so Mp is 0 there.
 *
 * The decaying envelope of that response is A(t) = e^(−ζωn·t)/√(1−ζ²) — the
 * sinusoid's amplitude at t = 0 is 1/√(1−ζ²), not 1. Solving A(t) = 0.02:
 *
 *   t₂% = ln(1 / (0.02·√(1−ζ²))) / (ζ·ωn)
 *
 * That is a conservative upper bound on the true settle time, because the
 * response crosses 1 while the sinusoid is not at its envelope peak. Both forms
 * were checked against a numerically simulated step response (exact analytic
 * solution sampled at 50µs, last exit from the band): the simulated peak
 * overshoot equals `overshoot` to better than 1e-6 absolute for every config in
 * `SPRING_METRICS`, and the simulated settle time is ≤ `settleMs` for every
 * config — e.g. `snapTo` 322ms envelope vs 322ms simulated, `success` 682ms
 * envelope vs 532ms simulated.
 *
 * Overdamped (ζ > 1): the slow real root and its envelope are
 *
 *   s = ωn·(ζ − √(ζ² − 1)),  A(t) = ½·(1 + ζ/√(ζ²−1))·e^(−s·t)
 *   t₂% = ln(A(0)/0.02) / s
 *
 * Critically damped (ζ = 1): A(t) = (1 + ωn·t)·e^(−ωn·t), solved by bisection.
 *
 * Domain: a physical spring — `mass > 0`, `stiffness > 0`, `damping ≥ 0`.
 */
export function springMetrics(config: SpringConfig): SpringMetrics {
  const { damping, stiffness, mass } = config;
  const omegaN = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));

  let overshoot: number;
  let settleMs: number;

  if (zeta < 1) {
    const root = Math.sqrt(1 - zeta * zeta);
    overshoot = Math.exp((-Math.PI * zeta) / root);
    settleMs = (1000 * Math.log(1 / (SETTLE_BAND * root))) / (zeta * omegaN);
  } else if (zeta === 1) {
    overshoot = 0;
    // Envelope (1 + ωn·t)·e^(−ωn·t) is monotone decreasing after its peak at
    // t = 0, so a bisection on [0, 20/ωn] converges on the single crossing.
    let below = 0;
    let above = 20 / omegaN;
    for (let i = 0; i < 80; i += 1) {
      const mid = (below + above) / 2;
      const envelope = (1 + omegaN * mid) * Math.exp(-omegaN * mid);
      if (envelope > SETTLE_BAND) {
        below = mid;
      } else {
        above = mid;
      }
    }
    settleMs = 1000 * above;
  } else {
    overshoot = 0;
    const root = Math.sqrt(zeta * zeta - 1);
    const slowRoot = omegaN * (zeta - root);
    const envelopeAtZero = 0.5 * (1 + zeta / root);
    settleMs = (1000 * Math.log(envelopeAtZero / SETTLE_BAND)) / slowRoot;
  }

  return { zeta, overshoot, settleMs };
}

// ============================================================================
// DURATIONS — the one number ladder
// ============================================================================

const DURATION = {
  instant: 0,
  /** 80ms — instant feedback (button press highlight). AGENTS §27.2. */
  touch: 80,
  /** 160ms — press release (slower than press-down for asymmetric feel).
   *  2026 micro-interaction research: press-down fast (80ms), release
   *  slower (160ms) — separates "sluggish" from "twitchy". */
  pressRelease: 160,
  /** 120ms — Quick feedback (tap, press). Also `tier.micro`. */
  fast: 120,
  /** 180ms — Standard state change (sheet open, tab switch). */
  normal: 180,
  /** 280ms — Larger transitions (screen push, modal). Also `tier.deliberate`. */
  slow: 280,
  /** 400ms — Emphasis moments (success animation). */
  slower: 400,
  /** 600ms — Hero/page transitions, elaborate onboarding moments. */
  crawl: 600,
  // ── Pinterest `anim_speed_*` canonical speeds (sema-tokens.md §8) ─────────
  // The five speeds Pinterest ships — superfast 150 / fastest 200 / fast 300 /
  // base 500 / slow 800 (its `sema_motion_bezier_duration_*` ladder runs
  // 0–1000ms). Prefixed `anim` because `fast` and `slow` already name 120/280
  // in this ladder — the reference rungs keep their own names rather than
  // silently merging with two different answers. All five are compiled into
  // the token source (packages/tokens/tokens.json, `web:false`) as of
  // 2026-12-15: the mobile ladder and the generated core carry the same rungs,
  // so the "single source of truth" describes the whole ladder, not a subset.
  /** 150ms — Pinterest `anim_speed_superfast`: sheet slide, app-bar elevation
   *  anim, checkbox colour (`bottom_sheet_slide_duration`, `comp_checkbox_motion`). */
  animSuperfast: 150,
  /** 200ms — Pinterest `anim_speed_fastest`: control state collapse-in,
   *  password reveal (`comp_checkbox_motion_icon_collapse_in`). */
  animFastest: 200,
  /** 300ms — Pinterest `anim_speed_fast`: spinner enter, radio-group state
   *  (`comp_spinner_motion_enter`, `comp_radiogroupbutton_motion`). */
  animFast: 300,
  /** 500ms — Pinterest `anim_speed_base`: the default transition pace for a
   *  change that is not a micro-state. */
  animBase: 500,
  /** 800ms — Pinterest `anim_speed_slow`: the slow end of the shipped ladder. */
  animSlow: 800,
  /** 120ms — Editor: snap-to-guide settle. */
  snapToGuide: 120,
  /** 180ms — Editor: layer selection lift. */
  layerLift: 180,
  /** 200ms — Editor: bottom-surface rail swap. */
  railSwap: 200,
  /** 150ms — Editor: trash-zone removal. */
  deleteDismiss: 150,
} as const;

// ============================================================================
// SPRINGS — 15 distinct physical configs under 17 names
// ============================================================================
//
// Flagship band per AGENTS §27.3: damping 12–18, stiffness 120–280, mass 0.8–1.0.
// Five tokens intentionally sit outside it (over-damped settles and the editor
// pair); the band is a guide for new springs, and the binding rule is the
// `SPRING_METRICS` budget below.
//
// Two configs are published under more than one name. The name that is used
// most keeps the canonical slot; the other name is the *same object*, not a
// copy, so the two cannot drift and no duplicate triple exists:
//
//   entrance (60 refs / 21 files)  ≡ sheet      (6 refs / 2 files)
//   indicator (31 refs / 13 files) ≡ settle     (17 refs / 12 files)
//
// Both names stay exported — `useMotionConfig()` enumerates all of them.

/** Sheet/entrance physics. Canonical name: `entrance`. Alias: `sheet`. */
const ENTRANCE_SPRING = { damping: 22, stiffness: 180, mass: 1.0 } as const;

/** Indicator/settle physics. Canonical name: `indicator`. Alias: `settle`. */
const INDICATOR_SPRING = { damping: 24, stiffness: 240, mass: 0.9 } as const;

const SPRINGS = {
  // Quick tap feedback — snappy, settles fast. ζ 0.601, 9.40% overshoot.
  tap: { damping: 18, stiffness: 280, mass: 0.8 },
  // Gentle press — slightly softer. ζ 0.559, 12.03%.
  press: { damping: 15, stiffness: 200, mass: 0.9 },
  // Settle — layout settle after drag/reorder, controlled with minimal
  // overshoot. ζ 0.817, 1.18%. Same object as `indicator`.
  settle: INDICATOR_SPRING,
  // Sheet/modal entrance — smooth, confident. ζ 0.820, 1.11%.
  // Same object as `entrance`.
  sheet: ENTRANCE_SPRING,
  // Flagship sheet entrance — faster settle, zero float.
  // Calibrated to iOS 26 sheet physics (~damping ratio 0.9, ~400ms settle).
  // Use for editor sheets that must feel premium (SheetContainer, effects sheets).
  // ζ 0.750, 2.84%. Reduced-motion covered: `useMotionConfig()` collapses
  // springs by key set. 0 importers today.
  sheetFlagship: { damping: 30, stiffness: 400, mass: 1.0 },
  // Entrance — generic entrance, the canonical name for the 22/180/1.0 config.
  // ζ 0.820, 1.11% (was "alias for sheet"; the alias now runs the other way).
  entrance: ENTRANCE_SPRING,
  // Reorder — list reordering, controlled with slight liveliness.
  // ζ 0.711, 4.19%.
  reorder: { damping: 20, stiffness: 220, mass: 0.9 },
  // Card lift — playful but controlled. ζ 0.632, 7.69%.
  lift: { damping: 16, stiffness: 160, mass: 1.0 },
  // Success celebration — bouncy, rare and brief. ζ 0.548, 12.79%.
  success: { damping: 12, stiffness: 120, mass: 1.0 },
  // Shared element transition — smooth, no overshoot. ζ 0.919, 0.07%.
  sharedElement: { damping: 26, stiffness: 200, mass: 1.0 },
  // Urgent attention pulse — unread indicators, alerts (tight, lively).
  // Retuned 14→15 damping: 16.50% → 13.82% overshoot, still the liveliest
  // token under the ceiling, and still outside the "no bounce on state change"
  // rule — use it for attention, not for state.
  urgency: { damping: 15, stiffness: 220, mass: 0.9 },
  // Segment indicator slide — controlled, no overshoot (tab rail, segmented
  // controls). ζ 0.817, 1.18%. Canonical name for the config `settle` aliases.
  indicator: INDICATOR_SPRING,
  // Bounce-free content crossfade/slide — used for mode changes and directional
  // slides. ζ 0.868, 0.41%.
  glide: { damping: 28, stiffness: 260, mass: 1.0 },
  // Editor: snap-to-guide "safe-rack" settle — stiff, minimal overshoot.
  // Retuned 12→24 damping: 29.16% → 3.48% overshoot. The prose was already
  // right; the arithmetic now matches it.
  snapTo: { damping: 24, stiffness: 300, mass: 0.9 },
  // Editor: layer becomes selected — slight lift. ζ 0.569, 11.40%.
  layerLift: { damping: 16, stiffness: 220, mass: 0.9 },
  // Editor: bottom-surface rail swap — smooth, not bouncy. ζ 0.791, 1.73%.
  railSwap: { damping: 20, stiffness: 200, mass: 0.8 },
  // Editor: trash-zone removal — fast, decisive.
  // Retuned 10→22 damping: 35.58% → 5.11% overshoot, and the envelope settles
  // in 308ms instead of 634ms. "Decisive" was a 35% bounce before.
  deleteDismiss: { damping: 22, stiffness: 320, mass: 0.8 },
} as const;

export const Motion = {
  duration: DURATION,

  // ── Motion tiers (2026 Apple HIG) ─────────────────────────────────────
  // Semantic names for three entries of the duration ladder above. Each tier
  // resolves to a duration key — `instant`→`instant`, `micro`→`fast`,
  // `deliberate`→`slow` — so there is one set of numbers in this file, not two.
  // Reduced-motion collapses all three to 0.
  tier: {
    /** 0ms — no visible motion. Reduced-motion fallback for all tiers. */
    instant: DURATION.instant,
    /** 120ms — micro feedback: button presses, toggles, icon swaps.
     *  Alias of `duration.fast`. */
    micro: DURATION.fast,
    /** 280ms — deliberate transition: sheet, tab switch, screen push.
     *  Alias of `duration.slow`. */
    deliberate: DURATION.slow,
  } as const,

  // Spring configs (Reanimated 4 compatible). See the block above `SPRINGS`
  // for the two alias pairs and the `SPRING_METRICS` budget. Do not create a
  // bespoke spring per screen.
  spring: SPRINGS,

  // Easing curves (for non-spring animations). Reanimated Easing functions.
  // 2026 Apple HIG: ease-out for entries, ease-in for exits, ease-in-out
  // for state changes. Never apply motion to static content — only to
  // interactive state changes (AGENTS.md §17).
  easing: {
    // Standard ease — for opacity fades
    smooth: Easing.inOut(Easing.ease),
    // Entrance — elements arriving. Instagram's four-site house curve
    // cubic-bezier(0.17, 0.17, 0, 1); y(.25)=0.675 (was out(cubic), 0.578).
    // Falls back to out(quad) only where neither `bezierFn` nor `bezier` exists.
    entrance: cubicBezier(0.17, 0.17, 0, 1, 'entrance'),
    // Standard state change — toggles, morphs, crossfades, tab content.
    // M3 standard cubic-bezier(0.3, 0, 0.36, 1); y(.25)=0.259. Deliberately
    // distinct from `entrance` so an arrival and a state change cannot share a
    // curve again. Falls back to inOut(cubic) only where neither `bezierFn`
    // nor `bezier` exists.
    standard: cubicBezier(0.3, 0, 0.36, 1, 'standard'),
    // Exit — accelerate away (ease-in)
    exit: Easing.in(Easing.cubic),
    // Gentle ease-out for content reveals (slightly softer than entrance)
    easeOut: Easing.out(Easing.quad),
    // Sharp ease-in-out for icon swaps / state morphs (legacy of `standard`;
    // kept because existing call sites read it by name).
    crisp: Easing.inOut(Easing.cubic),
  },

  // ── Interaction → tier + easing mapping ─────────────────────────────────
  // The canonical assignment of motion tier and easing curve to each
  // interaction type. Callers should reference these instead of inventing
  // per-screen values. Every entry is an interactive state change —
  // static content never animates (AGENTS.md §17).
  //
  // Single consumer: `hooks/useMotionConfig.ts:75`, which forwards this table.
  // Entries point at `entrance` (arrival) or `standard` (state change); the
  // previous version pointed every state change at `crisp`, which is the
  // legacy in-out curve and is no longer the house state-change shape.
  mapping: {
    /** Button press — micro tier, spring (interactive feedback). */
    buttonPress: { tier: 'micro' as const, easing: 'spring' as const },
    /** Sheet presentation — deliberate tier, house entrance curve (arrival). */
    sheetPresentation: { tier: 'deliberate' as const, easing: 'entrance' as const },
    /** Sheet dismissal — deliberate tier, ease-in (exit). */
    sheetDismissal: { tier: 'deliberate' as const, easing: 'exit' as const },
    /** Tab switch — deliberate tier, standard state-change curve. */
    tabSwitch: { tier: 'deliberate' as const, easing: 'standard' as const },
    /** List item reveal — micro tier, house entrance curve (arrival). */
    listItemReveal: { tier: 'micro' as const, easing: 'entrance' as const },
    /** Toggle / icon swap — micro tier, standard state-change curve. */
    toggle: { tier: 'micro' as const, easing: 'standard' as const },
    /** Modal entrance — deliberate tier, house entrance curve (arrival). */
    modalEntrance: { tier: 'deliberate' as const, easing: 'entrance' as const },
    /** Screen push — deliberate tier, house entrance curve (arrival). */
    screenPush: { tier: 'deliberate' as const, easing: 'entrance' as const },
  } as const,

  // Stagger delays for list entrance (AGENTS §17: do not animate every
  // historical item on initial load — cap cascades to the first viewport).
  stagger: {
    fast: 40,     // 40ms between items — quick cascade
    normal: 60,   // 60ms — standard cascade
    slow: 100,    // 100ms — dramatic cascade
    // Maximum number of items to stagger on initial mount. Items beyond this
    // appear instantly so long lists do not animate their entire history
    // (AGENTS §16: "Do not animate every historical item on initial load").
    maxItems: 8,
  },

  // ── Standardized transition presets ──────────────────────────────────────
  // The audit (§Motion architecture) calls for one global motion contract with
  // standardized transitions: FadeInDown for list items, slide for sheets,
  // spring for interactive feedback. These presets give every surface a
  // consistent entrance language without per-screen "magic" values.
  //
  // The `easing` strings are keys of `Motion.easing` above and are pinned by
  // the compiled token source (`theme/coreTokens.generated.ts` →
  // `__tests__/tokenSourceParity.test.ts` + `npm run tokens:check`): change one
  // here and the matching line in `packages/tokens/tokens.json` must change in
  // the same edit, then `npm run tokens:compile`.
  //
  // 2026-12-15 closure: `tabSwitch` and `segmentSwitch` moved from the legacy
  // `crisp` in-out curve to `standard`, the house state-change curve. The
  // `mapping` table below already assigned both interactions to `standard` and
  // this comment used to record the drift ("tabSwitch still says crisp even
  // though its mapping entry now says standard") — two published answers for
  // one interaction is the defect, and the mapping table is the canonical
  // assignment. No consumer reads a transition preset's `easing` field today
  // (measured: surfaces read `.duration`/`.translateX` and write their own
  // curve), so the alignment changes no rendered output; it removes the second
  // answer. Reference: Pinterest ships its M3 easing control points as named
  // dimens (`m3_sys_motion_easing_*`, aapt2 dump of Pinterest 14.43.0).
  transitions: {
    /** List item entrance — FadeInDown. Used for feed/list rows. */
    listItem: {
      duration: 220,
      delay: 0,
      translateY: 8,
      easing: 'entrance' as const,
    },
    /** Sheet entrance — slide up + fade. Used for bottom sheets, modals. */
    sheet: {
      duration: 280,
      translateY: 24,
      easing: 'entrance' as const,
    },
    /** Tab content crossfade — directional slide + fade. */
    tabSwitch: {
      duration: 200,
      translateX: 12,
      easing: 'standard' as const,
    },
    /** Mode/content crossfade — pure opacity, no travel. */
    crossfade: {
      duration: 180,
      easing: 'smooth' as const,
    },
    /** Feed-segment content switch — directional, answers the person's tap
     *  (Instagram ships a dedicated family for this: `newsfeed_pills_switch_
     *  left_in` / `_right_in` + their own interpolator). The incoming
     *  segment slides in from the side of the switch; travel stays small so
     *  a feed reads as moving, not sliding pages. Reduced motion collapses
     *  travel to a fade. */
    segmentSwitch: {
      duration: 240,
      translateX: 16,
      easing: 'standard' as const,
    },
    /** Reveal-peek scale-in — a surface presenting itself over content
     *  (Instagram `emoji_peek_in/out`, `message_peek_scale_in`). Scale only,
     *  under 240ms, no travel: the peek arrives, it does not fly in. */
    peek: {
      duration: 200,
      scaleFrom: 0.96,
      easing: 'entrance' as const,
    },
    /** Media load crossfade — opacity only, never pop (Design.md §Component A). */
    mediaLoad: {
      duration: 250,
      easing: 'smooth' as const,
    },
    /** Shimmer sweep — continuous skeleton shimmer loop. ≤600ms per audit M6.
     *  Reduced-motion collapses this to a static placeholder (no animation):
     *  there is no published reduced variant, so every consumer must guard it. */
    shimmer: {
      duration: 600,
      easing: 'smooth' as const,
    },
  },

  // ── Gesture thresholds (audit §Gesture matrix) ───────────────────────────
  // Canonical thresholds so each media/editor screen does not invent its own.
  // Thresholds only — continuous gesture *physics* live in `Gesture` below.
  gestures: {
    /** Minimum horizontal pan distance before a swipe is recognised. */
    panThreshold: 8,
    /** Distance before a vertical dismiss drag is committed. */
    dismissThreshold: 100,
    /** Long-press time before a reveal/peek fires. */
    longPressMs: 350,
    /** Double-tap window for like / zoom. */
    doubleTapMs: 280,
    /** Pinch zoom below this factor snaps back to min. */
    pinchMinSnap: 1,
    /** Max zoom for standard media stages (detail surfaces may override). */
    pinchMaxDefault: 4,
  },
} as const;

// ============================================================================
// FILL MOMENT — the one authored scale grammar for the affirm/cancel moment
// ============================================================================
//
// Pinterest ships ONE authored grammar for the like/save affirmation (wave 91,
// Pinterest 14.43 cluster). This app had two competing code-driven signatures:
// the shared `useFillMomentSequence` hook (1.3 pop / 0.85 deflate) and the
// double-tap heart burst, which peaked at its own 1.2. The pair below is the
// single scale contract for the moment; the hook fires them on every like/save
// control and the double-tap burst peaks at the same affirm scale, so one
// moment reads as one signature on every surface.
//
// This is the SCALE contract only — durations and easing stay in the ladders
// above, and consumers keep their own envelopes (the burst's hold-and-fade is
// an overlay reveal, the hook's pop-and-settle is a button grammar). Scale
// targets are not springs or durations, so `useMotionConfig()`'s key-set
// collapse does not reach them: consumers gate on `useReducedMotion()`
// exactly as they already do for `transitions.peek.scaleFrom`.

export const FillMoment = {
  /** Affirm pop peak — the like/save fill, and the double-tap burst's peak.
   *  Pinned by feedEngagementControls.test.tsx (`[1.3, 1]`) and the
   *  double-tap-burst lock; do not re-tune per surface. */
  affirmScale: 1.3,
  /** Cancel deflate trough — the quiet reversal, no pop. Pinned as
   *  `[0.85, 1]` by the same contract. */
  cancelScale: 0.85,
} as const;

/**
 * Critically-damped spring — settles instantly with no visible travel.
 * Used for every spring config when reduced motion is enabled.
 * Exported so custom springs can opt into the same reduced-motion fallback.
 *
 * Metrics: ζ 1.581 (overdamped, so 0% overshoot), envelope settle 359ms.
 */
export const REDUCED_SPRING = { damping: 100, stiffness: 1000, mass: 1.0 } as const;

/**
 * Instant timing config for reduced-motion fallbacks of timing-based animations.
 */
export const REDUCED_TIMING = { duration: 0 } as const;

// ============================================================================
// GESTURE PHYSICS — the single source for continuous gesture behaviour
// ============================================================================
/**
 * Recovered from Snapchat's shipped gesture math (snapchat.md CO-1/CO-5/CO-6/
 * CO-7). These are *physics*, not animation: they describe how far a finger
 * pulls a surface and what the surface does on release. They are deliberately
 * NOT part of `Motion.gestures` (which is threshold gates) and are NOT
 * collapsed by reduced motion — a reduced-motion preference stops animation,
 * it does not make a drag unresponsive.
 *
 * Every value is referenced to the locus it came from. Nothing consumes these
 * yet: they land here so the next sheet/rail/canvas is tuned from one table
 * instead of re-inventing physics per surface (audit §1 Finding 1.1 — the two
 * most-used gesture surfaces, `BottomSheet` and `SwipeableRow`, each hard-code
 * their own thresholds today).
 */
export const Gesture = {
  /** Resistive denominator for accumulated overscroll. Snapchat applies
   *  `Δ/(1 + 0.002·accum) + accum`, floored at 0 — the first unit of drag
   *  moves 1:1, the hundredth does not.
   *  Locus: `OverScrollerSpringBehavior.java:34`, constant at `:88`. */
  rubberBandK: 0.002,
  /** Pull-to-refresh resistance is a power band, not linear: displacement =
   *  `pow(max(0, accum), 0.93)`.
   *  Locus: `PullToRefreshLayout.java:148`. */
  pullExponent: 0.93,
  /** Over-scroll budget past a rail's content edge, in dp. A fling clamps to
   *  `[0, contentWidth − railWidth]` and may exceed it by this much before
   *  snapping back.
   *  Locus: `ThumbnailContainerView.java:40,201,217` (16dp). */
  overfling: 16,
  /** A rail is "hidden" — and therefore recoverable by a tap — when less than
   *  this fraction of its width is visible.
   *  Locus: `ThumbnailContainerView.java:91,184-189` (< 0.8 visible). */
  railHiddenFraction: 0.8,
  /** Velocity a tap-to-reveal flings a hidden rail back at, in px/s (dp/s).
   *  Locus: `ThumbnailContainerView.java:164` (−4000 px/s). */
  railRevealVelocity: 4000,
  /** Sheet release band: below this fraction of travel the sheet collapses.
   *  Locus: `HalfSheetView.java:277,320-337` (release classifier); band edges
   *  adopted per snapchat.md CO-5 (0.25 / 0.75, not Snapchat's 0.99 detent). */
  sheetBandQuarter: 0.25,
  /** Sheet release band: above this fraction of travel the sheet expands.
   *  Locus: `HalfSheetView.java:277,320-337`; adapted per snapchat.md CO-5. */
  sheetBandThreeQuarter: 0.75,
  /** Colour-bar twist: each row deforms by `amplitude·(1 − u²)` where
   *  `amplitude = 0.5·(touchX − downX)`, `u = Δy/downY`.
   *  Locus: `TwistableColorBarView.java:98,113-115`. */
  twistAmplitude: 0.5,
  /** A tap on a hidden rail only counts as a reveal if it lands inside the
   *  system tap timeout.
   *  Locus: `ThumbnailContainerView.java:38,163` (`getTapTimeout()`, 100ms). */
  tapGateMs: 100,
} as const;

// ============================================================================
// SPRING_METRICS — the computed table
// ============================================================================

/** One row of `SPRING_METRICS`: the config, its arithmetic, and its other names. */
export interface SpringMetricRow extends SpringMetrics {
  readonly damping: number;
  readonly stiffness: number;
  readonly mass: number;
  /** Other exported names that resolve to this exact object. */
  readonly aliases: readonly string[];
}

function metricRow(
  config: SpringConfig,
  aliases: readonly string[] = [],
): SpringMetricRow {
  return { ...config, ...springMetrics(config), aliases };
}

/**
 * Computed metrics for every exported spring.
 *
 * One row per **distinct** physical config. A name that resolves to a config
 * already listed here is recorded in that row's `aliases` instead of getting a
 * second row — `spring.sheet` is the same object as `spring.entrance` and
 * `spring.settle` the same object as `spring.indicator` — so every one of the
 * 18 exported spring names is accounted for exactly once and no duplicate
 * `{damping, stiffness, mass}` triple exists in this file.
 *
 * Budget, checkable by anyone who imports this table:
 *   - `overshoot ≤ 0.15` for every row. Highest today: `urgency` 0.138.
 *     Instagram ships nothing above 13.17%, its most aggressive delivered
 *     tension (`FlyingReactionView.java:31` — `OvershootInterpolator(2.0f)`).
 *   - `settleMs ≤ 700` for every row. Slowest today: `success` 682ms.
 */
export const SPRING_METRICS = {
  tap: metricRow(SPRINGS.tap),
  press: metricRow(SPRINGS.press),
  indicator: metricRow(SPRINGS.indicator, ['settle']),
  entrance: metricRow(SPRINGS.entrance, ['sheet']),
  sheetFlagship: metricRow(SPRINGS.sheetFlagship),
  reorder: metricRow(SPRINGS.reorder),
  lift: metricRow(SPRINGS.lift),
  success: metricRow(SPRINGS.success),
  sharedElement: metricRow(SPRINGS.sharedElement),
  urgency: metricRow(SPRINGS.urgency),
  glide: metricRow(SPRINGS.glide),
  snapTo: metricRow(SPRINGS.snapTo),
  layerLift: metricRow(SPRINGS.layerLift),
  railSwap: metricRow(SPRINGS.railSwap),
  deleteDismiss: metricRow(SPRINGS.deleteDismiss),
  reducedSpring: metricRow(REDUCED_SPRING),
} as const;

/**
 * Interaction intensity hierarchy (S0–S4). Semantic layer tying motion + haptics
 * to interaction significance so the two are choreographed from one source.
 */
export const InteractionIntensity = {
  S0: 0, // invisible — filter chip toggle, sort — no haptic, silent state change
  S1: 1, // visual only — like/save/favorite — icon swap, no haptic
  S2: 2, // visual + subtle haptic — add-to-cart, send, confirm selection — light impact
  S3: 3, // dedicated success — publish listing, publish look — success surface + haptic
  S4: 4, // celebratory — rare, first-ever publish, milestone
} as const;

export type InteractionIntensityLevel =
  (typeof InteractionIntensity)[keyof typeof InteractionIntensity];

/**
 * Maps an interaction intensity level to its spring config.
 * S0 → no animation (instant). S4 reuses `success` but callers should extend
 * the duration for the celebratory register.
 */
export function intensityToSpring(
  level: InteractionIntensityLevel,
): Readonly<{ damping: number; stiffness: number; mass: number }> | null {
  switch (level) {
    case InteractionIntensity.S0:
      return null;
    case InteractionIntensity.S1:
      return Motion.spring.tap;
    case InteractionIntensity.S2:
      return Motion.spring.press;
    case InteractionIntensity.S3:
      return Motion.spring.success;
    case InteractionIntensity.S4:
      return Motion.spring.success;
    default:
      return null;
  }
}

/**
 * Editor interaction → intensity mapping. Ties editor gestures to the S0–S4
 * hierarchy so motion and haptics are selected from one contract.
 */
export const editorInteractionIntensity = {
  filterChipToggle: InteractionIntensity.S0,
  sortChange: InteractionIntensity.S0,
  likeSave: InteractionIntensity.S1,
  addToCollection: InteractionIntensity.S1,
  confirmSelection: InteractionIntensity.S2,
  send: InteractionIntensity.S2,
  layerAdd: InteractionIntensity.S2,
  layerSelect: InteractionIntensity.S2,
  snapToGuide: InteractionIntensity.S2,
  zOrderChange: InteractionIntensity.S2,
  deleteLayer: InteractionIntensity.S3,
  publishLook: InteractionIntensity.S3,
  publishPoster: InteractionIntensity.S3,
  firstPublish: InteractionIntensity.S4,
} as const;
