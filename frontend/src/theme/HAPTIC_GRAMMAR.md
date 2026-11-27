# Haptic Grammar

The product's haptic language, as implemented.

**One authority.** `src/platform/haptics/`:

| File | Owns |
|---|---|
| `hapticVocabulary.ts` | Every haptic the app can fire: the primitive levels, the compound product patterns, the textured engine patterns. Nothing else defines a haptic. |
| `hapticGate.ts` | Whether a named haptic may fire: Reduce Motion (OS **and** in-app) and the outcome / decorative classification. |
| `HapticsEngine.ts` | Native reach: Core Haptics on iOS, `VibrationEffect` on Android API 26+, the global enable switch, silent degradation where haptics do not exist. |

`hooks/useHaptic.ts` and `utils/haptics.ts` are views over that vocabulary. The
older one exists only so existing call sites keep compiling. Neither implements
a haptic, and neither is allowed to decide one.

Until this was consolidated, the primitives lived in `hooks/useHaptic.ts` while
the compound patterns — the ones behind a save, a like, a purchase, a bid — were
built on the superseded `utils/haptics.ts`. The gates this document describes
therefore applied to the primitives and not to the patterns the app actually
fired, and Reduce Motion was read from the OS only.

## Principles

1. Haptics are punctuation, not a soundtrack — a haptic fires when it
   carries information (commit, outcome, boundary), never on render,
   scroll, or list taps.
2. Pair with visual feedback, never alone.
3. Respect Reduce Motion and system haptic settings.
4. If a pattern would fire more than once per second in normal use, it is
   noise, not language.
5. Intensity follows the significance of the transition (AGENTS.md §27.9), not
   the size or depth of the control. A pressable does not get a haptic because
   it scales.

## Outcome and decorative

The gate classifies every name it is given:

| Class | Says | Reduce Motion |
|---|---|---|
| **OUTCOME** | what happened — `success`, `error`, `warning`, `successCelebration`, `errorShake` | **fires** |
| **DECORATIVE** | how it moved — `light`, `medium`, `heavy`, `soft`, `rigid`, `selection`, `confirm`, `reject`, `gestureStart`, `gestureEnd`, `segmentTick`, `toggleOn`, `toggleOff`, `increment`, `decrement` | suppressed |

A name in neither class is suppressed under Reduce Motion and dropped by the
vocabulary otherwise: an unclassified haptic is not automatically entitled to
reach a user who asked for a calm interface.

## Primitive levels

| Primitive | Semantic | Class |
|---|---|---|
| `light` | taps, selection, navigation, icon toggles | decorative |
| `medium` | commit actions: purchase, bid, offer, send | decorative |
| `heavy` | destructive: delete, destructive confirm, long-press reveal | decorative |
| `soft` / `rigid` | iOS 16+ texture variants; the engine falls back where unsupported | decorative |
| `selection` | tab switch, segment change, picker tick | decorative |
| `success` | completed purchase / win / publish | **outcome** |
| `error` | failed action | **outcome** |
| `warning` | outbid, threshold urgency | **outcome** |

## Compound patterns (`haptic.patterns.*`)

Each step is a level, and each step is classified on its own — so under Reduce
Motion a pattern keeps the step that says *what happened* and drops the step
that says *how it moved*. A pattern degrades to its meaning rather than
disappearing.

| Pattern | Fires on |
|---|---|
| `like` | like/heart tap |
| `purchaseComplete` | order/payment success |
| `bidPlaced` | accepted bid |
| `outbid` | user outbid notification |
| `delete` | destructive removal |
| `feedEnd` | end-of-feed boundary |
| `refresh` | pull-to-refresh trigger |
| `tabSwitch` | tab/segment change |
| `toggle` | on/off control |
| `longPress` | long-press reveal |
| `coOwnUnit` | Co-Own unit action |
| `auctionWon` | auction win |
| `save` | save/bookmark |

`save` and `like` are the *pattern* spellings of those moments. The legacy
adapter no longer carries `haptics.save` (a success notification) or
`haptics.like` (a medium impact): AGENTS.md §27.9 classes save/like/follow as
S1, where the visual state carries the meaning, and a success notification on
every save is the celebration-everywhere pattern the charter prohibits.

## Engine patterns (`haptic.playPattern`)

`confirm`, `reject`, `gestureStart`, `gestureEnd`, `segmentTick`, `toggleOn`,
`toggleOff`, `increment`, `decrement`, `successCelebration`, `errorShake` —
textured sequences for high-salience moments. No-op where the engine cannot
reach hardware.

## Reduce Motion

Two sources, one reading. `hapticGate.ts` subscribes to the OS setting once for
the whole app, and `AccessibilityPreferencesContext` publishes the in-app
`reducedMotion` preference into it whenever it changes. Both matter: the gate is
read from plain helpers and from worklets, which cannot read a hook, and the
in-app toggle is a user setting like any other. A setting that reduced only
animation would not be the setting its label says it is (AGENTS.md §11).

`useReducedMotion()` remains the hook for visual surfaces; it and the gate read
the same two sources and must never disagree.

## Platform gating

- iOS: full impact + notification + selection support.
- Android: impact styles map to `VibrationEffect` compositions; the system
  vibrator setting is respected.
- Unsupported or absent haptics degrade silently. A call site must never need to
  know, and no layer logs about it.

`useHaptics()` additionally coalesces decorative fires inside a 50 ms window,
because the burst it protects against is the JS-thread one — segment ticks during
a fast scroll, several primitives toggling in one frame. Outcome signals are
never coalesced, and the engine stays ungated for direct worklet callers.

## Adding a haptic

1. Prefer an existing level or pattern — the grammar is intentionally small; a
   new word dilutes the language.
2. If genuinely new: add it to `hapticVocabulary.ts`, and classify it in
   `hapticGate.ts`. Not inline native calls at the call site, and not a new
   alias in `utils/haptics.ts`.
3. Decide its class explicitly: outcome (survives Reduce Motion) or decorative
   (suppressed).
4. Add the behavioural case to `__tests__/hapticSingleAuthority.test.tsx`.
