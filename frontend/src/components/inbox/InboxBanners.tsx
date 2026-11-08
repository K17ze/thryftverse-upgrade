import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Control, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface InboxSyncBannerProps {
  onRetry: () => Promise<void>;
}

/**
 * Slim sync banner rendered only when content is already on screen — with an
 * empty list the EmptyState carries the error + retry instead.
 */
export function InboxSyncBanner({ onRetry }: InboxSyncBannerProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  return (
    <View style={[styles.errorBanner, { backgroundColor: colors.dangerSubtle, borderBottomColor: colors.border }]}>
      <AppIcon name="alert-circle-outline" size="sm" color="dangerText" accessible={false} />
      <View style={styles.errorBannerCopy}>
        <Text style={[styles.errorBannerTitle, { color: colors.dangerText }]} accessibilityLiveRegion="polite">{t('inbox.syncError')}</Text>
        <Text style={[styles.errorBannerSub, { color: colors.textMuted }]}>{t('inbox.syncErrorSub')}</Text>
      </View>
      <AnimatedPressable
        onPress={() => void onRetry()}
        activeOpacity={0.7}
        scaleValue={0.97}
        hapticFeedback="light"
        accessibilityLabel={t('inbox.retryLoad')}
        accessibilityRole="button"
        style={styles.errorBannerRetryBtn}
      >
        <Text style={[styles.errorBannerRetry, { color: colors.brand }]}>{t('common.retry')}</Text>
      </AnimatedPressable>
    </View>
  );
}

export interface InboxListingFilterBannerProps {
  title: string;
  onShowAll: () => void;
}

export function InboxListingFilterBanner({ title, onShowAll }: InboxListingFilterBannerProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { t } = useAppTranslation('messaging');
  return (
    <View style={[styles.listingFilterBanner, { backgroundColor: colors.surfaceAlt, borderBottomColor: colors.border }]}>
      <AppIcon name="pricetag-outline" size="sm" color="brand" accessible={false} />
      <View style={styles.listingFilterCopy}>
        <Text style={[styles.listingFilterTitle, { color: colors.textPrimary }]} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[styles.listingFilterSub, { color: colors.textMuted }]}>
          {t('inbox.listingFilterSub')}
        </Text>
      </View>
      <AnimatedPressable
        onPress={() => {
          haptic.light();
          onShowAll();
        }}
        activeOpacity={0.7}
        scaleValue={0.97}
        hapticFeedback="light"
        accessibilityLabel={t('inbox.showAllConversations')}
        accessibilityHint={t('inbox.showAllConversationsHint')}
        accessibilityRole="button"
        style={styles.listingFilterShowAll}
      >
        <Text style={[styles.listingFilterShowAllText, { color: colors.brand }]}>{t('inbox.showAll')}</Text>
      </AnimatedPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  errorBannerCopy: {
    flex: 1,
    gap: Space.xs / 4,
  },
  errorBannerTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
  },
  errorBannerSub: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.regular,
  },
  errorBannerRetryBtn: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
  },
  errorBannerRetry: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
  },
  listingFilterBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  listingFilterCopy: {
    flex: 1,
    gap: Space.xs / 4,
  },
  listingFilterTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  listingFilterSub: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular,
  },
  listingFilterShowAll: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    minHeight: Control.chrome,
    justifyContent: 'center',
  },
  listingFilterShowAllText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
  },
});
