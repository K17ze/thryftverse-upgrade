# Thryftverse Motion Grammar

The single documented motion contract for the app. Every animated surface must
map to one of the semantic families below. If a motion does not fit a family,
it is decorative and should be removed.

This document is the spec; the code is `src/theme/motionTokens.ts` (`Motion`)
— the single source of truth for every duration, spring, easing curve and
transition preset, compiled from `packages/tokens/tokens.json` into
`theme/coreTokens.generated.ts`. The families below name published tokens:
`Motion.duration.*`, `Motion.tier.*`, `Motion.spring.*`, `Motion.easing.*`,
`Motion.mapping.*`, `Motion.transitions.*`. (An earlier revision of this
document pointed new work at `src/theme/motionPresets.ts` / `MOTION_PRESETS.*`
/ `useMotionDuration` / `SPRING` / `DURATION.*` — none of those exist; the
presets were never built as a separate module and the families now name the
real tokens. Repaired 2026-12-15.)

## Principles

1. **Motion explains continuity and state — it is never decorative.** If
   removing the animation would not confuse the user about what changed or
   where an element went, the animation is decoration. Delete it.
2. **Three duration families, one reduced-motion policy.** No other durations.
3. **No bespoke spring constants per screen.** The only spring in the grammar
   is press feedback. Everything else is timing-based. Use `Motion.spring.*`;
   never inline `{ damping, stiffness, mass }` in a screen or component.
4. **Every animation declares six things:** trigger, property, duration/spring
   family, interruption behavior, reduced-motion replacement, and the
   accessibility announcement (if any).
5. **Content availability is never delayed by animation.** A user must never
   wait for an animation to finish to read, scroll, or act. Screen readers must
   not wait for animation.

## Duration families

Only three bands are permitted. Each maps onto the shipped `Motion.duration`
ladder so there is one set of raw numbers.

### Instant (100–200ms) — `Motion.duration.normal` (180ms); `Motion.tier.micro` (120ms)
- Press feedback, tap state changes, toggle switches, message entrance.
- Easing: `Motion.easing.easeOut` for reveals; the house state-change curve is
  `Motion.easing.standard` (M3), and arrivals use `Motion.easing.entrance`.
- Spring: press feedback uses `Motion.spring.tap` down / `Motion.spring.press`
  up (`AnimatedPressable`).
- Reduced motion: opacity-only crossfade, **0ms**.

### Prompt (200–350ms) — `Motion.duration.slow` (280ms); `Motion.tier.deliberate`
- Sheet present/dismiss, modal transitions, section reveals, list item reveal,
  loading → content crossfade.
- Easing: `Motion.easing.entrance` (ease-out) for arrival, `Motion.easing.exit`
  for departure, `Motion.easing.standard` for a state change.
- Reduced motion: opacity-only crossfade, **100ms**.

### Continuity (350–600ms) — `Motion.duration.slower` (400ms)
- Shared element transitions, hero image expansion, screen push with media.
- Easing: `Motion.easing.entrance`.
- Reduced motion: opacity-only crossfade, **150ms**.

> The full `Motion.duration` scale (`instant`, `touch`, `pressRelease`,
> `fast`, `normal`, `slow`, `slower`, `crawl`, the editor rungs and the
> Pinterest `anim*` rungs) and `Motion.tier` (`instant`, `micro`,
> `deliberate`) are the published ladder; **new work references those tokens
> and `Motion.transitions.*` presets** so the three-family discipline is
> enforced at the call site. `crawl` (600ms) is reserved for rare
> celebratory/onboarding moments only and must be justified in code review.

## Semantic motion families

Each family names the published token(s) that carry it. Where a family has no
token yet, that is stated rather than papered over with a preset name.

### 1. Press feedback — `PressScale` + `State.pressedOpacity` (designTokens.ts), implemented by `AnimatedPressable`
- **Trigger:** touch down / touch up.
- **Property:** scale to `PressScale.standard` (0.98) and/or opacity to
  `State.pressedOpacity` (0.86) — the Design.md `interaction-physics.press-in`
  pair. A control whose press IS the action presses at `PressScale.tap`
  (0.97); a transparent glyph target at `.icon` (0.975); a large surface at
  `.gentle` (0.985).
- **Family:** Instant. Spring: `Motion.spring.tap` down, `Motion.spring.press`
  up (asymmetric — fast arrival, settled release).
- **Timing:** opacity over `Motion.duration.touch` (80ms) down /
  `Motion.duration.pressRelease` (160ms) up.
- **Interruption:** reversible — touch up reverses immediately.
- **Reduced motion:** the spring collapses via `useMotionConfig()`
  (`REDUCED_SPRING`) and the opacity timing to 0ms.
