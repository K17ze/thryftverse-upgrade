import React from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import { Motion } from '../../theme/motionTokens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../common/AppIcon';
import type { IoniconsGlyphName } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, LetterSpacing, Radius, Space, State, Stroke, ThumbSize } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { formatFullCount } from '../../utils/numberFormat';
import { formatRatePercent, percentNumberToRatio } from '../../utils/currency';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { BottomSheet } from '../BottomSheet';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { POSITION_STATUS_KEYS, type CoOwnAssetMarketStatus } from './marketSessionState';

export interface CoOwnPositionAction {
  label: string;
  onPress: () => void;
  icon?: IoniconsGlyphName;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
}

export interface CoOwnPositionActionSheetProps {
  visible: boolean;
  onClose: () => void;
  imageUri?: string | null;
  title: string;
  unitsOwned: number;
  ownershipPct: number | null;
  currentValueLabel: string;
  status: CoOwnAssetMarketStatus | null;
  actions: CoOwnPositionAction[];
}

export function CoOwnPositionActionSheet({
  visible,
  onClose,
  imageUri,
  title,
  unitsOwned,
  ownershipPct,
  currentValueLabel,
  status,
  actions,
}: CoOwnPositionActionSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const insets = useSafeAreaInsets();
  // The state word is resolved here, in the component that renders it, from the
  // shared market-state vocabulary. PortfolioScreen used to pass an English
  // string built by a formatter, so the sheet could never say "Pausado".
  const statusLabel = status ? t(POSITION_STATUS_KEYS[status]) : null;
  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.7} scrollable={false}>
      <View accessibilityViewIsModal onAccessibilityEscape={onClose} style={[styles.content, { paddingBottom: insets.bottom + Space.md }]}>

        <View style={{ alignItems: 'flex-end' }}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common:buttons.close')}
            style={({ pressed }) => ({ minWidth: 44, minHeight: Control.hit, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.65 : 1 })}
            hitSlop={Control.glyphHitSlop}>
            <AppIcon concept="close" size="lg" color="textPrimary" decorative />
          </Pressable>
        </View>
        <View style={styles.header}>
          <View style={styles.identityRow}>
            <View style={[styles.imageWrap, { backgroundColor: colors.surfaceAlt }]}>
              {imageUri ? (
                <CachedImage uri={imageUri} style={styles.image} contentFit="cover" transition={Motion.transitions.mediaLoad.duration} />
              ) : (
                <View style={styles.imageFallback}>
                  <AppIcon concept="image" size="standard" color="textMuted" decorative />
                </View>
              )}
            </View>
            <View style={styles.identity}>
              <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2}>{title}</Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                {formatFullCount(unitsOwned)} units{ownershipPct != null ? ` · ${formatRatePercent(percentNumberToRatio(ownershipPct), 2)} ownership` : ''}{statusLabel ? ` · ${statusLabel}` : ''}
              </Text>
              <Text style={[styles.value, { color: colors.textPrimary }]}>{currentValueLabel}</Text>
            </View>
          </View>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} style={styles.actionsScroll}>
          <View style={styles.actionsWrap}>
            {actions.map((action, i) => {
              const isPrimary = action.variant === 'primary';
              const isDanger = action.variant === 'danger';
              const bgColor = isPrimary ? colors.brand : isDanger ? colors.danger : colors.background;
              const textColor = isPrimary || isDanger ? colors.background : colors.textPrimary;
              const borderColor = isPrimary || isDanger ? bgColor : colors.border;

              return (
                <AnimatedPressable
                  key={`${action.label}-${i}`}
                  onPress={() => { action.onPress(); onClose(); }}
                  disabled={action.disabled}
                  scaleValue={0.98}
                  hapticFeedback="light"
                  style={[
                    styles.actionBtn,
                    { backgroundColor: bgColor, borderColor, opacity: action.disabled ? State.disabledOpacity : 1 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={action.label}
                  accessibilityState={{ disabled: action.disabled ?? false }}
                >
                  {action.icon ? (
                    <AppIcon name={action.icon} size="compact" color={textColor} decorative />
                  ) : null}
                  <Text style={[styles.actionText, { color: textColor }]}>{action.label}</Text>
                </AnimatedPressable>
              );
            })}
          </View>
        </ScrollView>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Space.md,
  },
  header: {
    marginBottom: Space.md,
  },
  identityRow: {
    flexDirection: 'row',
    gap: Space.md,
  },
  imageWrap: {
    width: ThumbSize.sm,
    height: ThumbSize.sm,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  image: {
    width: ThumbSize.sm,
    height: ThumbSize.sm,
  },
  imageFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identity: {
    flex: 1,
    gap: Space.xxsXs,
  },
  title: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
  },
  subtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  value: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    fontVariant: ['tabular-nums'],
    marginTop: Space.xxs,
  },
  actionsScroll: {
    maxHeight: 300,
  },
  actionsWrap: {
    gap: Space.sm,
    paddingBottom: Space.sm,
  },
  actionBtn: {
    minHeight: Control.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.smPlus,
    paddingHorizontal: Space.md,
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard,
  },
  actionText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
});
