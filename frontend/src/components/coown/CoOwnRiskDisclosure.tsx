import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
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

type Translate = ReturnType<typeof useAppTranslation>['t'];

/** What the reader is asked to accept when the issuer has published nothing.
 *  This is the one surface where agreement is the action, so the wording has
 *  to be the reader's own language rather than a constant in a module. */
function defaultRisks(t: Translate): string[] {
  return [
    t('riskDisclosure.defaults.market'),
    t('riskDisclosure.defaults.liquidity'),
    t('riskDisclosure.defaults.ownership'),
    t('riskDisclosure.defaults.buyout'),
    t('riskDisclosure.defaults.fees'),
  ];
}

/** The category prefix is ours. The detail is the issuer's published risk text
 *  and is never rewritten. */
function structuredRisks(t: Translate, disclosures: CoOwnRiskDisclosures): string[] {
  const published: Array<[string, string | null | undefined]> = [
    ['market', disclosures.marketRisk],
    ['liquidity', disclosures.liquidityRisk],
    ['custody', disclosures.custodyRisk],
    ['regulatory', disclosures.regulatoryRisk],
    ['counterparty', disclosures.counterpartyRisk],
    ['other', disclosures.otherRisks],
  ];
  return published
    .filter((entry): entry is [string, string] => Boolean(entry[1]))
    .map(([id, detail]) => t('riskDisclosure.structuredRow', {
      category: t(`riskDisclosure.category.${id}`),
      detail,
    }));
}

const PREVIEW_COUNT = 2;

/** Builds the risk list from structured disclosures, falling back to
 * the catalogue defaults when the backend hasn't published any. */
function buildRisks(t: Translate, disclosures: CoOwnRiskDisclosures | null | undefined): string[] {
  if (!disclosures) return defaultRisks(t);
  const structured = structuredRisks(t, disclosures);
  return structured.length > 0 ? structured : defaultRisks(t);
}

export function CoOwnRiskDisclosure({ disclosures, risks, onReportIssue, acknowledged, onAcknowledge, acknowledging }: CoOwnRiskDisclosureProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();
  const [expanded, setExpanded] = useState(false);

  const resolvedRisks = risks ?? buildRisks(t, disclosures);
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
          {t('riskDisclosure.title', { count: resolvedRisks.length })}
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
          accessibilityLabel={expanded
            ? t('riskDisclosure.hideA11y')
            : t('riskDisclosure.viewAllA11y', { count: resolvedRisks.length })}
          accessibilityRole="button"
          hitSlop={HitSlop.around(IconSize.xs)}
        >
          <Text style={[styles.expandText, { color: colors.textSecondary }]}>
            {expanded ? t('riskDisclosure.showFewer') : t('riskDisclosure.viewAll')}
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
          accessibilityLabel={t('riskDisclosure.reportA11y')}
          hitSlop={HitSlop.around(IconSize.xs)}
        >
          <AppIcon concept="flag" size="xs" color="textSecondary" decorative />
          <Text style={[styles.reportText, { color: colors.textSecondary }]}>{t('riskDisclosure.report')}</Text>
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
              {t('riskDisclosure.acknowledged')}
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
            accessibilityLabel={t('riskDisclosure.acknowledge')}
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