- **Accessibility:** no announcement — pure visual feedback.

### 2. Sheet present — `Motion.transitions.sheet`
- **Trigger:** tap action that opens a bottom sheet.
- **Property:** translateY (100% → 0), opacity (0 → 1).
- **Family:** Prompt.
- **Interruption:** dismiss reverses the same animation.
- **Reduced motion:** opacity crossfade, 100ms.
- **Accessibility:** announce sheet title via `accessibilityLiveRegion` or an
  `AccessibilityInfo.announceForAccessibility` call on present.

### 3. Modal push — `Motion.mapping.modalEntrance` (deliberate tier, entrance easing)
- **Trigger:** navigation to a modal screen.
- **Property:** translateY (full-screen slide up), opacity.
- **Family:** Prompt.
- **Interruption:** back reverses.
- **Reduced motion:** opacity crossfade, 100ms.
- **Accessibility:** screen reader focus moves to the modal title automatically
  via React Navigation; no extra announcement needed.

### 4. List item reveal — `Motion.transitions.listItem`
- **Trigger:** scroll into view / data load.
- **Property:** opacity (0 → 1), translateY (8pt → 0).
- **Family:** Prompt.
- **Interruption:** new items replace without animation.
- **Reduced motion:** opacity only, 100ms.
- **Accessibility:** no announcement.
- **IMPORTANT:** Do **NOT** animate every item on mount. Only animate items
  that enter the viewport during scroll, and only the first time. Cap cascades
  to the first viewport (`Motion.stagger.maxItems` = 8). Long lists must not
  animate their entire history (AGENTS.md §16).

### 5. Media hero expand — `Motion.spring.sharedElement` (no transition preset published)
- **Trigger:** tap on a product image to open the full-screen viewer.
- **Property:** scale + position (shared element transition).
- **Family:** Continuity.
- **Interruption:** close reverses.
- **Reduced motion:** opacity crossfade, 150ms.
- **Accessibility:** announce "Image viewer opened" on present; move focus to
  the viewer container.

### 6. State transition (loading → content) — `Motion.transitions.crossfade`
- **Trigger:** data finishes loading.
- **Property:** opacity crossfade (skeleton → content).
- **Family:** Prompt.
- **Interruption:** if data refreshes, crossfade again.
- **Reduced motion:** opacity only, 100ms.
- **Accessibility:** announce "Content loaded" only if the screen was
  previously in an error/empty state the user would want to know resolved.

### 7. Send/receive message — no dedicated token; `Motion.transitions.listItem` is the published nearest
- **Trigger:** message sent or received.
- **Property:** translateY (from below) + opacity; received messages slide in
  from bottom.
- **Family:** Instant.
- **Interruption:** new messages appear without animating the old ones.
- **Reduced motion:** opacity only, 0ms.
- **Accessibility:** received messages must be announced via
  `AccessibilityInfo.announceForAccessibility` (sender + preview). Sent
  messages are not announced (the user just typed them).

### 8. Filter/sort change — no dedicated token; `Motion.transitions.crossfade` is the published nearest
- **Trigger:** filter or sort selection.
- **Property:** list opacity (1 → 0.3 → 1), **no layout shift**.
- **Family:** Instant.
- **Interruption:** rapid changes debounce — animate only the final state.
- **Reduced motion:** no animation, instant swap.
- **Accessibility:** announce the active filter result count, e.g.
  "Showing 12 results".

### 9. Tab switch — `Motion.transitions.tabSwitch` + `Motion.mapping.tabSwitch`
- **Trigger:** tab bar selection.
- **Property:** content crossfade, tab indicator slide.
- **Family:** Instant.
- **Interruption:** rapid switches cancel the previous animation.
- **Reduced motion:** instant swap, no indicator animation.
- **Accessibility:** no announcement — the tab label itself is the
  announcement. Ensure the selected tab's `accessibilityState={{ selected: true }}`
  is set.

### 10. Pull to refresh — no dedicated token; spinner is a guarded loop, settle is `Motion.spring.indicator`
- **Trigger:** pull down on a scroll view.
- **Property:** spinner rotation (Instant), content translateY settle (Prompt).
- **Family:** Instant (spinner), Prompt (content settle).
- **Interruption:** release triggers refresh; content settles back.
- **Reduced motion:** spinner only, no content translation.
- **Accessibility:** announce "Refreshing" on release and "Refresh complete"
  on success, via `AccessibilityInfo.announceForAccessibility`.

### 11. Feed-segment content switch — `Motion.transitions.segmentSwitch`
- **Trigger:** switching a feed's content segments (Discover pills, any
  tabbed content zone whose segments share one list surface).
