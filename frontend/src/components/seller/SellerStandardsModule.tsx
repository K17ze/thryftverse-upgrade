/**
 * SellerStandardsModule — the Gate 12 performance-program surface on the
 * Seller Hub.
 *
 * Composition (flat canvas — same grammar as SellerOrdersModule):
 *   1. Section header — shield glyph + "Standards" + the seller's real tier.
 *   2. One status line — "All program criteria met", or the single closest
 *      failing criterion phrased as the remaining gap (numbers verbatim
 *      from the endpoint; the client never recomputes or fabricates a
 *      pass). The full defect list still drives the appeal metric picker.
 *   3. Appeal — an inline form (defect, grounds, details) that posts to
 *      POST /sellers/:sellerId/standards/appeal. Shown only when the
 *      backend reports appealsAvailable.
 *
 * Null `standards` renders nothing (source failed or seller has no hub
 * data); metrics:null inside a loaded payload renders the honest
 * "no 90-day history" row — never a fabricated score.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, TextInput, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type {
  SellerStandards,
  SellerStandardsDefect,
  StandardsAppealGrounds,
  SubmitStandardsAppealInput,
} from '../../services/sellerStandardsApi';

type AppTFunction = ReturnType<typeof useAppTranslation>['t'];

export interface SellerStandardsModuleProps {
  /** Null while unfetched or after a failed load — the host renders the retry row. */
  standards: SellerStandards | null;
  isLoading?: boolean;
  isFailed?: boolean;
  formatMoney: (value: number | null | undefined) => string;
  onSubmitAppeal: (input: SubmitStandardsAppealInput) => Promise<{ appealId: string }>;
}

/** Tier names, units and direction per backend metric key. Only the wire
 *  facts (direction, format) live here as code; every word resolves through
 *  the catalogue so the hub reads in the reader's language like every other
 *  surface it sits beside. */
const TIER_LABEL_KEY: Record<SellerStandards['tier'], string> = {
  standard: 'sellerHub.standards.tierStandard',
  performer: 'sellerHub.standards.tierPerformer',
  top_performer: 'sellerHub.standards.tierTopPerformer',
};

interface MetricMeta {
  /** Catalogue key for the metric's display label. */
  labelKey: string;
  /** 'up' = more-is-better (gap counts up to the threshold); 'down' = less-is-better. */
  direction: 'up' | 'down';
  /** Catalogue key for the single-gap line's noun fragment, e.g. "lifetime orders". */
  gapNounKey: string;
  format: (value: number, formatMoney: SellerStandardsModuleProps['formatMoney']) => string;
}

/** Display labels + units for the backend's verbatim defect metric keys. */
const DEFECT_METRIC_META: Record<string, MetricMeta> = {
  ordersShipped: {
    labelKey: 'sellerHub.standards.metricLifetimeOrders',
    direction: 'up',
    gapNounKey: 'sellerHub.standards.gapNounLifetimeOrders',
    format: (v) => String(Math.round(v)),
  },
  ordersInWindow: {
    labelKey: 'sellerHub.standards.metricOrders90d',
    direction: 'up',
    gapNounKey: 'sellerHub.standards.gapNounOrders90d',
    format: (v) => String(Math.round(v)),
  },
  salesVolume: {
    labelKey: 'sellerHub.standards.metricSales90d',
    direction: 'up',
    gapNounKey: 'sellerHub.standards.gapNounSales90d',
    format: (v, formatMoney) => formatMoney(v),
  },
  averageShipTimeDays: {
    labelKey: 'sellerHub.standards.metricShipTime',
    direction: 'down',
    gapNounKey: 'sellerHub.standards.gapNounShipTime',
    format: (v) => `${v.toFixed(1)}d`,
  },
  cancellationRate: {
    labelKey: 'sellerHub.standards.metricCancellation',
    direction: 'down',
    gapNounKey: 'sellerHub.standards.gapNounCancellation',
    format: (v) => `${v.toFixed(1)}%`,
  },
  returnCaseRate: {
    labelKey: 'sellerHub.standards.metricReturnRate',
    direction: 'down',
    gapNounKey: 'sellerHub.standards.gapNounReturnRate',
    format: (v) => `${v.toFixed(1)}%`,
  },
};

