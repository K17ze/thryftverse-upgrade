import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily, Control, HitSlop } from '../../theme/designTokens';;
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';

import { IconSize } from '../../theme/iconTokens';

interface Props {
  onClose: () => void;
  closeAccessibilityLabel: string;
}

function CheckoutHeaderBase({ onClose, closeAccessibilityLabel }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.header}>
      <Pressable
        style={({ pressed }) => [styles.closeBtn, pressed && styles.closeBtnPressed]}
        onPress={onClose}
        hitSlop={{ top: HitSlop.around(IconSize.standard), bottom: HitSlop.around(IconSize.standard), left: 12, right: 12 }}
        accessibilityRole="button"
        accessibilityLabel={closeAccessibilityLabel}
      >
        <AppIcon concept="close" size="standard" color="textPrimary" decorative />
      </Pressable>
      <Text style={styles.headerTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.content} accessibilityRole="header">{t('checkout.title')}</Text>
      <View style={styles.headerSpacer} />
    </View>
  );
}

const CheckoutHeader = React.memo(CheckoutHeaderBase);
CheckoutHeader.displayName = 'CheckoutHeader';
export { CheckoutHeader };

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    paddingTop: 0,
  },
  closeBtn: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnPressed: {
    opacity: 0.5,
  },
  headerTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: FontFamily.semibold,
    color: colors.textPrimary,
  },
  headerSpacer: {
    width: Control.hit,
  },
});
