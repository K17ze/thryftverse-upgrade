import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { PressPresets } from '../../hooks/usePremiumPressFeedback';
import { useAppTranslation } from '../../i18n/useAppTranslation';

const COLLAGE_GAP = Space.xxs;

interface ClosetBoardCardProps {
  title: string;
  itemCount: number;
  covers: string[];
  updatedAt?: number;
  isPrivate?: boolean;
  onPress: () => void;
  index?: number;
  /** Resolved by `MoodboardCollectionGrid` through `FeedLayout`. */
  width: number;
}

/**
 * Relative-time formatter for "last updated" metadata.
 * Returns compact strings: "now", "3d", "2w", "1mo", "1y".
 */
function formatRelativeTime(timestamp: number): string {
  const now = Date.now();
  const diff = now - timestamp;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo`;
  const years = Math.floor(days / 365);
  return `${years}y`;
}

export function ClosetBoardCard({
  title,
  itemCount,
  covers,
  updatedAt,
  isPrivate,
  onPress,
  index = 0,
  width,
}: ClosetBoardCardProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('collection');
  /* The grid resolves the column count and this card's width through the published
     feed owner. Deriving it again here from the window was the same private rule
     twice, and the two copies disagreed with the box they were laid out in. */
  const cardW = width;
  const styles = React.useMemo(() => createStyles(colors, cardW), [colors, cardW]);
  const hasCovers = covers.length > 0;

  // The card shows a private board's lock instead of its count, so the count is
  // only ever spoken. It stays in the label because a board's size is the fact
  // that tells a screen-reader user whether this board is the one they want.
  const accessibilityLabel = [
    title,
    t('count', { count: itemCount }),
    isPrivate ? t('privateBadge') : null,
    updatedAt ? t('updatedShort', { time: formatRelativeTime(updatedAt) }) : null,
  ].filter(Boolean).join(', ');

  return (
    <AnimatedPressable
      style={styles.card}
      onPress={onPress}
      {...PressPresets.card}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      {/* Cover — 1:1 square media container (matches Instagram/Pinterest saved collections benchmark) */}
      <View style={styles.coverContainer}>
        {hasCovers ? (
          covers.length === 1 ? (
            <CachedImage
              uri={covers[0]}
              style={styles.coverImg}
              contentFit="cover"
              downscaleWidth={cardW}
              emptyLabel={title}
              emptyIcon="image-outline"
            />
          ) : (
            <View style={styles.gridCollage}>
              {Array.from({ length: 4 }).map((_, i) => {
                const uri = covers[i];
                if (!uri) {
                  return (
                    <View key={i} style={[styles.collageCell, styles.collageCellEmpty]}>
                      <AppIcon concept="gallery" size="xs" color="textMuted" decorative />
                    </View>
                  );
                }
                return (
                  <View key={uri + i} style={styles.collageCell}>
                    <CachedImage
                      uri={uri}
                      style={styles.coverImg}
                      contentFit="cover"
                      downscaleWidth={cardW / 2}
                      emptyIcon="image-outline"
                    />
                  </View>
                );
              })}
            </View>
          )
        ) : (
          <View style={styles.emptyCollage}>
            <AppIcon name="folder" size="hero" color="textMuted" decorative />
          </View>
        )}
      </View>

      {/* Metadata below media — clean typography, zero gradient obscuration */}
      <View style={styles.textContainer}>
        <View style={styles.titleRow}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
        </View>
        <View style={styles.metaRow}>
          {isPrivate ? (
            <View style={styles.privateMetaWrap}>
              <AppIcon concept="lock" variant="filled" size="micro" color="textMuted" decorative />
              <Text style={styles.meta}>{t('privateBadge')}</Text>
            </View>
          ) : (
            <Text style={styles.meta}>
              {t('count', { count: itemCount })}
            </Text>
          )}
          {updatedAt ? (
            <>
              <Text style={styles.metaDot}>·</Text>
              <Text style={styles.meta}>{formatRelativeTime(updatedAt)}</Text>
            </>
          ) : null}
        </View>
      </View>
    </AnimatedPressable>
  );
}

function createStyles(colors: ThemeColors, cardW: number) {
  return StyleSheet.create({
    card: {
      width: cardW,
      marginBottom: Space.sm,
    },
    coverContainer: {
      width: cardW,
      height: cardW,
      borderRadius: Radius.xl,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt,
    },
    gridCollage: {
      width: '100%',
      height: '100%',
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: COLLAGE_GAP,
      backgroundColor: colors.borderSubtle,
    },
    collageCell: {
      width: (cardW - COLLAGE_GAP) / 2,
      height: (cardW - COLLAGE_GAP) / 2,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt,
    },
    collageCellEmpty: {
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceAlt,
    },
    coverImg: {
      width: '100%',
      height: '100%',
    },
    emptyCollage: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceAlt,
    },
    textContainer: {
      paddingTop: Space.xsSm,
      paddingHorizontal: Space.xxs,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xxs,
    },
    title: {
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      fontSize: TypographyV2.bodyStrong.size,
      color: colors.textPrimary,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      flexShrink: 1,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      marginTop: Space.xxs,
    },
    privateMetaWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
    },
    meta: {
      fontFamily: TypographyV2.caption.fontFamily,
      fontSize: TypographyV2.caption.size,
      color: colors.textMuted,
      lineHeight: TypographyV2.caption.lineHeight,
    },
    metaDot: {
      fontFamily: TypographyV2.caption.fontFamily,
      fontSize: TypographyV2.caption.size,
      color: colors.textMuted,
    },
  });
}
