import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { Control, Space, Typography } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

interface Props {
  label: string;
  title: string;
  subtitle?: string;
  actionLabel: string;
  onPress?: () => void;
  errorText?: string;
  warningText?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  rightElement?: React.ReactNode;
  /** Icon name from Ionicons — displayed as a direct glyph (no decorative
   *  circle). Brand-tinted when filled, muted when empty. */
  icon?: IoniconName;
  /** Whether the row has a value selected (affects icon tint and action style) */
  isFilled?: boolean;
  testID?: string;
}

function CheckoutSelectionRowBase({
  label,
  title,
  subtitle,
  actionLabel,
  onPress,
  errorText,
  warningText,
  accessibilityLabel,
  accessibilityHint,
  rightElement,
  icon,
  isFilled = true,
  testID }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.wrapper}>
      <Pressable
        onPress={onPress ?? (() => {})}
        disabled={!onPress}
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={accessibilityLabel ?? `${label}: ${title}`}
        accessibilityHint={accessibilityHint}
        testID={testID}
      
        hitSlop={Control.glyphHitSlop}>
        <View style={styles.left}>
          {icon && (
            <View style={styles.iconSlot}>
              <AppIcon
                name={icon}
                size="md"
                color={isFilled ? 'brand' : 'textMuted'}
                decorative
              />
            </View>
          )}
          <View style={styles.textCol}>
            <Text style={[styles.title, !isFilled && styles.titleEmpty]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{title}</Text>
            {subtitle ? <Text style={styles.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{subtitle}</Text> : null}
            {warningText ? (
              <View style={styles.alertRow}>
                <AppIcon concept="warning" size="micro" color="warningText" decorative />
                <Text style={styles.warningText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{warningText}</Text>
              </View>
            ) : null}
            {errorText ? (
              <View style={styles.alertRow}>
                <AppIcon concept="error" size="micro" color="dangerText" decorative />
                <Text style={styles.errorText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{errorText}</Text>
              </View>
            ) : null}
          </View>
        </View>
        <View style={styles.right}>
          {rightElement}
          <View style={styles.actionRow}>
            <Text style={[styles.actionLabel, !isFilled && styles.actionLabelAdd]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
              {actionLabel}
            </Text>
            <AppIcon
              concept="chevron-right"
              size="xs"
              color={isFilled ? 'textMuted' : 'brand'}
              decorative
            />
          </View>
        </View>
      </Pressable>
    </View>
  );
}

const CheckoutSelectionRow = React.memo(CheckoutSelectionRowBase);
CheckoutSelectionRow.displayName = 'CheckoutSelectionRow';
export { CheckoutSelectionRow };

/**
 * Reserved geometry of the selection row, exported so CheckoutSkeleton and
 * this row draw the same box (VNT-039 pairing, wave-34 item 11). The floor
 * 56 sits above the natural height of a one-line option row (label 20 +
 * 2×md padding) so a thin row can never collapse to control-chip height;
 * two-line rows ride above it on their own content. The 22pt icon slot is
 * the indicator column's reserved width. The floor is deliberately above
 * Control.row (48): these rows carry option text, not controls.
 */
export const CHECKOUT_SELECTION_ROW_MIN_HEIGHT = 56;
export const CHECKOUT_SELECTION_ICON_SLOT = 22;

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  wrapper: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: Space.md,
    minHeight: CHECKOUT_SELECTION_ROW_MIN_HEIGHT },
  rowPressed: {
    opacity: 0.6 },
  left: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.smPlus },
  iconSlot: {
    width: CHECKOUT_SELECTION_ICON_SLOT,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Space.xs },
  textCol: {
    flex: 1,
    gap: Space.xxs },
  title: {
    // The selected value is the row's primary datum — bodyStrong keeps it one
    // step above the meta subtitle instead of the old body/body flat pair.
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary },
  titleEmpty: {
    fontFamily: Typography.family.regular,
    color: colors.textSecondary },
  subtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    lineHeight: TypographyV2.meta.lineHeight },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xs },
  warningText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.warningText },
  errorText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.dangerText },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingTop: Space.xs },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs },
  actionLabel: {
    // Trailing slot carries money as often as verbs (delivery price, "Free"),
    // so figures stay tabular against the rows above and below.
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'],
    color: colors.textPrimary },
  actionLabelAdd: {
    color: colors.brand } });
