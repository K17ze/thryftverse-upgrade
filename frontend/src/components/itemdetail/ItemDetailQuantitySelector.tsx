import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { Control, Radius, Space, State, Stroke } from '../../theme/designTokens';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import {
  MAX_FONT_SCALE,
  TypographyV2,
  numericNumericMetaStyle,
} from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface ItemDetailQuantitySelectorProps {
  /** Currently selected quantity. Displayed clamped to 1..max. */
  quantity: number;
  /** Highest selectable quantity — the listing's availability. */
  max: number;
  /** Emits the next quantity. Never called outside 1..max. */
  onChange: (next: number) => void;
  /** Disables both steps (e.g. while a purchase is in flight). */
  disabled?: boolean;
}

/**
 * Quantity stepper for multi-quantity listings — the eBay PDP grammar:
 * a labelled "Quantity" row with a minus / value / plus control, not a free
 * text field. Unique second-hand listings never reach it; the buying section
 * gates it on availability > 1.
 *
 * Bounds are stated by the control itself: the step that cannot move is
 * `disabled` (visually at `State.disabledOpacity`, semantically through
 * `accessibilityState.disabled`) instead of silently doing nothing on press.
 * Each step is a real `Control.hit` (44pt) box, so the target is the control
 * rather than a glyph with borrowed padding. The value is a polite live
 * region so a screen reader hears the new count after a step.
 */
export function ItemDetailQuantitySelector({
  quantity,
  max,
  onChange,
  disabled = false,
}: ItemDetailQuantitySelectorProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('listing');

  // The component owns its bounds so a caller passing a stale selection (for
  // example, availability dropped after it was chosen) still sees and can
  // operate a truthful 1..max control.
  const maximum = Number.isFinite(max) ? Math.max(1, Math.floor(max)) : 1;
  const requested = Number.isFinite(quantity) ? Math.floor(quantity) : 1;
  const value = Math.min(Math.max(1, requested), maximum);
  const decrementDisabled = disabled || value <= 1;
  const incrementDisabled = disabled || value >= maximum;

  const clamp = (next: number) => Math.min(Math.max(1, next), maximum);

  return (
    <View style={styles.row}>
      <Text
        style={[styles.label, { color: colors.textPrimary }]}
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
      >
        {t('detail.quantity.label')}
      </Text>

      <View style={[styles.control, { borderColor: colors.borderInteractive }]}>
        <Pressable
          testID="item-quantity-decrement"
          onPress={() => {
            if (!decrementDisabled) onChange(clamp(value - 1));
          }}
          disabled={decrementDisabled}
          accessibilityRole="button"
          accessibilityLabel={t('detail.quantity.decreaseA11y')}
          accessibilityState={{ disabled: decrementDisabled }}
          style={({ pressed }) => [
            styles.stepButton,
            pressed && !decrementDisabled && { backgroundColor: colors.surfaceAlt },
            decrementDisabled && styles.stepButtonDisabled,
          ]}
        >
          <AppIcon
            name="remove-outline"
            size={IconSize.compact}
            colorRole={decrementDisabled ? 'disabled' : 'default'}
            decorative
          />
        </Pressable>

        <View style={[styles.valueBox, { borderColor: colors.borderSubtle }]}>
          <Text
            style={[styles.value, { color: colors.textPrimary }]}
            accessibilityLiveRegion="polite"
            accessibilityLabel={t('detail.quantity.valueA11y', { value })}
            maxFontSizeMultiplier={MAX_FONT_SCALE.content}
            numberOfLines={1}
          >
            {value}
          </Text>
        </View>

        <Pressable
          testID="item-quantity-increment"
          onPress={() => {
            if (!incrementDisabled) onChange(clamp(value + 1));
          }}
          disabled={incrementDisabled}
          accessibilityRole="button"
          accessibilityLabel={t('detail.quantity.increaseA11y')}
          accessibilityState={{ disabled: incrementDisabled }}
          style={({ pressed }) => [
            styles.stepButton,
            pressed && !incrementDisabled && { backgroundColor: colors.surfaceAlt },
            incrementDisabled && styles.stepButtonDisabled,
          ]}
        >
          <AppIcon
            name="add-outline"
            size={IconSize.compact}
            colorRole={incrementDisabled ? 'disabled' : 'default'}
            decorative
          />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    minHeight: Control.row,
  },
  label: {
    flexShrink: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
  },
  // The outlined box is a control boundary, so it takes `borderInteractive`
  // (the 3:1 role), not the decorative `border`.
  control: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'stretch',
    borderWidth: Stroke.standard,
    borderRadius: Radius.sm,
    overflow: 'hidden',
  },
  stepButton: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonDisabled: {
    opacity: State.disabledOpacity,
  },
  valueBox: {
    minWidth: Control.hit,
    minHeight: Control.hit,
    paddingHorizontal: Space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  value: {
    ...numericNumericMetaStyle,
    textAlign: 'center',
  },
});
