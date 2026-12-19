import React from 'react';
import { View, Text, StyleSheet, ViewStyle } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Radius, Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

export interface SettingsSectionProps {
  title: string;
  /** Optional eyebrow rendered above the title in muted caps. */
  eyebrow?: string;
  /** @deprecated Section headers are now small uppercase labels. Kept for backward compatibility. */
  icon?: string;
  description?: string;
  children: React.ReactNode;
  style?: ViewStyle;
  /** @deprecated Flat composition is now the default. Kept for backward compatibility. */
  noCard?: boolean;
  /** @deprecated Flat canvas is now the default. Kept for backward compatibility. */
  grouped?: boolean;
}

export function SettingsSection({
  title,
  eyebrow,
  icon: _icon,
  description,
  children,
  style,
  noCard: _noCard,
  grouped: _grouped }: SettingsSectionProps) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.wrapper, style]}>
      {eyebrow ? (
        <Text style={[styles.eyebrow, { color: colors.textMuted }]}>{eyebrow}</Text>
      ) : null}
      {/* Small uppercase header label — muted, caps, compact.
          A section header is a navigation landmark for screen readers, so it
          is announced as a header rather than as body text. */}
      <Text
        accessibilityRole="header"
        style={[styles.headerLabel, { color: colors.textMuted }]}
      >
        {title.toUpperCase()}
      </Text>
      {description ? <Text style={[styles.description, { color: colors.textMuted }]}>{description}</Text> : null}
      {/* Grouped card — the iOS Settings gold standard. The option rows sit on
          a rounded surface panel that reads as a deliberate container distinct
          from the screen background in both themes: the surface/background token
          pair separates in light and dark alike, so no per-theme override is
          needed here. The bare flat canvas this replaces made the list read
          sparse and unstructured next to composed surfaces like the Seller Hub;
          the card gives each group a clear boundary without adding a shadow,
          border, or decoration of its own. No shadow — the surface contrast and
          the radius carry the grouping (AGENTS.md §4: elevation from
          composition, not decoration). */}
      <View style={[styles.card, { backgroundColor: colors.surface }]}>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: Space.lg },
  eyebrow: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginBottom: Space.xxs,
    marginTop: Space.lg,
    paddingHorizontal: Space.md,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
    lineHeight: TypographyV2.meta.lineHeight },
  // Small uppercase header label — muted, caps, compact. Sits above its card
  // with the same horizontal inset as the rows' content, so the label and the
  // first row read as one group.
  headerLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    paddingHorizontal: Space.md,
    marginTop: Space.lg,
    marginBottom: Space.sm,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
    lineHeight: TypographyV2.meta.lineHeight },
  description: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginBottom: Space.smMd,
    paddingHorizontal: Space.md,
    lineHeight: TypographyV2.meta.lineHeight,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // The grouped surface. Rows carry their own hairline separators and pressed
  // states; overflow clips them (and the pressed fill) to the rounded corners.
  card: {
    borderRadius: Radius.lg,
    overflow: 'hidden' } });
