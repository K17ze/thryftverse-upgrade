import React from 'react';
import { View, Text, StyleSheet, Pressable, useWindowDimensions } from 'react-native';
import { Motion } from '../../theme/motionTokens';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Elevation, LetterSpacing, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { withAlpha } from '../../utils/color';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { ASSET_MARKET_STATUS_KEYS, type CoOwnAssetMarketStatus } from './marketSessionState';

export interface CoOwnFeaturedHeroProps {
  imageUri?: string | null;
  title: string;
  unitPrice: string;
  availableUnits: number;
  totalUnits: number;
  status: CoOwnAssetMarketStatus;
  issuerLabel?: string;
  onPress?: () => void;
  onAction?: () => void;
  actionLabel?: string;
  index?: number;
}

export function CoOwnFeaturedHero({
  imageUri,
  title,
  unitPrice,
  availableUnits,
  totalUnits,
  status,
  issuerLabel,
  onPress,
  onAction,
  actionLabel = 'View details',
  index = 0,
}: CoOwnFeaturedHeroProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  const imageHeight = Math.min(width * 0.62, 280);
  const allocatedPct = totalUnits > 0 ? Math.round(((totalUnits - availableUnits) / totalUnits) * 100) : 0;

  const statusLabel = t(ASSET_MARKET_STATUS_KEYS[status]);
  const statusColor =
    status === 'open' ? colors.successText : status === 'paused' ? colors.textSecondary : colors.textMuted;
  // Over-media status badge — the StatusIconChip grammar: disc = status ink
  // at ~13%, hairline at ~25%, built with the shared withAlpha util (0x22/0x40
  // hex-alpha, byte-identical output) instead of string concat. No *Subtle /
  // *Border token exists for the neutral textSecondary/textMuted inks.
  const statusBadgeBg = withAlpha(statusColor, 0x22 / 255);
  const statusBadgeBorder = withAlpha(statusColor, 0x40 / 255);

  return (
    <View>
      <Pressable
        onPress={onPress}
        style={styles.root}
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${unitPrice} per unit, ${availableUnits} of ${totalUnits} units available`}
      >
        <View style={[styles.imageWrap, { height: imageHeight }]}>
          {imageUri ? (
            <CachedImage uri={imageUri} style={styles.image} contentFit="cover" transition={Motion.transitions.mediaLoad.duration} />
          ) : (
            <View style={[styles.image, styles.imageFallback]}>
              <AppIcon concept="image" size="xxl" color="textMuted" decorative />
            </View>
          )}
          <View style={styles.imageOverlay}>
            <View style={[styles.statusBadge, { backgroundColor: statusBadgeBg, borderColor: statusBadgeBorder }]}>
              <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
              <Text style={[styles.statusText, { color: statusColor }]}>{statusLabel}</Text>
            </View>
          </View>
        </View>

        <View style={styles.content}>
          <Text style={styles.eyebrow}>Co-Own</Text>
          <Text style={styles.title} numberOfLines={2}>{title}</Text>

          <View style={styles.priceRow}>
            <Text style={styles.unitPrice}>{unitPrice}</Text>
            <Text style={styles.perUnit}>per unit</Text>
          </View>

          <View style={styles.allocationRow}>
            <View style={styles.allocationBarBg}>
              <View style={[styles.allocationBarFill, { width: `${Math.min(allocatedPct, 100)}%` }]} />
            </View>
            <Text style={styles.allocationText}>
              {allocatedPct}% allocated · {availableUnits} of {totalUnits} units left
            </Text>
          </View>

          {issuerLabel && (
            <View style={styles.issuerRow}>
              <AppIcon name="person-circle-outline" size="xs" color="textSecondary" decorative />
              <Text style={styles.issuerText} numberOfLines={1}>{issuerLabel}</Text>
            </View>
          )}

          {onAction && (
            <Pressable
              onPress={(e) => { e.stopPropagation(); onAction(); }}
              style={styles.actionBtn}
              accessibilityRole="button"
              accessibilityLabel={actionLabel}
            >
              <Text style={styles.actionText}>{actionLabel}</Text>
              <AppIcon concept="forward" variant="filled" size="sm" color="background" decorative />
            </Pressable>
          )}
        </View>
      </Pressable>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  root: {
    backgroundColor: colors.surface,
    borderRadius: Radius.lg,
    marginHorizontal: Space.md,
    marginBottom: Space.lg,
    overflow: 'hidden',
    borderWidth: Stroke.standard,
    borderColor: colors.border,
    ...Elevation.subtle,
  },
  imageWrap: {
    width: '100%',
    position: 'relative',
    backgroundColor: colors.surfaceAlt,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  imageFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageOverlay: {
    position: 'absolute',
    top: Space.sm,
    left: Space.sm,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.xsSm,
    borderRadius: Radius.full,
    borderWidth: Stroke.standard,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: Radius.sm,
  },
  statusText: {
    fontSize: TypographyV2.meta.size,
    fontWeight: '600',
  },
  content: {
    padding: Space.md,
    gap: Space.xs,
  },
  eyebrow: {
    fontSize: TypographyV2.label.size,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  title: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    color: colors.textPrimary,
    lineHeight: TypographyV2.screenTitle.lineHeight,
    marginBottom: Space.xs,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.sm,
    marginBottom: Space.sm,
  },
  unitPrice: {
    fontSize: TypographyV2.priceHero.size,
    fontFamily: TypographyV2.priceHero.fontFamily,
    color: colors.textPrimary,
  },
  perUnit: {
    fontSize: TypographyV2.body.size,
    color: colors.textSecondary,
  },
  allocationRow: {
    gap: Space.xsSm,
    marginBottom: Space.sm,
  },
  allocationBarBg: {
    height: 6,
    borderRadius: Radius.sm,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  allocationBarFill: {
    height: 6,
    borderRadius: Radius.sm,
    backgroundColor: colors.brand,
  },
  allocationText: {
    fontSize: TypographyV2.meta.size,
    color: colors.textSecondary,
  },
  issuerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginBottom: Space.sm,
  },
  issuerText: {
    fontSize: TypographyV2.meta.size,
    color: colors.textSecondary,
    flex: 1,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    backgroundColor: colors.brand,
    paddingVertical: Space.smPlus,
    borderRadius: Radius.md,
  },
  actionText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontWeight: '600',
    color: colors.background,
  },
});
