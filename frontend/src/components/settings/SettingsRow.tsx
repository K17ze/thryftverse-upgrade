import React, { useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, type TextStyle } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Control, FontFamily, PressScale } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { PremiumToggle } from '../PremiumToggle';
import { AppIcon } from '../common/AppIcon';
import { AppGlyph, type AppGlyphName } from '../common/AppGlyph';
import { IconSize } from '../../theme/iconTokens';

// One leading-icon slot, one optical band. This region asks for its row glyphs at
// IconSize.lg: 130 call sites do, and 28pt is the frame the slot below is built
// for. The authored-glyph branch used IconSize.md instead — a second optical band
// inside the same primitive, measured 2026-11-13 at 20 call sites against 130, in
// four files where the two branches sit in the same section and, in
// SettingsExperienceSection, in adjacent rows asking for the same idea in two
// families (`theme-palette` at 20pt beside `color-palette-outline` at 24pt). AGENTS.md
// §4 allows one family and one optical band per region, so the slot now asks for
// one size and the deviation is gone from the shared primitive.
//
// What is still open, and deliberately not answered from a comment: which family
// the settings region should draw (the licensed coolicons set here, or the borrowed
// font the region already uses 130 times), and what line weight an authored glyph
// needs beside a font glyph. The creator department solved that second question for
// its own rails with `IONICONS_MATCH_STROKE`; `AppGlyph` publishes no `strokeWidth`
// prop, so the app cannot express an authored-glyph weight correction at all today.
// Both are rendered-weight decisions for a device. The measurement, the four files
// and the row-by-row list are in the wave-29 audit
// (.flagship/scripts/settings-row-icon-branch.cjs).
const ICON_SLOT_SIZE = IconSize.lg;

/**
 * The row's own geometry, declared once so the thing that stands in for this row
 * while its data loads is derived from the row instead of restating it by hand.
 * Nothing here changes what a live row draws — every value is the one the styles
 * below have been using. The reason it is exported is measured, not stylistic:
 * `SettingsListSkeleton` — the placeholder on SettingsScreen, PaymentsScreen,
 * BlockedUsersScreen and RestrictedAccountsScreen — wrote its own row and got the
 * geometry wrong in four ways at once (measured 2026-11-19, before this change): a
 * 44pt round blob where this row reserves a 28×28 slot for a 24pt glyph, bars at
 * font *sizes* (15, 12) rather than the line boxes the text occupies (21, 18), a
 * 12pt gap where the row uses 8, and a 18pt circle where a value sits. Its rows
 * measured 68pt against a live row of 52pt with no subtitle or 64pt with one, and
 * every title started 20pt further right until the data arrived — the
 * loading-to-final geometry shift AGENTS.md §4 asks to measure and §14 asks a
 * skeleton to avoid. Read the row here and the placeholder cannot drift.
 */
export const SETTINGS_ROW_LAYOUT = {
  paddingHorizontal: Space.md,
  paddingVertical: Space.smMd,
  minHeight: Control.row,
  gap: Space.sm,
  /** The slot the leading glyph is centred in. It is not the glyph's size. */
  iconSlot: 28,
  glyphSize: ICON_SLOT_SIZE,
  textGap: Space.xs / 4,
  titleRole: TypographyV2.bodyStrong,
  subtitleRole: TypographyV2.captionElevated,
  valueRole: TypographyV2.body,
} as const;

export interface SettingsRowProps {
  title: string;
  subtitle?: string;
  value?: string;
  icon?: string;
  glyph?: AppGlyphName;
  iconColor?: string;
  danger?: boolean;
  disabled?: boolean;
  /** When true, the row is syncing to the server: a small spinner is shown
   *  next to the toggle and the toggle is non-interactive. */
  syncing?: boolean;
  onPress?: () => void;
  toggleValue?: boolean;
  onToggle?: (v: boolean) => void;
  isFirst?: boolean;
  isLast?: boolean;
  children?: React.ReactNode;
  /** Explicit accessibility labels. Defaults to the row title. */
  accessibilityLabel?: string;
  /** Accessibility hint describing the action. */
  accessibilityHint?: string;
  /** Optional style override for the title text. */
  titleStyle?: TextStyle;
}

