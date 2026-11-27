import React from 'react';
import { View, Text, StyleSheet, Pressable, useWindowDimensions } from 'react-native';
import { Motion } from '../../theme/motionTokens';
import { LinearGradient } from 'expo-linear-gradient';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { IconSize } from '../../theme/iconTokens';
import { withAlpha } from '../../utils/color';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { ASSET_MARKET_STATUS_KEYS, type CoOwnAssetMarketStatus } from './marketSessionState';

export type CoOwnAssetStatus = CoOwnAssetMarketStatus;

export interface CoOwnFeaturedAssetProps {
  imageUri?: string | null;
  title: string;
  categoryEyebrow?: string;
  unitPriceLabel: string;
  availableUnits: number;
  totalUnits: number;
  status: CoOwnAssetStatus;
  issuerLabel?: string;
  onPress?: () => void;
  onAction?: () => void;
  actionLabel?: string;
  index?: number;
}

export function CoOwnFeaturedAsset({
  imageUri,
  title,
  categoryEyebrow,
  unitPriceLabel,
  availableUnits,
  totalUnits,
  status,
  issuerLabel,
  onPress,
  onAction,
  actionLabel = 'View item',
  index = 0,
}: CoOwnFeaturedAssetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { height } = useWindowDimensions();
  // Editorial hero: 60% of viewport height, capped at 420px for tablets
  const heroHeight = Math.min(height * 0.6, 420);

  const statusLabel = t(ASSET_MARKET_STATUS_KEYS[status]);
  const statusColor = status === 'open' ? colors.successText : status === 'paused' ? colors.textSecondary : colors.textMuted;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${unitPriceLabel} per unit, ${availableUnits} of ${totalUnits} units available, ${statusLabel}`}
    >
        <View style={styles.imageWrap}>
          {imageUri ? (
            <CachedImage uri={imageUri} style={[styles.image, { height: heroHeight }]} contentFit="cover" transition={Motion.transitions.mediaLoad.duration} />
          ) : (
            <View style={[styles.image, styles.imageFallback, { height: heroHeight, backgroundColor: colors.surfaceAlt }]}>
              <AppIcon concept="image" size="xxl" color="textMuted" decorative />
              <Text style={[styles.imageFallbackText, { color: colors.textMuted }]}>No photo yet</Text>
            </View>
          )}

          {/* Gradient overlay for text legibility on any image. The
              Gradients export carries no scrim ramp, so the stops are alpha
              channels on colors.shadow — the theme's scrim base, which stays
              dark-on-image in both themes the way mediaOverlayScrim does.
              withAlpha keeps the exact '00'/'73'/'C7' stops without the
              hex-alpha string concat. */}
          <LinearGradient
            colors={[
              withAlpha(colors.shadow, 0),
              withAlpha(colors.shadow, 0.45),
              withAlpha(colors.shadow, 0.78),
            ]}
            locations={[0, 0.55, 1]}
            style={styles.gradientOverlay}
            pointerEvents="none"
          />

          {/* Status chip — top-left, glassy, restrained */}
          <View style={styles.statusOverlay}>
            <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
            <Text style={styles.statusText} numberOfLines={1}>{statusLabel}</Text>
          </View>

          {/* Editorial content overlaid on image — bottom-left */}
          <View style={styles.heroContent}>
            {categoryEyebrow ? (
              <Text style={styles.eyebrow} numberOfLines={1}>{categoryEyebrow}</Text>
            ) : null}
            <Text style={styles.title} numberOfLines={2}>{title}</Text>
            <View style={styles.heroMetaRow}>
              <Text style={styles.heroPriceLine} numberOfLines={1}>
                From {unitPriceLabel}
              </Text>
              <Text style={styles.heroDivider}>·</Text>
              <Text style={styles.heroAvailability} numberOfLines={1}>
                {availableUnits} of {totalUnits} units
              </Text>
            </View>

            {onAction ? (
              <Pressable
                onPress={(e) => { e.stopPropagation(); onAction(); }}
                style={styles.actionBtn}
                accessibilityRole="button"
                accessibilityLabel={actionLabel}
              >
                <Text style={styles.actionText}>{actionLabel}</Text>
                <AppIcon concept="forward" variant="filled" size={IconSize.sm} color="scrimTextPrimary" decorative />
              </Pressable>
            ) : null}
          </View>
        </View>
    </Pressable>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  imageWrap: {
    width: '100%',
    position: 'relative',
    borderRadius: Radius.lg,
    overflow: 'hidden',
  },
  image: {
    width: '100%',
  },
  imageFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
  },
  imageFallbackText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  // Gradient overlay for text legibility on any image
  gradientOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '60%',
  },
  // Glassy status chip — restrained, not a colored pill
  statusOverlay: {
    position: 'absolute',
    top: Space.sm,
    left: Space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
    backgroundColor: colors.overlay,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: Radius.sm,
  },
  statusText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.scrimTextPrimary,
  },
  // Editorial content overlaid on image — bottom-left
  heroContent: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: Space.lg,
    paddingTop: Space.xl,
    paddingBottom: Space.lg,
    gap: Space.sm,
  },
  eyebrow: {
    fontSize: TypographyV2.label.size,
    fontFamily: TypographyV2.label.fontFamily,
    color: colors.scrimTextSecondary,
  },
  title: {
    fontSize: TypographyV2.display.size,
    fontFamily: TypographyV2.display.fontFamily,
    lineHeight: TypographyV2.display.lineHeight,
    color: colors.scrimTextPrimary,
    marginBottom: Space.xxs,
  },
  heroMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    flexWrap: 'wrap',
    marginBottom: Space.xs,
  },
  heroPriceLine: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.scrimTextPrimary,
    fontVariant: ['tabular-nums'],
  },
  heroDivider: {
    fontSize: TypographyV2.body.size,
    color: colors.scrimTextSecondary,
  },
  heroAvailability: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.scrimTextSecondary,
    fontVariant: ['tabular-nums'],
  },
  // Quieter action button — glassy outline, not a loud colored block
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xsSm,
    minHeight: Control.row,
    paddingVertical: Space.sm,
    borderRadius: Radius.full,
    marginTop: Space.xs,
    alignSelf: 'flex-start',
    paddingHorizontal: Space.md + 2,
    backgroundColor: colors.glassBg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
  },
  actionText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.scrimTextPrimary,
  },
});
