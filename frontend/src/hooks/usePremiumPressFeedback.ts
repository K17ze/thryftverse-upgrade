/**
 * Press presets for `AnimatedPressable` — the shared press grammar for the
 * control classes that repeat across surfaces.
 *
 * Every scale rung here names a `PressScale` token (theme/designTokens)
 * instead of re-deriving a literal. This file used to publish its own
 * intensity map (subtle / standard / emphatic) whose values contradicted
 * the published rungs — a primary button pressed at 0.985 (the *card*
 * rung, while buttons press at 0.97) and an "emphatic" 0.95 below the
 * 0.97–0.985 band the charter allows (AGENTS §27.9). Two answers for one
 * interaction is the defect; the rungs are the answers.
 *
 * Haptics follow the S0–S4 hierarchy (AGENTS §27.9). The `iconButton`
 * preset carries no scale and no haptic: its consumers are utility and
 * S1 moments — the fullscreen viewer's close control (S0) and like/save
 * (S1, "icon swap, no haptic") — and transparent icon targets get
 * tint/opacity press states, not scale ceremony. A surface that wants a
 * haptic on an icon names one explicitly on the control.
 *
 * The `usePremiumPressFeedback` hook that lived here had zero consumers
 * and the out-of-band `emphatic: 0.95` rung; it was deleted rather than
 * maintained.
 */
import { PressScale } from '../theme/designTokens';

/**
 * Pre-built press feedback presets for common component types.
 * Spread onto `AnimatedPressable`; consumers keep their own
 * `hapticFeedback` / `activeOpacity` overrides where they differ.
 */
export const PressPresets = {
  /** Product cards, board cards, image tiles — the dominant tile depth. */
  card: {
    scaleValue: PressScale.tap,
    activeOpacity: 0.92,
    hapticFeedback: 'light' as const,
    disableAnimation: false,
  },
  /** Small icon buttons (viewer close, overlay glyph targets). Tint only:
   *  no scale, no baked haptic — S0/S1 moments per AGENTS §27.9. */
  iconButton: {
    scaleValue: 1,
    activeOpacity: 0.8,
    hapticFeedback: 'none' as const,
    disableAnimation: false,
  },
  /** Primary CTA buttons — the tap rung is the published button depth
   *  ("crisp tap — buttons, list rows", PressScale). */
  primaryButton: {
    scaleValue: PressScale.tap,
    activeOpacity: 0.9,
    hapticFeedback: 'medium' as const,
    disableAnimation: false,
  },
  /** Destructive actions */
  destructive: {
    scaleValue: PressScale.standard,
    activeOpacity: 0.85,
    hapticFeedback: 'heavy' as const,
    disableAnimation: false,
  },
  /** List rows, settings rows — the same depth FlatRow and
   *  InboxConversationRow press at. */
  listRow: {
    scaleValue: PressScale.standard,
    activeOpacity: 0.95,
    hapticFeedback: 'light' as const,
    disableAnimation: false,
  },
  /** Tab rail items */
  tabItem: {
    scaleValue: PressScale.tap,
    activeOpacity: 0.9,
    hapticFeedback: 'selection' as const,
    disableAnimation: false,
  },
} as const;