- **Property:** the incoming segment slides in from the side of the switch
  (16px travel, Prompt tier, crisp easing); the outgoing one exits with it.
  Reference: Instagram ships a dedicated directional family for exactly this
  (`newsfeed_pills_switch_left_in` / `_right_in` + their own interpolator).
- **Family:** Prompt (240ms).
- **Interruption:** a second switch mid-flight reverses travel; content is
  never remounted to animate.
- **Reduced motion:** opacity-only fade, travel zeroed
  (`useMotionConfig().transitions.segmentSwitch`).
- **Accessibility:** the new segment's label is the announcement target;
  the animation never gates it.

### 12. Reveal peek — `Motion.transitions.peek`
- **Trigger:** a surface presenting itself over content (emoji/reaction peek,
  message peek, quick-look card).
- **Property:** scale-in only (0.96 → 1), no travel, Entrance easing.
  Reference: Instagram `emoji_peek_in/out`, `message_peek_scale_in`.
- **Family:** Instant (200ms — under the Prompt ceiling; a peek arrives,
  it does not fly in).
- **Interruption:** dismiss reverses scale to 1→0.96 and fades.
- **Reduced motion:** settles instantly, no scale (`scaleFrom: 1`).

## Rationing rule (one line per trigger class)

Motion is rationed like haptics (AGENTS.md §27.9): the vast majority of
moments are S0–S1 (silent or state-only).

- **Passive scroll / section boundaries:** silent. No haptic, no animation.
- **Shake:** blocking/destructive errors only — never a background fetch.
- **Celebration (spring + haptic):** the rare tier only (first sale,
  milestone). If everything celebrates, nothing does.
- **Every animation must answer a person's action or show what changed.**
  Non-user-triggered motion: one orchestrated moment per surface at most.

## Forbidden motion

These are defects, not style choices (AGENTS.md §17, §4 anti-AI design):

- Decorative entrance animation on every module mount.
- Bounce / spring on every press (use the one press spring, or timing).
- Slide-in from random directions.
- Parallax on every scroll.
- Wobble or overshoot on state changes.
- Animation that delays content availability.
- A second set of spring constants defined in a screen or component file.
- `FadeIn.duration(<magic number>)` that does not reference a token or preset.

## Reduced motion policy

One policy, enforced everywhere:

- All motion must respect `useReducedMotion()` from
  `hooks/useReducedMotion.ts` (OS setting ORed with the in-app preference).
- Reduced motion = **opacity-only crossfades at 0–150ms**. No scale, translate,
  or rotation.
- Springs collapse to `REDUCED_SPRING` (critically damped) via `useMotionConfig()`.
- Durations collapse to the preset's `reducedMotionDuration` (0, 100, or 150ms).
- Content availability must never be delayed by animation.
- Screen readers must not wait for animation to complete.
- Shimmer / parallax / continuous loops must be disabled entirely under reduced
  motion (static placeholder, no animation).

## How to use the grammar in code

A transition preset carries its own reduced-motion variant through
`useMotionConfig()`, which collapses every duration to 0 and zeroes travel:

```ts
import { useMotionConfig } from '../hooks/useMotionConfig';
import { withTiming } from 'react-native-reanimated';

const { transitions } = useMotionConfig();
const preset = transitions.sheet; // Motion.transitions.sheet, or its reduced variant

opacity.value = withTiming(1, { duration: preset.duration });
translateY.value = withTiming(0, { duration: preset.duration });
```

Press feedback goes through the canonical pressable, which owns the spring
pair, the asymmetric timing and the reduced-motion collapse:

```tsx
import { AnimatedPressable } from '../components/AnimatedPressable';

// Defaults ARE the grammar: PressScale.standard (0.98) + State.pressedOpacity
// (0.86). Name a PressScale rung when the control's role differs.
<AnimatedPressable scaleValue={PressScale.tap} onPress={...} />
```

A bespoke press (a control that is not an `AnimatedPressable`) presses on
`Motion.spring.tap` down / `Motion.spring.press` up — `useMotionConfig()`
already collapses both to `REDUCED_SPRING`:

```ts
import { useMotionConfig } from '../hooks/useMotionConfig';
import { withSpring } from 'react-native-reanimated';

const { spring } = useMotionConfig();
scale.value = withSpring(PressScale.standard, spring.tap);
```

## Migration needed

The following call sites use bespoke constants (hardcoded durations or inline
spring constants) instead of `Motion.*` tokens. They are
**not broken** and must not be changed in this pass — they are flagged for a
follow-up migration to the grammar. Grouped by defect type.

