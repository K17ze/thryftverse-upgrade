/**
 * ExportProgress — the shared determinate progress bar for creator export
 * and save surfaces.
 *
 * One grammar for every "work in flight" affordance that can report a real
 * 0..1: a thin track with a filled leading edge. The poster draft-export
 * chip and the Look overflow save row both render this so a percent means
 * the same thing on both surfaces. Publish/upload keeps its own animated
 * bar inside the publish sheet (see progressSignal.ts for why it is not
 * routed here).
 *
 * Presentational only: the caller supplies the clamped progress and the
 * colours its surface already owns (scrim tones over media, theme tokens
 * on a sheet). `progress` is expected in 0..1; values are clamped here so
 * a producer that briefly reports >1 (or a NaN milestone) cannot break the
 * layout.
 */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Radius } from '../../theme/designTokens';

export interface ExportProgressProps {
  /** Determinate progress 0..1. Values outside the range are clamped. */
  progress: number;
  /** Track (unfilled) colour — the caller's surface tone. */
  trackColor: string;
  /** Fill colour — the caller's accent tone. */
  fillColor: string;
  /** Spoken label for the bar (the row/chip's own copy usually fits). */
  accessibilityLabel?: string;
  /** Bar thickness in px. Default 3 — a hairline-weight readout, not a
   *  dashboard widget. */
  height?: number;
}

export function ExportProgressBar({
  progress,
  trackColor,
  fillColor,
  accessibilityLabel,
  height = 3,
}: ExportProgressProps) {
  const clamped = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  const pct = Math.round(clamped * 100);
  return (
    <View
      style={[styles.track, { height, backgroundColor: trackColor }]}
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: pct }}
    >
      <View
        style={[
          styles.fill,
          { width: `${pct}%`, backgroundColor: fillColor },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: '100%',
    borderRadius: Radius.full,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: Radius.full,
  },
});
