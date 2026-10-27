/**
 * GlassSheet — shared bottom sheet shell with title + Done header.
 *
 * Extracted from the 6 inline sheet implementations in PosterComposerScreen
 * (Transitions, Keyframes, SpeedCurve, Reverse, FreezeFrame, AudioFade).
 * Each duplicated the same sheet + overlay + hairline + header structure.
 *
 * Per AGENTS.md §4: one system, not many. GlassSheet is now a thin wrapper
 * around SheetContainer (the canonical animated sheet from CreatorAnimations).
 * It passes the title + doneHint to SheetContainer's built-in header and
 * delegates all sheet physics, backdrop, drag handle, and swipe-to-dismiss
 * to SheetContainer so there is one owner for sheet motion.
 */
import React from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { SheetContainer } from '../shared/CreatorAnimations';

// ── Types ─────────────────────────────────────────────────────────────

export interface GlassSheetProps {
  /** Sheet title shown in the header. */
  title: string;
  /** Called when the user taps Done or the backdrop. */
  onClose: () => void;
  /** Accessibility hint for the Done button. Defaults to "Closes this panel". */
  doneHint?: string;
  /** Padding bottom override (typically insets.bottom + Space.sm). */
  paddingBottom?: number;
  /**
   * Fraction of the viewport the sheet may occupy.
   *
   * It used to be a fixed 0.5 inside this shell while every other tool sheet in
   * the same department asked for what its content needs — CreatorPublishSheet
   * 0.85, TextEditorSheet 0.9, MediaPicker 0.9, CreatorLayersSheet 0.7,
   * AudioBrowserSheet 0.85, AIEffectBrowserSheet 0.85 — which left the poster
   * tool panels (Transitions, Animation/keyframes, Speed curve, Reverse,
   * FreezeFrame, AudioFade) editing inside half a screen, and a keyframe
   * timeline is the opposite of content that fits in half a screen. 0.85 is the
   * department's own norm; a caller that genuinely wants a short panel passes a
   * smaller number.
   */
  maxHeight?: number;
  /** Sheet content. */
  children: React.ReactNode;
}

// ── Component ─────────────────────────────────────────────────────────

/**
 * Bottom sheet shell with a title + Done header. Delegates sheet physics
 * (slide-up, backdrop fade, swipe-to-dismiss, grabber handle) to
 * SheetContainer, and so does dismissal: the Done button, the backdrop tap and
 * the Android back button all run SheetContainer's dismiss animation, and
 * onClose fires when the sheet has actually left the viewport. Before that,
 * Done and backdrop called onClose directly — the caller unmounted the sheet and
 * the slide-down exit never played at all.
 */
export const GlassSheet = React.memo(function GlassSheet({
  title,
  onClose,
  doneHint,
  paddingBottom = 0,
  maxHeight = 0.85,
  children,
}: GlassSheetProps): React.ReactElement {
  return (
    <SheetContainer
      visible={true}
      onClose={onClose}
      maxHeight={maxHeight}
      title={title}
      doneHint={doneHint}
    >
      <View style={[styles.body, { paddingBottom }]}>
        {children}
      </View>
    </SheetContainer>
  );
});

// ── Styles ────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  body: {
    flex: 1,
  } as ViewStyle,
});
