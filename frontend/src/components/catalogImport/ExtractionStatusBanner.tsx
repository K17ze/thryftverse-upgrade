import React from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTheme } from '../../theme/ThemeContext';
import {
  Space,
  FontFamily,
  Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { ExtractionRunDTO } from '../../services/catalogImportApi';
import { AppIcon } from '../../components/common/AppIcon';
import { AppInlineBanner } from '../ui/AppInlineBanner';

interface Props {
  run: ExtractionRunDTO | null;
  loading: boolean;
  triggering: boolean;
  isRunning: boolean;
  onTrigger: () => void;
}

/**
 * ExtractionStatusBanner — the honest state surface for extraction.
 *
 * Shows one of:
 * - Idle: "Extract fields from photo" action (not auto-triggered).
 * - Running: compact progress indicator with "Extracting…".
 * - Unavailable: "Extraction unavailable" — manual review remains usable.
 * - Source missing: "No photo to extract from".
 * - Partial/empty: "No candidates found" — manual review remains usable.
 * - Populated: nothing (candidates are shown inline in the field list).
 *
 * Anti-AI policy (per AGENTS.md):
 * - No "AI-powered" language. "Extract fields from photo" is the action.
 * - No gradient hero, no magic wand icon, no decorative chrome.
 * - One line of text, one action. Flat canvas, hairline separator.
 * - Honest outcomes: unavailable/empty states never claim success.
 *
 * GAP-CMP-04 split: the terminal-outcome rows are status banners and render
 * through the shared AppInlineBanner ('ruled' placement — the flat hairline
 * status-row grammar this file defined). The idle trigger and the running
 * progress row are controls, not status banners — they keep their local row
 * by documented exemption, because a trigger is pressed and a spinner is not
 * a severity.
 */

// Terminal outcomes mapped onto the closed severity family. The outcome glyph
// stays subject-specific — a bag when there is no model, a broken-image mark
// when there is no photo, a help mark when the result is unknown — which is
// exactly what this file drew before. Colours now come from the primitive's
// severity table instead of per-row literals.
const OUTCOME_PRESENTATION: Record<string, {
  severity: 'info' | 'warning';
  glyph: string;
  message: string;
}> = {
  unavailable_no_model: { severity: 'info', glyph: 'bag-handle-outline', message: 'Extraction unavailable — fill fields manually' },
  source_missing: { severity: 'info', glyph: 'image-outline', message: 'No photo to extract from' },
  failed: { severity: 'warning', glyph: 'alert-circle', message: 'Extraction failed — fill fields manually' },
  outcome_unknown: { severity: 'warning', glyph: 'help-circle-outline', message: 'Extraction result unclear — check and fill manually' },
  cancelled: { severity: 'info', glyph: 'close-circle-outline', message: 'Extraction cancelled — fill fields manually' },
  ineligible: { severity: 'info', glyph: 'ban-outline', message: 'This item can’t be extracted — fill manually' },
};

const EMPTY_RESULT_PRESENTATION = { severity: 'info', glyph: 'search-outline', message: 'No fields detected — fill manually' } as const;

export function ExtractionStatusBanner({
  run,
  loading,
  triggering,
  isRunning,
  onTrigger }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  // ── Loading: no banner ──
  if (loading) return null;

  // ── Running: compact progress ── (control row, stays local — see header)
  if (isRunning || triggering) {
    return (
      <View style={styles.row}>
        <ActivityIndicator size="small" color={colors.brand} />
        <Text style={styles.statusText}>Extracting fields from photo…</Text>
      </View>
    );
  }

  // ── No run yet: show the trigger action ── (control row, stays local)
  if (!run) {
    return (
      <View style={styles.row}>
        <AnimatedPressable
          style={styles.triggerHit}
          onPress={onTrigger}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel="Extract fields from photo"
        >
          <AppIcon name="scan-outline" size={Control.iconCompact} color="brand" accessible={false} />
          <Text style={styles.triggerText}>Extract fields from photo</Text>
        </AnimatedPressable>
      </View>
    );
  }

  // ── Terminal states ──
  const outcome = run.outcome;

  // ── Partial or succeeded: with candidates the field list owns the result,
  // so this surface draws nothing; with no candidates, say so quietly. ──
  if (outcome === 'partial' || outcome === 'succeeded') {
    if (!run.isEmpty) return null;
    return (
      <AppInlineBanner
        placement="ruled"
        severity={EMPTY_RESULT_PRESENTATION.severity}
        icon={EMPTY_RESULT_PRESENTATION.glyph}
        message={EMPTY_RESULT_PRESENTATION.message}
      />
    );
  }

  const presentation = outcome ? OUTCOME_PRESENTATION[outcome] : undefined;
  if (presentation) {
    return (
      <AppInlineBanner
        placement="ruled"
        severity={presentation.severity}
        icon={presentation.glyph}
        message={presentation.message}
      />
    );
  }

  // The run stated no outcome this surface is allowed to name — nothing to
  // draw (fail-closed, AGENTS.md §11).
  return null;
}

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingVertical: Space.sm,
      paddingHorizontal: Space.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderSubtle },
    statusText: {
      flex: 1,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary },
    triggerHit: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      minHeight: Control.row,
      flex: 1 },
    triggerText: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      letterSpacing: TypographyV2.body.letterSpacing,
      color: colors.brand } });