const APPEAL_GROUNDS: { key: StandardsAppealGrounds; labelKey: string }[] = [
  { key: 'factual_error', labelKey: 'sellerHub.standards.groundFactualError' },
  { key: 'carrier_delay', labelKey: 'sellerHub.standards.groundCarrierDelay' },
  { key: 'system_error', labelKey: 'sellerHub.standards.groundSystemError' },
  { key: 'mitigating_circumstance', labelKey: 'sellerHub.standards.groundMitigating' },
];

function defectMeta(metric: string): MetricMeta {
  return DEFECT_METRIC_META[metric] ?? {
    // An unknown metric from a future backend still names itself verbatim —
    // the same rule the module has always followed for unrecognised tokens.
    labelKey: metric,
    direction: 'up',
    gapNounKey: metric.toLowerCase(),
    format: (v) => String(v),
  };
}

/**
 * The defect nearest to passing — smallest gap relative to its threshold.
 * Purely a display ordering over verbatim endpoint numbers; pass/fail is
 * never recomputed.
 */
function closestDefect(defects: SellerStandardsDefect[]): SellerStandardsDefect {
  let best = defects[0];
  let bestRatio = Infinity;
  for (const defect of defects) {
    const denom = Math.abs(defect.threshold) > 0 ? Math.abs(defect.threshold) : 1;
    const ratio = Math.abs(defect.gap) / denom;
    if (ratio < bestRatio) {
      bestRatio = ratio;
      best = defect;
    }
  }
  return best;
}

/** "19 more lifetime orders" · "Avg ship time 3.2d — 2.0d max" */
function gapPhrase(
  defect: SellerStandardsDefect,
  formatMoney: SellerStandardsModuleProps['formatMoney'],
  t: AppTFunction,
): string {
  const meta = defectMeta(defect.metric);
  if (meta.direction === 'up') {
    return t('sellerHub.standards.gapMore', {
      amount: meta.format(defect.gap, formatMoney),
      noun: t(meta.gapNounKey),
    });
  }
  return t('sellerHub.standards.gapDownward', {
    label: t(meta.labelKey),
    actual: meta.format(defect.actual, formatMoney),
    threshold: meta.format(defect.threshold, formatMoney),
  });
}

