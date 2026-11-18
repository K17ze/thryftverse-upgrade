import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { CHECKOUT_SELECTION_ICON_SLOT, CHECKOUT_SELECTION_ROW_MIN_HEIGHT } from './CheckoutSelectionRow';
import { formatIzeBalance, formatIzeRequirement } from '../../utils/currency';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  onezeBalance: number;
  /** Gross order total — rendered as the 1ZE amount needed. */
  neededAmount: number;
  onPress: () => void;
}

// 1ZE wallet payment option — shown alongside card payment so the user
// sees both options side by side. Tapping switches the funding source
// between 1ZE wallet and card without changing any other checkout detail.
//
// The two numbers on this row are the ones the payment decision is made from, so each is rounded in the
// direction its own promise requires: the balance is never shown as more than the wallet holds, the cost is
// never shown as less than the order needs. Both come from the money module, in the reader's grouping.
//
// Composition: this sits inside the same hairline-separated selection-row
// family as address/delivery/payment above it, so it uses their icon slot,
// row floor and separator grammar instead of drawing its own bordered box —
// an outlined card nested in the section read as a second surface.
function CheckoutOnezeOptionBase({ onezeBalance, neededAmount, onPress }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const balanceLabel = formatIzeBalance(onezeBalance);
  const neededLabel = formatIzeRequirement(neededAmount);

  return (
    <View style={styles.wrapper}>
      <Pressable
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={t('checkout.onezeOption.a11y', { balance: balanceLabel, needed: neededLabel })}
        accessibilityHint={t('checkout.onezeOption.hint')}
      >
        <View style={styles.iconSlot}>
          <AppIcon concept="wallet" size="md" color="brand" decorative />
        </View>
        <View style={styles.textCol}>
          <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('checkout.onezeWallet')}
          </Text>
          <Text style={styles.subtitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('checkout.onezeOption.subtitle', { balance: balanceLabel, needed: neededLabel })}
          </Text>
        </View>
        <AppIcon concept="chevron-right" size="xs" color="textMuted" decorative />
      </Pressable>
    </View>
  );
}

const CheckoutOnezeOption = React.memo(CheckoutOnezeOptionBase);
CheckoutOnezeOption.displayName = 'CheckoutOnezeOption';
export { CheckoutOnezeOption };

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  wrapper: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smPlus,
    paddingVertical: Space.sm,
    minHeight: CHECKOUT_SELECTION_ROW_MIN_HEIGHT,
  },
  rowPressed: {
    opacity: 0.7,
  },
  iconSlot: {
    width: CHECKOUT_SELECTION_ICON_SLOT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    flexDirection: 'column',
    gap: Space.xxs,
  },
  title: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.semibold,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    color: colors.textPrimary,
  },
  subtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight,
    fontVariant: ['tabular-nums'],
    color: colors.textMuted,
  },
});