export function SettingsRow({
  title,
  subtitle,
  value,
  icon,
  glyph,
  iconColor,
  danger,
  disabled,
  syncing,
  onPress,
  toggleValue,
  onToggle,
  isFirst,
  isLast,
  children,
  accessibilityLabel,
  accessibilityHint,
  titleStyle }: SettingsRowProps) {
  const { colors } = useAppTheme();
  const [isPressed, setIsPressed] = useState(false);
  const hasAction = !!onPress || !!onToggle;
  const showChevron = !!onPress && !onToggle && toggleValue === undefined;
  const isToggle = onToggle !== undefined;
  const isSyncing = !!syncing;
  const toggleDisabled = disabled || isSyncing;

  // Compose a truthful accessibility label from the visible text so screen
  // readers announce the row's identity without duplicating the title.
  const resolvedLabel = accessibilityLabel ?? title;
  const resolvedHint =
    accessibilityHint ??
    (isToggle
      ? `Toggle ${title}`
      : onPress
        ? `Open ${title}`
        : undefined);

  // For toggle rows, the switch itself needs a label that includes the
  // setting name and current state per accessibility best practices.
  const toggleA11yLabel = accessibilityLabel
    ? `${accessibilityLabel}, ${toggleValue ? 'on' : 'off'}`
    : `${title}, ${toggleValue ? 'on' : 'off'}`;

  // For toggle rows, the whole row is the single accessibility element. A
  // screen reader must be able to activate it exactly once, so the visual
  // switch is presentation only and the row press owns the toggle.
  const handlePress = onPress ?? (isToggle ? () => onToggle?.(!toggleValue) : undefined);

  return (
    <AnimatedPressable
      onPress={handlePress}
      activeOpacity={0.7}
      scaleValue={PressScale.tap}
      hapticFeedback="light"
      disabled={!hasAction || toggleDisabled}
      onPressIn={() => setIsPressed(true)}
      onPressOut={() => setIsPressed(false)}
      accessibilityRole={isToggle ? 'switch' : 'button'}
      accessibilityLabel={isToggle ? toggleA11yLabel : resolvedLabel}
      accessibilityHint={resolvedHint}
      accessibilityState={isToggle ? { checked: !!toggleValue } : undefined}
    >
      <View
        style={[
          styles.root,
          !isLast && { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
          isPressed && !toggleDisabled && { backgroundColor: colors.rowPressed },
          toggleDisabled && { opacity: 0.4 },
        ]}
      >
        {glyph ? (
          // Compact decorative slot for the leading glyph. The parent row owns the
          // touch target; the glyph size is the region band, not this branch's.
          <View style={styles.iconTarget}>
            <AppGlyph
              name={glyph}
              size={ICON_SLOT_SIZE}
              color={iconColor ?? colors.textSecondary}
              decorative
            />
          </View>
        ) : icon ? (
          // Compact decorative slot for the leading glyph. The parent row owns the
          // touch target; both branches draw at ICON_SLOT_SIZE.
          <View style={styles.iconTarget}>
            <AppIcon
              name={icon}
              size={ICON_SLOT_SIZE}
              color={iconColor ?? (danger ? 'dangerText' : 'textSecondary')}
              opticalCenter={true}
              accessible={false}
            />
          </View>
        ) : null}

        <View style={styles.textWrap}>
          <Text
            style={[
              styles.title,
              { color: danger ? colors.dangerText : colors.textPrimary },
              titleStyle,
            ]}
            numberOfLines={1}
            // The 56pt row is a minHeight floor, not a fixed height, so large
            // OS text grows the row; the cap keeps the label readable instead
            // of letting a single line overflow the row's chrome.
            maxFontSizeMultiplier={MAX_FONT_SCALE.content}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {subtitle}
            </Text>
          ) : null}
        </View>

        <View style={styles.right}>
          {value ? (
            <Text style={[styles.value, { color: colors.textSecondary }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {value}
            </Text>
          ) : null}
          {isToggle ? (
            <>
              {isSyncing ? (
                <ActivityIndicator size={16} color={colors.textSecondary} />
              ) : null}
              {/* The row itself is the switch announced to assistive tech.
                  Hide this visual control from the accessibility tree on both
                  platforms so a row is one stop, not a row plus a switch. */}
              <View
                accessible={false}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <PremiumToggle
                  value={!!toggleValue}
                  onValueChange={onToggle}
                  disabled={toggleDisabled}
                  accessibilityLabel={toggleA11yLabel}
                />
              </View>
            </>
          ) : showChevron ? (
            <AppIcon name="forward" size={IconSize.md} color="textMuted" accessible={false} />
          ) : null}
          {children}
        </View>
      </View>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SETTINGS_ROW_LAYOUT.paddingVertical,
    paddingHorizontal: SETTINGS_ROW_LAYOUT.paddingHorizontal,
    minHeight: SETTINGS_ROW_LAYOUT.minHeight,
    gap: SETTINGS_ROW_LAYOUT.gap },
  // Compact decorative slot for the leading glyph — optical centering only.
  iconTarget: {
    width: SETTINGS_ROW_LAYOUT.iconSlot,
    height: SETTINGS_ROW_LAYOUT.iconSlot,
    alignItems: 'center',
    justifyContent: 'center' },
  textWrap: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    gap: SETTINGS_ROW_LAYOUT.textGap },
  // Label: 15sp semibold per TypographyV2.bodyStrong (2026 mobile UX spec).
  title: {
    fontSize: SETTINGS_ROW_LAYOUT.titleRole.size,
    fontFamily: FontFamily.semibold,
    letterSpacing: SETTINGS_ROW_LAYOUT.titleRole.letterSpacing,
    lineHeight: SETTINGS_ROW_LAYOUT.titleRole.lineHeight },
  subtitle: {
    fontSize: SETTINGS_ROW_LAYOUT.subtitleRole.size,
    fontFamily: FontFamily.medium,
    marginTop: 0,
    letterSpacing: SETTINGS_ROW_LAYOUT.subtitleRole.letterSpacing,
    lineHeight: SETTINGS_ROW_LAYOUT.subtitleRole.lineHeight },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    flexShrink: 1,
    justifyContent: 'flex-end',
    gap: Space.xs },
  // Value/status: 14sp muted per spec.
  value: {
    fontSize: SETTINGS_ROW_LAYOUT.valueRole.size,
    fontFamily: FontFamily.regular,
    flexShrink: 1,
    maxWidth: '100%',
    textAlign: 'right',
    letterSpacing: TypographyV2.body.letterSpacing,
    fontVariant: ['tabular-nums'] as ['tabular-nums'] } });
