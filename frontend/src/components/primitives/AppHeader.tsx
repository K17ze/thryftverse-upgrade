import React from 'react';
import { View, Text, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import {
  Space,
  Control,
  PressScale } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

export type AppHeaderVariant = 'default' | 'large' | 'compact';

export interface AppHeaderProps {
  title: string;
  subtitle?: string;
  leftAction?: React.ReactNode;
  rightAction?: React.ReactNode;
  variant?: AppHeaderVariant;
  onBack?: () => void;
  showBackButton?: boolean;
  backIcon?: React.ComponentProps<typeof Ionicons>['name'];
  style?: StyleProp<ViewStyle>;
  collapseProgress?: number;
}

/**
 * Unified header primitive covering standard, large-title, and compact
 * variants. Replaces the fragmented ScreenHeader and FlagshipHeader
 * implementations with a single accessible component backed by design
 * tokens.
 */
export function AppHeader({
  title,
  subtitle,
  leftAction,
  rightAction,
  variant = 'default',
  onBack,
  showBackButton = true,
  backIcon = 'chevron-back',
  style,
  collapseProgress }: AppHeaderProps) {
  const { colors } = useAppTheme();
  const isLarge = variant === 'large';

  const titleFontSize = isLarge
    ? TypographyV2.screenTitle.size
    : // Compact and default titles share the header band's 16pt role —
      // `sectionTitle` (the references' header/toolbar titles are 16-17sp
      // semibold); the collapsed variant used to dip to bodyStrong's 15pt
      // while still drawing this role's tracking.
      TypographyV2.sectionTitle.size;
  const titleFontFamily = isLarge
    ? TypographyV2.screenTitle.fontFamily
    : TypographyV2.bodyStrong.fontFamily;
  const titleLineHeight = isLarge
    ? TypographyV2.screenTitle.lineHeight
    : TypographyV2.sectionTitle.lineHeight;
  const titleLetterSpacing = isLarge
    ? TypographyV2.screenTitle.letterSpacing
    : TypographyV2.sectionTitle.letterSpacing;

  const compactTitleOpacity =
    collapseProgress == null ? 1 : Math.max(0, Math.min(1, collapseProgress));

  const renderLeft = () => {
    if (leftAction) return leftAction;
    if (showBackButton && onBack) {
      return (
        <AnimatedPressable
          style={styles.iconBtn}
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          accessibilityHint="Returns to the previous screen"
          scaleValue={PressScale.icon}
          hapticFeedback="light"
          activeOpacity={0.62}
        >
          <AppIcon name={backIcon} size="standard" color="textPrimary" decorative />
        </AnimatedPressable>
      );
    }
    return <View style={styles.iconBtnPlaceholder} />;
  };

  return (
    <View
      style={[styles.root, style]}
      accessibilityRole="header"
      accessibilityLabel={title}
    >
      <View style={styles.row}>
        {renderLeft()}

        <View style={styles.titleWrap}>
          <Text
            style={[
              styles.title,
              {
                color: colors.textPrimary,
                fontSize: titleFontSize,
                fontFamily: titleFontFamily,
                lineHeight: titleLineHeight,
                letterSpacing: titleLetterSpacing,
                opacity: compactTitleOpacity },
            ]}
            numberOfLines={1}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              style={[
                styles.subtitle,
                {
                  color: colors.textSecondary,
                  fontSize: TypographyV2.meta.size,
                  fontFamily: TypographyV2.body.fontFamily,
                  lineHeight: TypographyV2.meta.lineHeight,
                  letterSpacing: TypographyV2.meta.letterSpacing },
              ]}
              numberOfLines={1}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>

        <View style={styles.rightSlot}>
          {rightAction || <View style={styles.iconBtnPlaceholder} />}
        </View>
      </View>
    </View>
  );
}

const ICON_SIZE = Control.hit;

/**
 * The app-bar row height. No theme token names a screen header row today —
 * `SheetChrome.header.minHeight` is the sheet's own cell — so the constant is
 * named here with its evidence: the references' toolbars and header cells all
 * sit inside a 56–64dp band (Pinterest `search_toolbar_height` = 60,
 * `bottom_sheet_header_cell_height` = 60, Depop `space_56dp` nav bars, eBay's
 * measured ≈69dp bar is the tall outlier). 56 keeps the header compact and
 * consistent with the 56dp bottom tab bar.
 */
const HEADER_MIN_HEIGHT = 56;

const styles = StyleSheet.create({
  root: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    minHeight: HEADER_MIN_HEIGHT },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between' },
  iconBtn: {
    width: ICON_SIZE,
    height: ICON_SIZE,
    justifyContent: 'center',
    alignItems: 'center' },
  iconBtnPlaceholder: {
    width: ICON_SIZE,
    height: ICON_SIZE },
  titleWrap: {
    flex: 1,
    alignItems: 'center',
    marginHorizontal: Space.sm },
  title: {
    textAlign: 'center' },
  subtitle: {
    marginTop: Space.xxs,
    textAlign: 'center' },
  rightSlot: {
    minWidth: ICON_SIZE,
    alignItems: 'flex-end',
    justifyContent: 'center' } });