export const SellerStandardsModule: React.FC<SellerStandardsModuleProps> = ({
  standards,
  isLoading = false,
  isFailed = false,
  formatMoney,
  onSubmitAppeal,
}) => {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const haptic = useHaptic();
  const { t } = useAppTranslation('myProfile');

  const [appealOpen, setAppealOpen] = useState(false);
  const [appealMetric, setAppealMetric] = useState<string | null>(null);
  const [appealGrounds, setAppealGrounds] = useState<StandardsAppealGrounds>('factual_error');
  const [appealDetails, setAppealDetails] = useState('');
  const [appealSubmitting, setAppealSubmitting] = useState(false);
  const [appealResult, setAppealResult] = useState<'submitted' | 'error' | null>(null);

  if (isLoading) {
    return (
      <View style={styles.container}>
        <View style={styles.headerRow}>
          <Text style={styles.sectionTitle}>{t('sellerHub.standards.title')}</Text>
        </View>
        <View style={styles.skeletonBlock}>
          <View style={[styles.skeletonLine, { width: '55%' }]} />
          <View style={[styles.skeletonLine, { width: '80%' }]} />
        </View>
      </View>
    );
  }

  if (!standards || isFailed) return null;

  const { metrics, tier, defects, appealsAvailable } = standards;
  const selectedMetric = appealMetric ?? defects[0]?.metric ?? null;
  // Defects only exist while qualification fails — the next rung up.
  const nextTierLabel = t(tier === 'standard' ? 'sellerHub.standards.tierPerformer' : 'sellerHub.standards.tierTopPerformer');
  const detailsReady = appealDetails.trim().length > 0;

  const handleSubmit = async () => {
    if (!selectedMetric || !detailsReady || appealSubmitting) return;
    setAppealSubmitting(true);
    setAppealResult(null);
    try {
      await onSubmitAppeal({
        defectMetric: selectedMetric,
        grounds: appealGrounds,
        details: appealDetails.trim(),
      });
      haptic.success();
      setAppealResult('submitted');
      setAppealOpen(false);
      setAppealDetails('');
    } catch {
      haptic.error();
      setAppealResult('error');
    } finally {
      setAppealSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* ── Section header — title + real tier ── */}
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>{t('sellerHub.standards.title')}</Text>
        <Text style={[styles.tierLabel, { color: tier === 'standard' ? colors.textSecondary : colors.brand }]}>
          {t(TIER_LABEL_KEY[tier])}
        </Text>
      </View>

      {/* ── One status line — level reads in the header; here only the
             closest remaining gap (or the honest all-clear). ── */}
      {!metrics ? (
        <Text style={styles.statusLine}>{t('sellerHub.standards.noShippedOrders')}</Text>
      ) : defects.length === 0 ? (
        <Text style={styles.statusLine}>{t('sellerHub.standards.allCriteriaMet')}</Text>
      ) : (
        <Text style={styles.statusLine}>
          {defects.length > 1
            ? t('sellerHub.standards.gapsPlural', {
                count: defects.length,
                tier: nextTierLabel,
                gap: gapPhrase(closestDefect(defects), formatMoney, t),
              })
            : t('sellerHub.standards.gapSingular', {
                gap: gapPhrase(closestDefect(defects), formatMoney, t),
                tier: nextTierLabel,
              })}
        </Text>
      )}

      {/* ── Appeal entry point + submitted/error states ── */}
      {appealResult === 'submitted' ? (
        <Text style={styles.appealDone}>{t('sellerHub.standards.appealSubmitted')}</Text>
      ) : null}
      {appealResult === 'error' && !appealOpen ? (
        <Text style={[styles.appealDone, { color: colors.dangerText }]}>
          {t('sellerHub.standards.appealFailed')}
        </Text>
      ) : null}

      {appealsAvailable && appealResult !== 'submitted' ? (
        appealOpen ? (
          <View style={styles.appealForm}>
            {defects.length > 1 ? (
              <View style={styles.optionList}>
                {defects.map((defect) => (
                  <AnimatedPressable
                    key={defect.metric}
                    onPress={() => setAppealMetric(defect.metric)}
                    activeOpacity={0.7}
                    scaleValue={0.985}
                    hapticFeedback="selection"
                    accessibilityRole="button"
                    accessibilityLabel={t('sellerHub.standards.appealMetricA11y', { metric: t(defectMeta(defect.metric).labelKey) })}
                    style={styles.optionRow}
                  >
                    <Text
                      style={[
                        styles.optionText,
                        { color: selectedMetric === defect.metric ? colors.brand : colors.textSecondary },
                      ]}
                    >
                      {t(defectMeta(defect.metric).labelKey)}
                    </Text>
                    {selectedMetric === defect.metric ? (
                      <AppIcon concept="check" size={IconSize.xs} color="brand" accessible={false} />
                    ) : null}
                  </AnimatedPressable>
                ))}
              </View>
            ) : null}

            <View style={styles.optionList}>
              {APPEAL_GROUNDS.map((ground) => (
                <AnimatedPressable
                  key={ground.key}
                  onPress={() => setAppealGrounds(ground.key)}
                  activeOpacity={0.7}
                  scaleValue={0.985}
                  hapticFeedback="selection"
                  accessibilityRole="button"
                  accessibilityLabel={t('sellerHub.standards.groundsA11y', { ground: t(ground.labelKey) })}
                  style={styles.optionRow}
                >
                  <Text
                    style={[
                      styles.optionText,
                      { color: appealGrounds === ground.key ? colors.brand : colors.textSecondary },
                    ]}
                  >
                    {t(ground.labelKey)}
                  </Text>
                  {appealGrounds === ground.key ? (
                    <AppIcon concept="check" size={IconSize.xs} color="brand" accessible={false} />
                  ) : null}
                </AnimatedPressable>
              ))}
            </View>

            <TextInput
              value={appealDetails}
              onChangeText={setAppealDetails}
              placeholder={t('sellerHub.standards.detailsPlaceholder')}
              placeholderTextColor={colors.textMuted}
              multiline
              maxLength={2000}
              style={[styles.detailsInput, { color: colors.textPrimary, borderColor: colors.borderSubtle }]}
              accessibilityLabel={t('sellerHub.standards.detailsA11y')}
            />

            {appealResult === 'error' ? (
              <Text style={[styles.appealDone, { color: colors.dangerText }]}>
                {t('sellerHub.standards.appealFailed')}
              </Text>
            ) : null}

            <View style={styles.appealActions}>
              <AnimatedPressable
                onPress={() => {
                  setAppealOpen(false);
                  setAppealResult(null);
                }}
                activeOpacity={0.7}
                scaleValue={0.98}
                accessibilityRole="button"
                accessibilityLabel={t('sellerHub.standards.cancelA11y')}
                style={styles.appealActionHit}
              >
                <Text style={[styles.appealActionText, { color: colors.textSecondary }]}>{t('sellerHub.standards.cancel')}</Text>
              </AnimatedPressable>
              <AnimatedPressable
                onPress={() => void handleSubmit()}
                activeOpacity={0.7}
                scaleValue={0.98}
                hapticFeedback="medium"
                accessibilityRole="button"
                accessibilityLabel={t('sellerHub.standards.submitA11y')}
                accessibilityState={{ disabled: !detailsReady || appealSubmitting }}
                style={styles.appealActionHit}
              >
                <Text
                  style={[
                    styles.appealActionText,
                    { color: detailsReady && !appealSubmitting ? colors.brand : colors.textMuted },
                  ]}
                >
                  {appealSubmitting ? t('sellerHub.standards.submitting') : t('sellerHub.standards.submit')}
                </Text>
              </AnimatedPressable>
            </View>
          </View>
        ) : (
          <AnimatedPressable
            onPress={() => {
              setAppealMetric(defects[0]?.metric ?? null);
              setAppealResult(null);
              setAppealOpen(true);
            }}
            activeOpacity={0.7}
            scaleValue={0.985}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('sellerHub.standards.appealDefect')}
            style={styles.appealRow}
          >
            <AppIcon concept="flag" size={IconSize.xs} color="textSecondary" accessible={false} />
            <Text style={[styles.appealRowText, { color: colors.textSecondary }]}>{t('sellerHub.standards.appealDefect')}</Text>
            <AppIcon concept="forward" size={IconSize.xs} color="textMuted" accessible={false} />
          </AnimatedPressable>
        )
      ) : null}
    </View>
  );
};

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      marginTop: Space.lg,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Space.md,
      marginBottom: Space.xs,
    },
    sectionTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      fontFamily: FontFamily.bold,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary,
    },
    tierLabel: {
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.semibold,
    },
    statusLine: {
      paddingHorizontal: Space.md,
      marginTop: Space.xxs,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      fontVariant: ['tabular-nums'],
      color: colors.textMuted,
    },
    appealRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      marginHorizontal: Space.md,
      marginTop: Space.xs,
      paddingVertical: Space.sm,
      minHeight: Control.row,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    appealRowText: {
      flex: 1,
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.medium,
    },
    appealForm: {
      paddingHorizontal: Space.md,
      marginTop: Space.sm,
      gap: Space.sm,
    },
    optionList: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle,
    },
    optionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.sm,
      minHeight: Control.row,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    optionText: {
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.medium,
    },
    detailsInput: {
      minHeight: 72,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: Radius.md,
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.sm,
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.regular,
      textAlignVertical: 'top',
    },
    appealActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: Space.lg,
    },
    appealActionHit: {
      minHeight: Control.row,
      justifyContent: 'center',
    },
    appealActionText: {
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.semibold,
    },
    appealDone: {
      paddingHorizontal: Space.md,
      marginTop: Space.sm,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
    },
    skeletonBlock: {
      paddingHorizontal: Space.md,
      gap: Space.sm,
      paddingVertical: Space.xs,
    },
    skeletonLine: {
      height: 10,
      borderRadius: Radius.sm,
      backgroundColor: colors.surfaceAlt,
    },
  });
}
