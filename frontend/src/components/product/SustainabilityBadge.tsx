/**
 * SustainabilityBadge — estimated-impact indicator for Thryftverse listings.
 *
 * TRUTHFUL LABELING (AGENTS.md §11): every surface labels the score as an
 * "Estimated impact". The grade is a heuristic composite, and the CO2 / water
 * figures are industry-average approximations — never claimed as precise
 * scientific measurements.
 *
 * Two variants:
 *  - `compact`  — a single grade chip (A/B/C/D) for cards and inline rows.
 *  - `detailed` — a full breakdown card with factors, CO2 and water saved.
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Stroke, Elevation } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { SustainabilityScore } from '../../utils/sustainabilityScore';

export type SustainabilityBadgeVariant = 'compact' | 'detailed';

export interface SustainabilityBadgeProps {
  score: SustainabilityScore | null;
  variant?: SustainabilityBadgeVariant;
  /**
   * Compact-only: render on top of media and use a legible solid fill +
   * inverse text. Defaults to false (canvas placement).
   */
  onMedia?: boolean;
}

type GradeColorKey = 'A' | 'B' | 'C' | 'D';

interface GradeMeta {
  /** Solid fill for the chip. */
  fill: string;
  /** Foreground (text / icon) for the chip. */
  onFill: string;
  /** Soft tint used for the detailed card accent. */
  tint: string;
  /** Human label for the grade. */
  label: string;
}

function gradeMeta(grade: GradeColorKey, colors: ThemeColors): GradeMeta {
  switch (grade) {
    case 'A':
      // Green — strongest positive signal.
      return {
        fill: colors.success,
        onFill: colors.scrimTextPrimary,
        tint: colors.successSubtle,
        label: 'High avoided emissions' };
    case 'B':
      // Light green — positive, slightly less.
      return {
        fill: colors.overlay,
        onFill: colors.scrimTextPrimary,
        tint: colors.successSubtle,
        label: 'Medium-high avoided emissions' };
    case 'C':
      // Amber — moderate.
      return {
        fill: colors.warning,
        onFill: colors.textInverse,
        tint: colors.warningSubtle,
        label: 'Medium avoided emissions' };
    case 'D':
    default:
      // Grey — low / unknown impact.
      return {
        fill: colors.surfaceAlt,
        onFill: colors.textSecondary,
        tint: colors.surfaceAlt,
        label: 'Low avoided emissions' };
  }
}

