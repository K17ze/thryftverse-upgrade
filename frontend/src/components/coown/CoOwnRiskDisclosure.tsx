import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, HitSlop, LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useHaptic } from '../../hooks/useHaptic';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { CoOwnRiskDisclosures } from '../../services/marketApi';
import { IconSize } from '../../theme/iconTokens';

export interface CoOwnRiskDisclosureProps {
  /** Structured risk disclosures from the backend. When provided, these
   * replace the generic defaults so the user sees issuer-published,
   * versioned risk language instead of boilerplate. */
  disclosures?: CoOwnRiskDisclosures | null;
  risks?: string[];
  onReportIssue?: () => void;
  /** Wave A: whether the viewer has acknowledged the risk disclosure.
   *  Only meaningful when `onAcknowledge` is provided. */
  acknowledged?: boolean;
  /** Wave A: when provided and not yet acknowledged, renders a
   *  bottom-pinned "I understand — continue" confirmation. */
  onAcknowledge?: () => void;
  /** While the consent write is in flight, the acknowledge control is
   *  disabled and shows a spinner — the acknowledgment is only real once
   *  the server has recorded it. */
  acknowledging?: boolean;
}

const DEFAULT_RISKS = [
  'Co-Own units are not guaranteed to increase in value. You could receive less than you paid.',
  'Liquidity is not guaranteed. Selling units depends on buyer demand.',
  'You own units in a shared asset, not the physical item itself.',
  // Buyouts are live (co-own buyout offers) — the honest risk is that a
  // bid is an offer, not a guarantee: holders may decline or accept only
  // in part, so full acquisition is never assured.
  'A buyout offer is not guaranteed to be accepted by all holders.',
  'Fees apply to both buying and selling transactions.',
];

const PREVIEW_COUNT = 2;

/** Builds the risk list from structured disclosures, falling back to
 * the generic defaults when the backend hasn't published any. */
function buildRisks(disclosures: CoOwnRiskDisclosures | null | undefined): string[] {
  if (!disclosures) return DEFAULT_RISKS;
  const structured: string[] = [];
  if (disclosures.marketRisk) structured.push(`Market: ${disclosures.marketRisk}`);
  if (disclosures.liquidityRisk) structured.push(`Liquidity: ${disclosures.liquidityRisk}`);
  if (disclosures.custodyRisk) structured.push(`Custody: ${disclosures.custodyRisk}`);
  if (disclosures.regulatoryRisk) structured.push(`Regulatory: ${disclosures.regulatoryRisk}`);
  if (disclosures.counterpartyRisk) structured.push(`Counterparty: ${disclosures.counterpartyRisk}`);
  if (disclosures.otherRisks) structured.push(`Other: ${disclosures.otherRisks}`);
  return structured.length > 0 ? structured : DEFAULT_RISKS;
}

export function CoOwnRiskDisclosure({ disclosures, risks, onReportIssue, acknowledged, onAcknowledge, acknowledging }: CoOwnRiskDisclosureProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();
  const [expanded, setExpanded] = useState(false);

  const resolvedRisks = risks ?? buildRisks(disclosures);
  const visibleRisks = expanded ? resolvedRisks : resolvedRisks.slice(0, PREVIEW_COUNT);
  const hiddenCount = Math.max(0, resolvedRisks.length - PREVIEW_COUNT);

  const toggleExpanded = () => {
    if (!reducedMotion) haptic.light();
    setExpanded((prev) => !prev);
  };

  return (
    <View style={styles.root}>
      <View style={styles.headerRow}>
        <AppIcon concept="info" size="sm" color="textSecondary" decorative />
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {resolvedRisks.length} key risks
        </Text>
      </View>

      <View style={styles.risksList}>
        {visibleRisks.map((risk, i) => (
          <View key={i} style={styles.riskRow}>
            <View style={[styles.riskDot, { backgroundColor: colors.textMuted }]} />
            <Text style={[styles.riskText, { color: colors.textSecondary }]}>{risk}</Text>
          </View>
        ))}
      </View>

      {hiddenCount > 0 && (
        <Pressable
          onPress={toggleExpanded}
          style={({ pressed }) => [styles.expandBtn, pressed && styles.pressed]}
          accessibilityLabel={expanded ? 'Hide remaining risks' : `View all ${resolvedRisks.length} risks`}
          accessibilityRole="button"
          hitSlop={HitSlop.around(IconSize.xs)}
        >
          <Text style={[styles.expandText, { color: colors.textSecondary }]}>
            {expanded ? 'Show fewer' : `View all risks`}
          </Text>
          <AppIcon
            concept={expanded ? 'chevron-up' : 'chevron-down'}
            size="xs"
            color="textSecondary"
            decorative
          />
        </Pressable>
      )}

      {onReportIssue ? (
        <Pressable
          onPress={onReportIssue}
          style={({ pressed }) => [styles.reportBtn, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Report an issue with this Co-Own asset"
          hitSlop={HitSlop.around(IconSize.xs)}
        >
          <AppIcon concept="flag" size="xs" color="textSecondary" decorative />
          <Text style={[styles.reportText, { color: colors.textSecondary }]}>Report an issue</Text>
        </Pressable>
      ) : null}

      {/* Acknowledgment — Wave A. Rendered only when the host supplies
          onAcknowledge: an explicit "I understand" gate, or a quiet
          acknowledged state once confirmed. */}
      {onAcknowledge ? (
        acknowledged ? (
          <View style={styles.acknowledgedRow}>
            <AppIcon
              concept="check"
              variant="filled"
              size="xs"
              color="successText"
              decorative
            />
            <Text style={[styles.acknowledgedText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              Risk disclosure acknowledged
            </Text>
          </View>
        ) : (
          <Pressable
            onPress={onAcknowledge}
            disabled={acknowledging === true}
            style={({ pressed }) => [
              styles.acknowledgeBtn,
              { backgroundColor: colors.brand },
              (pressed || acknowledging === true) && { opacity: 0.85 },
            ]}
            accessibilityRole="button"
            accessibilityLabel="I understand — continue"
            accessibilityState={{ disabled: acknowledging === true, busy: acknowledging === true }}
          >
            {acknowledging === true ? (
              <ActivityIndicator size="small" color={colors.textInverse} />
            ) : (
              <Text style={[styles.acknowledgeBtnText, { color: colors.textInverse }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                I understand — continue
              </Text>
            )}
          </Pressable>
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Space.sm,
    paddingTop: Space.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  title: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  risksList: {
    gap: Space.sm,
  },
  riskRow: {
    flexDirection: 'row',
    gap: Space.sm,
    alignItems: 'flex-start',
  },
  riskDot: {
    width: 5,
    height: 5,
    borderRadius: Radius.sm,
    marginTop: Space.xsSm,
  },
  riskText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    lineHeight: TypographyV2.body.lineHeight,
  },
  expandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.xs,
    minHeight: Control.row,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  pressed: {
    opacity: 0.6,
  },
  expandText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  reportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.xs,
    minHeight: Control.row,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  reportText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  acknowledgeBtn: {
    minHeight: Control.row,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.md,
    marginTop: Space.xs,
  },
  acknowledgeBtnText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  acknowledgedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.xs,
  },
  acknowledgedText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
});
