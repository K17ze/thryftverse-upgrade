/**
 * Chrome elements for the MediaBrowser sheet: the sheet header (title +
 * close), the limited-access banner, and the bottom confirm bar.
 *
 * Extracted from MediaBrowserSheet — pure extraction, no behavior change.
 */
import React from 'react';
import { View, Text } from 'react-native';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { AppIcon } from '../../../components/common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { HitSlop } from '../../../theme/designTokens';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { MediaBrowserStyles } from './mediaBrowserStyles';

// ── SheetHeader — title + close button ──────────────────────────────

interface SheetHeaderProps {
  title: string;
  onClose: () => void;
  colors: ThemeColors;
  styles: MediaBrowserStyles;
}

export function SheetHeader({ title, onClose, colors, styles }: SheetHeaderProps) {
  const { t } = useAppTranslation('creator');
  return (
    <View style={styles.header}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
      <AnimatedPressable
        onPress={onClose}
        style={styles.closeBtn}
        accessibilityLabel={t('mediaBrowser.closeA11y')}
        accessibilityHint={t('mediaBrowser.closeHint')}
        hitSlop={HitSlop.around(IconSize.lg)}
      >
        <AppIcon name="close" size={IconSize.lg} color="textSecondary" opticalCenter={true} accessible={false} />
      </AnimatedPressable>
    </View>
  );
}

// ── LimitedAccessBanner — iOS 14+ / Android 14+ selected-photos ─────

interface LimitedAccessBannerProps {
  onPress: () => void;
  colors: ThemeColors;
  styles: MediaBrowserStyles;
}

export function LimitedAccessBanner({ onPress, colors, styles }: LimitedAccessBannerProps) {
  const { t } = useAppTranslation('creator');
  return (
    <AnimatedPressable
      style={[styles.limitedBanner, { backgroundColor: colors.surfaceAlt }]}
      onPress={onPress}
      accessibilityLabel={t('mediaBrowser.limitedA11y')}
      accessibilityHint={t('mediaBrowser.limitedHint')}
      accessibilityRole="button"
    >
      <AppIcon name="images-outline" size={IconSize.sm} color="textSecondary" opticalCenter={true} accessible={false} />
      <Text style={[styles.limitedBannerText, { color: colors.textSecondary }]}>
        {t('mediaBrowser.limitedLabel')}
      </Text>
      <AppIcon name="forward" size={IconSize.xs} color="textMuted" opticalCenter={true} accessible={false} />
    </AnimatedPressable>
  );
}

// ── ConfirmBottomBar — "Next (N)" full-width confirm button ─────────

interface ConfirmBottomBarProps {
  selectedCount: number;
  onConfirm: () => void;
  colors: ThemeColors;
  styles: MediaBrowserStyles;
}

export function ConfirmBottomBar({
  selectedCount,
  onConfirm,
  colors,
  styles }: ConfirmBottomBarProps) {
  const { t } = useAppTranslation('creator');
  return (
    <View style={[styles.bottomBar, { borderTopColor: colors.border }]}>
      <AnimatedPressable
        onPress={onConfirm}
        disabled={selectedCount === 0}
        style={[
          styles.confirmBtn,
          {
            backgroundColor: selectedCount > 0 ? colors.brand : colors.surfaceAlt },
        ]}
        accessibilityLabel={
          selectedCount > 0
            ? t('mediaBrowser.nextA11y', { count: selectedCount })
            : t('mediaBrowser.nextEmptyA11y')
        }
        accessibilityHint={t('mediaBrowser.nextHint')}
        accessibilityRole="button"
        accessibilityState={{ disabled: selectedCount === 0 }}
      >
        <Text
          style={[
            styles.confirmBtnText,
            {
              color: selectedCount > 0 ? colors.textInverse : colors.textMuted },
          ]}
        >
          {selectedCount > 0 ? t('mediaBrowser.nextCount', { count: selectedCount }) : t('mediaBrowser.next')}
        </Text>
        <AppIcon
          name="forward"
          size={IconSize.sm}
          color={selectedCount > 0 ? 'textInverse' : 'textMuted'}
          opticalCenter={true}
          accessible={false}
        />
      </AnimatedPressable>
    </View>
  );
}
