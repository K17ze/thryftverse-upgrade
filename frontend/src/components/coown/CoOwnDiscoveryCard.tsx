import React from 'react';
import { View, Text, StyleSheet, Pressable, useWindowDimensions } from 'react-native';
import { Motion } from '../../theme/motionTokens';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { FieldGeometry, LetterSpacing, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { ASSET_MARKET_STATUS_KEYS, type CoOwnAssetMarketStatus } from './marketSessionState';

export interface CoOwnDiscoveryCardProps {
  imageUri?: string | null;
  title: string;
  unitPrice: string;
  availableUnits: number;
  totalUnits: number;
  status: CoOwnAssetMarketStatus;
  onPress?: () => void;
  index?: number;
}

export function CoOwnDiscoveryCard({
  imageUri,
  title,
  unitPrice,
  availableUnits,
  totalUnits,
  status,
  onPress,
  index = 0,
}: CoOwnDiscoveryCardProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  const cardWidth = (width - Space.lg) / 2;
  const imageHeight = cardWidth * 1.25; // 4:5 editorial ratio

  const allocatedPct = totalUnits > 0 ? Math.round(((totalUnits - availableUnits) / totalUnits) * 100) : 0;
  const statusColor =
    status === 'open' ? colors.successText : status === 'paused' ? colors.textSecondary : colors.textMuted;
  const statusLabel = t(ASSET_MARKET_STATUS_KEYS[status]);

  return (
    <View>
      <Pressable
        onPress={onPress}
        style={[styles.root, { width: cardWidth }]}
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${unitPrice} per unit, ${statusLabel}`}
      >
        <View style={[styles.imageWrap, { height: imageHeight }]}>
          {imageUri ? (
            <CachedImage uri={imageUri} style={styles.image} contentFit="cover" transition={Motion.transitions.mediaLoad.duration} />
          ) : (
            <View style={[styles.image, styles.imageFallback]}>
              <AppIcon concept="image" size="xl" color="textMuted" decorative />
            </View>
          )}
          <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
        </View>

        <View style={styles.content}>
          <Text style={styles.title} numberOfLines={2}>{title}</Text>
          <View style={styles.priceRow}>
            <Text style={styles.unitPrice}>{unitPrice}</Text>
            <Text style={styles.perUnit}>/unit</Text>
          </View>
          <View style={styles.allocationRow}>
            <View style={styles.allocationBarBg}>
              <View style={[styles.allocationBarFill, { width: `${Math.min(allocatedPct, 100)}%` }]} />
            </View>
            <Text style={styles.allocationText}>{availableUnits} left</Text>
          </View>
        </View>
      </Pressable>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  root: {
    backgroundColor: colors.surface,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    borderWidth: Stroke.standard,
    borderColor: colors.border,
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
  statusDot: {
    position: 'absolute',
    top: Space.sm,
    right: Space.sm,
    width: 10,
    height: 10,
    borderRadius: Radius.sm,
    borderWidth: Stroke.emphasis,
    borderColor: colors.surface,
  },
  content: {
    padding: Space.sm,
    gap: Space.xs,
  },
  title: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    lineHeight: TypographyV2.body.lineHeight,
    // Two lines of body, which is what numberOfLines={2} allows. 36 was four points short, so a wrapped title
    // overflowed its own reservation and the discovery grid shifted between cards.
    minHeight: FieldGeometry.text(2, TypographyV2.body),
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.xxsXs,
  },
  unitPrice: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: colors.textPrimary,
  },
  perUnit: {
    fontSize: TypographyV2.meta.size,
    color: colors.textSecondary,
  },
  allocationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginTop: Space.xxs,
  },
  allocationBarBg: {
    flex: 1,
    height: 4,
    borderRadius: Radius.sm,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  allocationBarFill: {
    height: 4,
    borderRadius: Radius.sm,
    backgroundColor: colors.brand,
  },
  allocationText: {
    fontSize: TypographyV2.meta.size,
    fontWeight: '500',
    color: colors.textSecondary,
  },
});
