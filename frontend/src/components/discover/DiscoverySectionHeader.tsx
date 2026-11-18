import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { IconSize } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTheme } from '../../theme/ThemeContext';
import { Typography, Space, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { DISCOVERY_GRID_PADDING } from '../../presentation/unifiedDiscoveryStyles';

interface Props {
  kicker?: string;
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: object;
}

export function DiscoverySectionHeader({
  kicker,
  title,
  actionLabel,
  onAction,
  style }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={[styles.container, style]}>
      <View style={styles.textBlock}>
        {kicker ? (
          <Text style={styles.kicker}>{kicker}</Text>
        ) : null}
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
      </View>
      {actionLabel && onAction ? (
        <AnimatedPressable
          style={styles.actionBtn}
          onPress={onAction}
          activeOpacity={0.8}
          hitSlop={HitSlop.around(IconSize.xs)}
          accessibilityRole="button"
          accessibilityLabel={`${actionLabel} ${title}`}
        >
          <Text style={styles.actionLabel}>{actionLabel}</Text>
          <AppIcon name="arrow-forward" size={IconSize.xs} color={colors.brand} accessible={false} />
        </AnimatedPressable>
      ) : null}
    </View>
  );
}

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    // Titles ride the shared 8pt discovery rail so they land on the same
    // edge as the tile media below — Pinterest's packaged section title
    // (`layout/feed_section_title_view.xml`) is a lone start-aligned text
    // at the grid edge, not an inset block.
    paddingHorizontal: DISCOVERY_GRID_PADDING,
    // 8pt below the title — matches the packaged `layout_marginBottom`
    // (sema_space_200 = 8dp) on Pinterest's feed section title.
    marginBottom: Space.sm,
    gap: Space.sm },
  textBlock: {
    flex: 1,
    flexShrink: 1 },
  // eBay section grammar: optional quiet eyebrow (the `label` role owns
  // uppercase + tracking — meta may not draw decorative caps).
  kicker: {
    fontFamily: TypographyV2.label.fontFamily,
    fontSize: TypographyV2.label.size,
    color: colors.textMuted,
    marginBottom: Space.xxs,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase' },
  // Subhead — the canonical sectionTitle role (16/600).
  title: {
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    fontSize: TypographyV2.sectionTitle.size,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    lineHeight: TypographyV2.sectionTitle.lineHeight },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.xs },
  actionLabel: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size,
    color: colors.brand,
    letterSpacing: TypographyV2.meta.letterSpacing } });
