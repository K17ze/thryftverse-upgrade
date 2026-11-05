/**
 * FeedExplanationSheet — "Why am I seeing this?" bottom sheet
 *
 * Opens when a user taps "Why am I seeing this?" on a feed item. Shows the
 * AlgorithmFeedExplanation: item thumbnail, title, ranked reasons, and a
 * descriptive confidence label (never a raw percentage) — but only when a
 * real ranked-serve utility score backs it. Composed/unpersonalised units
 * state their placement instead ("Sponsored placement" / "Suggested for
 * you", no bar), and serve-less explanations render no confidence block.
 * Actions: "See more like this", "Show less like this", "Remove this topic".
 *
 * Per AGENTS.md §11 (Truthful UI): in demo mode the sheet shows an honest
 * "Demo mode" indicator and never claims the actions affect a live feed.
 *
 * Design (per AGENTS.md §4):
 * - Uses the existing BottomSheet component (import from '../BottomSheet')
 * - Flat composition inside the sheet, hairline separators
 * - Max two non-avatar radius sizes (Radius.md for thumbnail, Radius.lg for actions)
 * - All colors via useAppTheme(), all geometry via design tokens
 *
 * Accessibility:
 * - Full accessibilityLabel / accessibilityRole / accessibilityHint
 * - Confidence label is announced as text (not a percentage)
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  Pressable } from 'react-native';
import { BottomSheet } from '../BottomSheet';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { Control, LetterSpacing, Radius, Space, Stroke, ThumbSize } from '../../theme/designTokens'
import { IconSize, type IoniconsGlyphName } from '../../theme/iconTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';

import {
  AlgorithmFeedExplanation,
  FeedExplanationReason,
  SignalSource,
  ConfidenceLabel,
  fetchFeedExplanation,
  removeTopic,
  updateTopicWeight,
  type ServedItemExplanationContext } from '../../services/algorithmTransparencyApi';

// ─── Props ───────────────────────────────────────────────────────────────────
export interface FeedExplanationSheetProps {
  /** Whether the sheet is visible. */
  visible: boolean;
  /** Called when the user dismisses the sheet. */
  onDismiss: () => void;
  /** The feed item ID to explain. */
  itemId: string | null;
  /** Real serve attribution for the item when it came from the personalised
   *  feed — the serve's reason codes and component scores replace the mock
   *  topic fallback so the sheet never shows illustrative data on a real
   *  recommendation. */
  servedContext?: ServedItemExplanationContext | null;
  /** Called when the user taps "See more like this". Receives the top reason topic. */
  onSeeMoreLikeThis?: (topic: string) => void;
  /** Called when the user taps "Show less like this". Receives the top reason topic. */
  onShowLessLikeThis?: (topic: string) => void;
  /** Called after a topic is successfully removed. */
  onTopicRemoved?: (topic: string) => void;
}

// ─── Source labels ───────────────────────────────────────────────────────────
const SOURCE_KEY: Record<SignalSource, string> = {
  explicit: 'explanation.sourceExplicit',
  implicit: 'explanation.sourceImplicit',
  inferred: 'explanation.sourceInferred' };

// ─── Confidence label translation keys ───────────────────────────────────────
const CONFIDENCE_LABEL_KEY: Record<ConfidenceLabel, string> = {
  'Strong match': 'explanation.confidenceStrong',
  'Moderate match': 'explanation.confidenceModerate',
  'Exploratory': 'explanation.confidenceExploratory' };

// ─── Confidence visual metadata ──────────────────────────────────────────────
const CONFIDENCE_META: Record<ConfidenceLabel, { barWidth: number; iconName: IoniconsGlyphName }> = {
  'Strong match': { barWidth: 0.85, iconName: 'checkmark-circle' },
  'Moderate match': { barWidth: 0.55, iconName: 'remove-circle' },
  'Exploratory': { barWidth: 0.25, iconName: 'search-outline' } };

