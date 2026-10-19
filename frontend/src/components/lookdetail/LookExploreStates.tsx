import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, LetterSpacing } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/**
 * Labeled soft seam — a deliberate mode-shift between the detail
 * (evaluate this one) and the explore grid (discover among many).
 * Research: a hard unbroken scroll erodes choice confidence on
 * commerce surfaces (CUHK 2026). A labeled seam is the cognitive
 * reset cue — "you are now entering browse mode." Editorial
 * microcopy reads as human curation; "Recommended for you" is
 * the AI tell. Hairline divider + generous whitespace, not a
 * heavy card or different background. Magazine section break,
 * not screen boundary.
 */
function ExploreSeamImpl() {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('looks');
  return (
    <View style={styles.exploreSeam}>
      <View style={styles.exploreSeamDivider} />
      <Text style={styles.exploreSeamLabel}>{t('explore.seam')}</Text>
    </View>
  );
}

export const ExploreSeam = React.memo(ExploreSeamImpl);

export interface ExploreFooterProps {
  loading: boolean;
  loadingMore: boolean;
  error: boolean;
  hasItems: boolean;
  hasMore: boolean;
  onRetryMore: () => void;
}

/**
 * Footer — full state machine: loading, error+retry, end state, spacer.
 */
function ExploreFooterImpl({ loading, loadingMore, error, hasItems, hasMore, onRetryMore }: ExploreFooterProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('looks');

  if (loading) {
    return (
      <View style={styles.exploreLoading}>
        <ActivityIndicator size="small" color={colors.textMuted} />
      </View>
    );
  }
  if (loadingMore) {
    return (
      <View style={styles.exploreLoading}>
        <ActivityIndicator size="small" color={colors.textMuted} />
      </View>
    );
  }
  // Pagination error — inline retry, preserves already-loaded items.
  if (error && hasItems) {
    return (
      <Pressable
        style={styles.exploreRetry}
        onPress={onRetryMore}
        accessibilityRole="button"
        accessibilityLabel={t('explore.retryMore')}
      >
        <AppIcon name="refresh-outline" size={IconSize.sm} color={colors.textSecondary} accessible={false} />
        <Text style={styles.exploreRetryText}>{t('explore.retryMoreText')}</Text>
      </Pressable>
    );
  }
  // End state — a stopping cue. Reintroducing stopping cues is a 2026 HCI
  // and regulatory recommendation for infinite scroll surfaces. This is
  // a positive brand moment, not a dead end.
  if (!hasMore && hasItems) {
    return (
      <View style={styles.exploreEnd}>
        <View style={styles.exploreEndDivider} />
        <Text style={styles.exploreEndText}>{t('endOfList')}</Text>
        <Text style={styles.exploreEndSub}>{t('endOfListSub')}</Text>
      </View>
    );
  }
  return <View style={{ height: Space.xl + Space.sm }} />;
}

export const ExploreFooter = React.memo(ExploreFooterImpl);

export interface ExploreEmptyProps {
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}

/**
 * Empty state — shown when the first page returns zero items or the initial
 * fetch failed. Distinguishes error (with retry) from truly empty.
 */
function ExploreEmptyImpl({ loading, error, onRetry }: ExploreEmptyProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('looks');

  if (loading) return null; // footer handles loading
  if (error) {
    return (
      <View style={styles.exploreEmpty}>
        <AppIcon name="cloud-offline-outline" size={IconSize.hero} color={colors.textMuted} accessible={false} />
        <Text style={styles.exploreEmptyTitle}>{t('explore.loadFailedTitle')}</Text>
        <Text style={styles.exploreEmptySub}>{t('error.subtitle')}</Text>
        <Pressable
          style={styles.exploreEmptyRetry}
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel={t('explore.retry')}
        >
          <Text style={styles.exploreEmptyRetryText}>{t('detail.tryAgain')}</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={styles.exploreEmpty}>
      <AppIcon name="search-outline" size={IconSize.hero} color="textMuted" opticalCenter accessible={false} />
      <Text style={styles.exploreEmptyTitle}>{t('explore.emptyTitle')}</Text>
      <Text style={styles.exploreEmptySub}>{t('explore.emptySub')}</Text>
    </View>
  );
}

export const ExploreEmpty = React.memo(ExploreEmptyImpl);

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // ── Explore grid loading footer ──
    exploreLoading: {
      paddingVertical: Space.xl,
      alignItems: 'center',
      justifyContent: 'center' },

    // ── Labeled soft seam (detail → explore transition) ──
    // A magazine section break: hairline divider + editorial label.
    // Not a heavy card, not a different background — just a deliberate
    // mode-shift cue. Reads as human curation, not algorithmic bleed.
    exploreSeam: {
      paddingHorizontal: Space.md,
      paddingTop: Space.xl,
      paddingBottom: Space.sm,
      gap: Space.sm },
    exploreSeamDivider: {
      height: 1,
      backgroundColor: colors.borderSubtle },
    exploreSeamLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      letterSpacing: LetterSpacing.caps,
      textTransform: 'uppercase' },

    // ── Explore empty state ──
    exploreEmpty: {
      paddingVertical: Space.xxl,
      paddingHorizontal: Space.lg,
      alignItems: 'center',
      gap: Space.sm },
    exploreEmptyTitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary },
    exploreEmptySub: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      textAlign: 'center' },
    exploreEmptyRetry: {
      marginTop: Space.xs,
      paddingHorizontal: Space.lg,
      paddingVertical: Space.sm,
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt },
    exploreEmptyRetryText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textPrimary },

    // ── Explore footer: retry + end state ──
    exploreRetry: {
      paddingVertical: Space.lg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xs },
    exploreRetryText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary },
    exploreEnd: {
      paddingVertical: Space.xl,
      alignItems: 'center',
      gap: Space.xs },
    exploreEndDivider: {
      width: 40,
      height: 2,
      backgroundColor: colors.borderSubtle,
      borderRadius: Radius.full,
      marginBottom: Space.xs },
    exploreEndText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary },
    exploreEndSub: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted } });
}
