import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily, Stroke, Control } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { haptics } from '../../utils/haptics';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  message: string;
  /** Support correlation id of the request that failed — rendered as a
   *  restrained reference line only when present (fail-closed: null hides
   *  it; a reference is evidence, never decoration). */
  correlationId?: string | null;
  /** Renders the inline retry button — shown when the stage is
   *  payment_failed so the user can resubmit without editing details. */
  showRetry: boolean;
  onRetry: () => void;
  /** Action label — 'Buy again' when the previous terminal failure
   *  released the order and retrying it cannot succeed. */
  retryLabel?: string;
}

const CheckoutOrderErrorBase = React.forwardRef<Text, Props>(function CheckoutOrderErrorBase({ message, correlationId, showRetry, onRetry, retryLabel }, ref) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const resolvedRetryLabel = retryLabel ?? t('checkout.retryPayment');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.orderErrorContainer}>
      <View style={styles.orderErrorCopy}>
        {/* The ref lands on the message leaf — focusing the container with
            `accessible` would group the retry button into the error text and
            hide it from screen readers. */}
        <Text ref={ref} style={styles.orderErrorText} accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{message}</Text>
        {correlationId ? (
          <Text style={styles.referenceLine} maxFontSizeMultiplier={MAX_FONT_SCALE.content} selectable>
            Reference {correlationId}
          </Text>
        ) : null}
      </View>
      {showRetry && (
        <Pressable
          style={({ pressed }) => [styles.retryBtn, pressed && { opacity: 0.7 }]}
          onPress={() => { haptics.tap(); onRetry(); }}
          accessibilityRole="button"
          accessibilityLabel={resolvedRetryLabel}
        >
          <Text style={styles.retryBtnText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{resolvedRetryLabel}</Text>
        </Pressable>
      )}
    </View>
  );
});

const CheckoutOrderError = React.memo(CheckoutOrderErrorBase);
CheckoutOrderError.displayName = 'CheckoutOrderError';
export { CheckoutOrderError };

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  orderErrorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginTop: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    // A failed payment is a status surface, not floating red text — the
    // dangerSubtle well gives the message containment the rest of the
    // checkout's notice grammar already uses.
    borderRadius: RadiusRoleValue.mediaThumbnail,
    borderWidth: Stroke.hairline,
    borderColor: colors.dangerBorder,
    backgroundColor: colors.dangerSubtle,
  },
  orderErrorCopy: {
    flex: 1,
  },
  orderErrorText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.medium,
    fontVariant: ['tabular-nums'],
    color: colors.dangerText,
  },
  // Support reference — the same muted, tabular "monospace-feel" grammar
  // OrderLedgerRow's order number uses. One quiet line under the message;
  // no new chrome on a surface that is already a status notice.
  referenceLine: {
    marginTop: Space.xs,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  retryBtn: {
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.xs + 1,
    borderRadius: RadiusRoleValue.compactControl,
    borderWidth: Stroke.standard,
    minHeight: Control.chromeCompact,
    justifyContent: 'center',
    flexShrink: 0,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  retryBtnText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    color: colors.textPrimary,
  },
});