### A. Hardcoded `withTiming` durations (not referencing `Motion.duration.*`)

| File | Lines | Value | Target token |
|------|-------|-------|---------------|
| `components/chat/InboxConversationRow.tsx` | 60, 65, 71 | `duration: 200` | typing dot loop — custom, but should derive from `Motion.duration.fast` |
| `components/look/LookCommentsSheet.tsx` | 160–161, 165–166 | `140`, `120`, `80` | press rungs (`PressScale` + `Motion.duration.touch`) / `Motion.transitions.listItem` |
| `creator/CreatorCanvas.tsx` | 1863 | `Math.max(800, len * 60)` | bespoke typewriter — keep, but document as a named exception |

### B. Hardcoded `FadeIn/SlideIn/FadeOut.duration(N)` not referencing tokens

| File | Lines | Value | Target token |
|------|-------|-------|---------------|
| `screens/EditListingScreen.tsx` | 939, 940, 1348, 1349, 1362, 1363 | `200` | `Motion.transitions.crossfade` |
| `screens/SellScreen.tsx` | 698, 699 | `200` | `Motion.transitions.crossfade` |
| `screens/UserProfileScreen.tsx` | 1049, 1083 | `200` | `Motion.transitions.tabSwitch` |
| `screens/MyProfileScreen.tsx` | 876, 937, 984, 1090 | `200` | `Motion.transitions.tabSwitch` |
| `screens/ClosetScreen.tsx` | 866, 871, 876, 881 | `200` | `Motion.transitions.tabSwitch` |
| `screens/CreateSyndicateScreen.tsx` | 425, 477, 671, 737 | `250` | `Motion.transitions.crossfade` |
| `screens/CategoryDetailScreen.tsx` | 413 | `220` | `Motion.transitions.listItem` |
| `screens/MoodboardHomeScreen.tsx` | 518 | `250` | `Motion.transitions.listItem` |
| `screens/GalleriaScreen.tsx` | 583 | `250` | `Motion.transitions.listItem` |
| `screens/OnboardingScreen.tsx` | 169, 215 | `SlideInRight.springify()`, `220` | `Motion.mapping.modalEntrance` (deliberate tier) |
| `components/EmptyState.tsx` | 39 | `300` | `Motion.transitions.crossfade` |
| `platform/monitoring/AppErrorBoundary.tsx` | 182 | `300` | `Motion.transitions.crossfade` |
| `screens/LiveStreamViewerScreen.tsx` | 752 | `300` | `Motion.transitions.crossfade` |
| `components/product/FullscreenMediaViewer.tsx` | 403, 404 | `200` | `Motion.spring.sharedElement` (family 5) |
| `components/look/LookCommentsSheet.tsx` | 943 | `SlideInDown.duration(280)` | `Motion.transitions.sheet` |

### C. Inline bespoke spring constants (`.damping(N).stiffness(N)`)

| File | Lines | Constants | Target |
|------|-------|-----------|--------|
| `screens/SignUpScreen.tsx` | 191 | `damping(22)` | `Motion.spring.tap`/`Motion.spring.press`, or `Motion.mapping.modalEntrance` timing |
| `screens/OnboardingScreen.tsx` | 170 | `damping(20).stiffness(200)` | `Motion.spring.tap` / `Motion.mapping.modalEntrance` |
| `screens/SyndicateOnboardingScreen.tsx` | 85, 88 | `damping(20).stiffness(200)` | `Motion.spring.tap` / `Motion.mapping.modalEntrance` |

### D. Missing reduced-motion guard (animation runs regardless of preference)

| File | Line | Issue |
|------|------|-------|
| `components/product/FullscreenMediaViewer.tsx` | 403, 404 | `FadeIn/FadeOut.duration(200)` with no `useReducedMotion()` branch |
| `components/look/LookCommentsSheet.tsx` | 943 | `SlideInDown.duration(280)` with no `useReducedMotion()` branch |

### E. Duplicate motion token source — resolved 2026-12-15

This section previously flagged `theme/m3ExpressiveTokens.ts` as a second
spring-constant set. That file does not exist (verified: no such file, no
import tree-wide) — the defect it described was already gone. The one motion
authority is `theme/motionTokens.ts`, compiled from
`packages/tokens/tokens.json`.

### Migration order

1. **D first** (missing reduced-motion guards) — accessibility regression, highest priority.
2. **C** (inline spring constants) — replace with `Motion.spring.*` or `Motion.mapping.*` timing.
3. **B** (hardcoded entrance durations) — replace with the `Motion.transitions.*` preset named per row.
4. **A** (hardcoded `withTiming` durations) — replace with `Motion.duration.*` or the presets above.