// ─── Component ───────────────────────────────────────────────────────────────
export function FeedExplanationSheet({
  visible,
  onDismiss,
  itemId,
  servedContext,
  onSeeMoreLikeThis,
  onShowLessLikeThis,
  onTopicRemoved }: FeedExplanationSheetProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { t } = useAppTranslation('algorithm');

  const [explanation, setExplanation] = useState<AlgorithmFeedExplanation | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(false);
  const [removingTopic, setRemovingTopic] = useState<string | null>(null);

  const styles = useMemo(() => createStyles(colors), [colors]);

  // ── Fetch explanation when itemId changes ──
  useEffect(() => {
    if (!visible || !itemId) {
      setExplanation(null);
      setError(false);
      return;
    }

    let mounted = true;
    setIsLoading(true);
    setError(false);
    setExplanation(null);

    fetchFeedExplanation(itemId, servedContext)
      .then((data) => {
        if (!mounted) return;
        if (data) {
          setExplanation(data);
        } else {
          setError(true);
        }
      })
      .catch(() => {
        if (mounted) setError(true);
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [visible, itemId, servedContext]);

  // ── Handlers ──
  const topReason = useMemo(() => {
    if (!explanation || explanation.reasons.length === 0) return null;
    return explanation.reasons[0];
  }, [explanation]);

  const topReasonTopic = topReason?.topic ?? null;

  const handleSeeMore = useCallback(() => {
    if (!topReason) return;
    haptic.light();
    // G1: Wire to real API — boost the topic weight.
    if (topReason.topicId) {
      void updateTopicWeight(topReason.topicId, 'high');
    }
    onSeeMoreLikeThis?.(topReason.topic);
  }, [topReason, haptic, onSeeMoreLikeThis]);

  const handleShowLess = useCallback(() => {
    if (!topReason) return;
    haptic.light();
    // G1: Wire to real API — reduce the topic weight.
    if (topReason.topicId) {
      void updateTopicWeight(topReason.topicId, 'low');
    }
    onShowLessLikeThis?.(topReason.topic);
  }, [topReason, haptic, onShowLessLikeThis]);

  const handleRemoveTopic = useCallback(async () => {
    if (!topReasonTopic) return;
    haptic.medium();
    setRemovingTopic(topReasonTopic);
    try {
      // G1: Use the real topicId from the backend explanation, not a
      // fabricated `topic-label-...` string. Fall back to the label-based
      // ID only if the backend didn't provide a topicId (demo mode).
      const topicId = topReason?.topicId ?? `topic-label-${topReasonTopic}`;
      const ok = await removeTopic(topicId);
      if (ok) {
        onTopicRemoved?.(topReasonTopic);
        onDismiss();
      }
    } finally {
      setRemovingTopic(null);
    }
  }, [topReasonTopic, haptic, onTopicRemoved, onDismiss]);

  return (
    <BottomSheet visible={visible} onDismiss={onDismiss} snapPoint={0.62}>
      <View style={styles.container}>
        {/* ── Header ── */}
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
          {t('explanation.title')}
        </Text>

        {/* ── Demo mode indicator — bound to the loaded explanation's own
            honesty flag, not the module-level default, so a real serve never
            wears the demo badge (and mock data always does). ── */}
        {explanation?.isDemo === true && (
          <View style={[styles.demoPill, { backgroundColor: colors.surfaceAlt }]}>
            <AppIcon name="information-circle-outline" size={IconSize.xs} color={colors.textSecondary} accessible={false} />
            <Text style={styles.demoPillText}>{t('explanation.demo')}</Text>
          </View>
        )}

        {/* ── Loading ── */}
        {isLoading && (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={colors.textMuted} />
            <Text style={[styles.loadingText, { color: colors.textMuted }]}>
              {t('explanation.loading')}
            </Text>
          </View>
        )}

        {/* ── Error ── */}
        {!isLoading && error && (
          <View style={styles.errorWrap}>
            <AppIcon name="alert-circle-outline" size={IconSize.xl} color={colors.textMuted} accessible={false} />
            <Text style={[styles.errorTitle, { color: colors.textPrimary }]}>
              {t('explanation.errorTitle')}
            </Text>
            <Text style={[styles.errorSubtitle, { color: colors.textSecondary }]}>
              {t('explanation.errorSubtitle')}
            </Text>
          </View>
        )}

        {/* ── Populated ── */}
        {!isLoading && !error && explanation && (
          <View>
            {/* ── Item identity ── */}
            <View style={styles.itemRow}>
              <CachedImage
                uri={explanation.itemThumbnail}
                style={styles.itemThumb}
                contentFit="cover"
              />
              <View style={styles.itemText}>
                <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={2}>
                  {explanation.itemTitle}
                </Text>
                <Text style={[styles.itemCaption, { color: colors.textMuted }]}>
                  {t('explanation.appeared')}
                </Text>
              </View>
            </View>

            {/* ── Confidence / placement — only when a real ranked-serve
                score backs a confidence label; composed units show their
                placement label with no bar (no confidence to visualise),
                and serve-less explanations render neither. ── */}
            {explanation.confidenceLabel || explanation.placementLabel ? (
              <View style={[styles.confidenceWrap, { borderColor: colors.border }]}>
                <View style={styles.confidenceHeader}>
                  <AppIcon
                    name={
                      explanation.confidenceLabel
                        ? CONFIDENCE_META[explanation.confidenceLabel].iconName
                        : 'compass-outline'
                    }
                    size={IconSize.compact}
                    color={colors.textPrimary}
                    accessible={false}
                  />
                  <Text style={[styles.confidenceLabel, { color: colors.textPrimary }]}>
                    {explanation.confidenceLabel
                      ? t(CONFIDENCE_LABEL_KEY[explanation.confidenceLabel])
                      : explanation.placementLabel}
                  </Text>
                </View>
                {explanation.confidenceLabel ? (
                  <View style={[styles.confidenceBar, { backgroundColor: colors.border }]}>
                    <View
                      style={[
                        styles.confidenceFill,
                        {
                          width: `${Math.round(CONFIDENCE_META[explanation.confidenceLabel].barWidth * 100)}%`,
                          backgroundColor: colors.textPrimary },
                      ]}
                    />
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* ── Reasons ── */}
            <Text style={[styles.reasonsHeader, { color: colors.textMuted }]}>
              {t('explanation.reasons')}
            </Text>
            <View style={styles.reasonsList}>
              {explanation.reasons.map((reason, i) => (
                <ReasonRow
                  key={`${reason.topic}-${i}`}
                  reason={reason}
                  isLast={i === explanation.reasons.length - 1}
                  colors={colors}
                  styles={styles}
                />
              ))}
            </View>

            {/* ── Actions ── */}
            <View style={styles.actionsWrap}>
              <AnimatedPressable
                onPress={handleSeeMore}
                scaleValue={0.97}
                hapticFeedback="light"
                style={[styles.actionBtn, styles.actionPrimary, { backgroundColor: colors.brand }]}
                accessibilityRole="button"
                accessibilityLabel={t('explanation.seeMore')}
                accessibilityHint={t('explanation.seeMoreHint')}
              >
                <AppIcon name="add-circle-outline" size={IconSize.compact} color={colors.textInverse} accessible={false} />
                <Text style={[styles.actionPrimaryText, { color: colors.textInverse }]}>
                  {t('explanation.seeMore')}
                </Text>
              </AnimatedPressable>

              <AnimatedPressable
                onPress={handleShowLess}
                scaleValue={0.97}
                hapticFeedback="light"
                style={[styles.actionBtn, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
                accessibilityRole="button"
                accessibilityLabel={t('explanation.showLess')}
                accessibilityHint={t('explanation.showLessHint')}
              >
                <AppIcon name="remove-circle-outline" size={IconSize.compact} color={colors.textPrimary} accessible={false} />
                <Text style={[styles.actionSecondaryText, { color: colors.textPrimary }]}>
                  {t('explanation.showLess')}
                </Text>
              </AnimatedPressable>

              <Pressable
                style={styles.removeAction}
                onPress={handleRemoveTopic}
                disabled={removingTopic !== null}
                accessibilityRole="button"
                accessibilityLabel={t('explanation.removeTopicA11y', { topic: topReasonTopic ?? t('explanation.topicFallback') })}
                accessibilityHint={t('explanation.removeTopicHint')}
                accessibilityState={{ disabled: removingTopic !== null }}
              >
                {removingTopic !== null ? (
                  <ActivityIndicator size="small" color={colors.dangerText} />
                ) : (
                  <>
                    <AppIcon name="trash-outline" size={IconSize.sm} color={colors.dangerText} accessible={false} />
                    <Text style={[styles.removeActionText, { color: colors.dangerText }]}>
                      {t('explanation.removeTopic')}
                    </Text>
                  </>
                )}
              </Pressable>
            </View>
          </View>
        )}
      </View>
    </BottomSheet>
  );
}

// ─── Reason row ──────────────────────────────────────────────────────────────
function ReasonRow({
  reason,
  isLast,
  colors,
  styles }: {
  reason: FeedExplanationReason;
  isLast: boolean;
  colors: ReturnType<typeof useAppTheme>['colors'];
  styles: ReturnType<typeof createStyles>;
}) {
  const { t } = useAppTranslation('algorithm');
  return (
    <View
      style={[styles.reasonRow, !isLast && { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth }]}
      accessibilityRole="text"
      accessibilityLabel={t('explanation.reasonA11y', { topic: reason.topic, source: t(SOURCE_KEY[reason.source]) })}
    >
      <View style={styles.reasonMain}>
        <Text style={[styles.reasonTopic, { color: colors.textPrimary }]} numberOfLines={1}>
          {reason.topic}
        </Text>
        <Text style={[styles.reasonSource, { color: colors.textMuted }]}>
          {t(SOURCE_KEY[reason.source])}
        </Text>
      </View>
      {/* Weight contribution bar — relative, not a percentage label */}
      <View style={styles.reasonWeightBar}>
        <View
          style={[
            styles.reasonWeightFill,
            { width: `${Math.round(reason.weight * 100)}%`, backgroundColor: colors.textPrimary },
          ]}
        />
      </View>
    </View>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────
function createStyles(colors: ReturnType<typeof useAppTheme>['colors']) {
  return StyleSheet.create({
    container: {
      paddingBottom: Space.lg },

    // Header
    headerTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      marginBottom: Space.sm },

    // Demo pill
    demoPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs + 1,
      borderRadius: Radius.full,
      alignSelf: 'flex-start',
      marginBottom: Space.md },
    demoPillText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary },

    // Loading
    loadingWrap: {
      alignItems: 'center',
      paddingVertical: Space.xl },
    loadingText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      marginTop: Space.md },

    // Error
    errorWrap: {
      alignItems: 'center',
      paddingVertical: Space.xl,
      paddingHorizontal: Space.md },
    errorTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      marginTop: Space.md,
      marginBottom: Space.xs },
    errorSubtitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      lineHeight: TypographyV2.body.lineHeight,
      textAlign: 'center' },

    // Item identity
    itemRow: {
      flexDirection: 'row',
      gap: Space.md,
      marginBottom: Space.md },
    itemThumb: {
      // The published compact-row rung, named (wave-34 item 10) — the value
      // is unchanged; the memory is not re-typed here.
      width: ThumbSize.sm,
      height: ThumbSize.sm,
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt },
    itemText: {
      flex: 1,
      justifyContent: 'center' },
    itemTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing,
      lineHeight: TypographyV2.bodyStrong.lineHeight },
    itemCaption: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight,
      marginTop: Space.xxs },

    // Confidence
    confidenceWrap: {
      borderWidth: Stroke.standard,
      borderRadius: Radius.lg,
      padding: Space.md,
      marginBottom: Space.lg },
    confidenceHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xsSm,
      marginBottom: Space.sm },
    confidenceLabel: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing,
      lineHeight: TypographyV2.bodyStrong.lineHeight },
    confidenceBar: {
      height: 4,
      borderRadius: Radius.full,
      overflow: 'hidden' },
    confidenceFill: {
      height: '100%',
      borderRadius: Radius.full },

    // Reasons
    reasonsHeader: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: LetterSpacing.caps,
      lineHeight: TypographyV2.meta.lineHeight,
      textTransform: 'uppercase',
      marginBottom: Space.sm },
    reasonsList: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      marginBottom: Space.lg },
    reasonRow: {
      paddingVertical: Space.md,
      minHeight: Control.row },
    reasonMain: {
      marginBottom: Space.xs },
    reasonTopic: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      lineHeight: TypographyV2.body.lineHeight },
    reasonSource: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight,
      marginTop: Space.xxs },
    reasonWeightBar: {
      height: 3,
      borderRadius: Radius.full,
      backgroundColor: colors.border,
      overflow: 'hidden' },
    reasonWeightFill: {
      height: '100%',
      borderRadius: Radius.full },

    // Actions
    actionsWrap: {
      gap: Space.sm },
    actionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xsSm,
      height: 52,
      borderRadius: Radius.lg },
    actionPrimary: {
      // backgroundColor set inline
    },
    actionPrimaryText: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing },
    actionSecondary: {
      borderWidth: Stroke.standard },
    actionSecondaryText: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing },
    removeAction: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xs,
      paddingVertical: Space.md,
      minHeight: Control.row },
    removeActionText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing } });
}