export function SustainabilityBadge({
  score,
  variant = 'compact',
  onMedia = false }: SustainabilityBadgeProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  if (!score) return null;

  const meta = gradeMeta(score.grade, colors);

  if (variant === 'compact') {
    return (
      <View
        style={[
          styles.compactChip,
          { backgroundColor: meta.fill },
          onMedia && styles.compactChipOnMedia,
        ]}
        accessibilityLabel={`Estimated sustainability grade ${score.grade}`}
        accessibilityRole="text"
      >
        <AppIcon name="leaf" variant="filled" size="micro" color={meta.onFill} decorative />
        <Text style={[styles.compactLabel, { color: meta.onFill }]}>
          {score.grade}
        </Text>
      </View>
    );
  }

  // Detailed breakdown card.
  return (
    <View
      style={[styles.detailedCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
      accessibilityLabel={`Estimated sustainability grade ${score.grade}, ${meta.label}. ${score.summary}`}
      accessibilityRole="text"
    >
      <View style={styles.detailedHeader}>
        <View style={[styles.gradeChipLarge, { backgroundColor: meta.fill }]}>
          <AppIcon name="leaf" variant="filled" size="xs" color={meta.onFill} decorative />
          <Text style={[styles.gradeChipLabel, { color: meta.onFill }]}>
            {score.grade}
          </Text>
        </View>
        <View style={styles.detailedHeaderText}>
          <Text style={[styles.eyebrow, { color: colors.textMuted }]}>
            Environmental impact
          </Text>
          <Text style={[styles.detailedTitle, { color: colors.textPrimary }]}>
            {meta.label}
          </Text>
        </View>
      </View>

      <Text style={[styles.summary, { color: colors.textSecondary }]}>
        {score.summary}
      </Text>

      {/* Factor breakdown — transparent, readable rows. */}
      {score.factors.length > 0 ? (
        <View style={[styles.factorList, { borderTopColor: colors.borderSubtle }]}>
          {score.factors.map((factor, i) => (
            <View
              key={`${factor.label}-${i}`}
              style={[styles.factorRow, { borderBottomColor: colors.borderSubtle }]}
            >
              <View style={styles.factorLabelWrap}>
                <AppIcon
                  name={factor.positive ? 'checkmark-circle' : 'ellipse-outline'}
                  size={15}
                  color={factor.positive ? 'successText' : 'textMuted'}
                  decorative
                />
                <Text style={[styles.factorLabel, { color: colors.textPrimary }]}>
                  {factor.label}
                </Text>
              </View>
              <Text
                style={[styles.factorValue, { color: colors.textSecondary }]}
                numberOfLines={1}
              >
                {factor.value}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* CO2 + water savings — two stat cells (water only if > 0). */}
      <View style={[styles.statRow, { borderTopColor: colors.borderSubtle }]}>
        <View style={styles.statCell}>
          <AppIcon name="cloud-outline" size="sm" color="successText" decorative />
          <Text style={[styles.statValue, { color: colors.textPrimary }]}>
            ~{score.co2SavedKg} kg
          </Text>
          <Text style={[styles.statCaption, { color: colors.textMuted }]}>
            CO₂e saved
          </Text>
        </View>
        {score.waterSavedL > 0 ? (
          <>
            <View style={[styles.statDivider, { backgroundColor: colors.borderSubtle }]} />
            <View style={styles.statCell}>
              <AppIcon name="water-outline" size="sm" color="successText" decorative />
              <Text style={[styles.statValue, { color: colors.textPrimary }]}>
                ~{score.waterSavedL.toLocaleString('en-GB')} L
              </Text>
              <Text style={[styles.statCaption, { color: colors.textMuted }]}>
                Water saved
              </Text>
            </View>
          </>
        ) : null}
      </View>

      <Text style={[styles.disclaimer, { color: colors.textMuted }]}>
        Estimate based on verified emissions factors. Not a precise measurement.
      </Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  // ── Compact chip ──────────────────────────────────────────────────────────
  compactChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.md },
  compactChipOnMedia: {
    // Legibility on photography — subtle dark backing is provided by the
    // solid grade fill itself, so no extra scrim is needed.
    ...Elevation.modal },
  compactLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: 0.2 },

  // ── Detailed card ──────────────────────────────────────────────────────────
  detailedCard: {
    borderRadius: Radius.lg,
    padding: Space.md,
    borderWidth: Stroke.hairline },
  detailedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  gradeChipLarge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.smMd,
    paddingVertical: Space.sm,
    borderRadius: Radius.md },
  gradeChipLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: 0.2 },
  detailedHeaderText: {
    flex: 1,
    justifyContent: 'center' },
  eyebrow: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: 0.2 },
  detailedTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: -0.2,
    marginTop: Space.xxs },
  summary: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: -0.1,
    marginTop: Space.sm },

  // ── Factor rows ───────────────────────────────────────────────────────────
  factorList: {
    marginTop: Space.sm,
    borderTopWidth: Stroke.hairline },
  factorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.sm - 2,
    borderBottomWidth: Stroke.hairline,
    gap: Space.sm },
  factorLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 1,
    flexShrink: 1 },
  factorLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: -0.1 },
  factorValue: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'right',
    flexShrink: 0 },

  // ── Stat row ──────────────────────────────────────────────────────────────
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: Space.sm,
    paddingTop: Space.sm,
    borderTopWidth: Stroke.hairline },
  statCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xxs,
    paddingVertical: Space.xs },
  statDivider: {
    width: Stroke.hairline,
    alignSelf: 'stretch' },
  statValue: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'] },
  statCaption: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: 0.1 },

  disclaimer: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: 0.1,
    marginTop: Space.sm,
    textAlign: 'center' } });
