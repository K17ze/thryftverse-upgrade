import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AnimatedPressable } from '../AnimatedPressable';
import { HorizontalRail } from '../HorizontalRail';
import { CachedImage } from '../CachedImage';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { COMMERCE_GRID_GEOMETRY } from '../commerce/tileGridGeometry';
import type { RootStackParamList } from '../../navigation/types';
import type { EvergreenCategory } from '../../services/evergreenApi';

const TILE_WIDTH = COMMERCE_GRID_GEOMETRY.rail.tileWidth;
const TILE_MEDIA_HEIGHT = COMMERCE_GRID_GEOMETRY.rail.mediaHeight;

interface HomeEvergreenRailProps {
  /** Whole-catalogue department aggregate (GET /feed/evergreen). Empty →
   *  the rail renders nothing — an entry never links to a dead end. */
  categories: EvergreenCategory[];
}

/**
 * HomeEvergreenRail — "Popular categories", the home's zero-intent entry
 * block (Vinted's "Most popular categories" grammar). A snap-scroll rail
 * of department tiles — cover, name, the server's catalogue count — each
 * landing on the real CategoryDetail screen for its node.
 *
 * Honesty rules (the web EvergreenEntries band's, in mobile grammar):
 *  - the count is the server's whole-catalogue aggregate, never a feed
 *    sample's tally;
 *  - a cover only renders when the scan carried one — a quiet surface,
 *    never a grey scaffold pretending to be media;
 *  - an empty aggregate renders nothing — the module is absent, honestly.
 */
export function HomeEvergreenRail({ categories }: HomeEvergreenRailProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const haptic = useHaptic();
  const { t } = useAppTranslation('home');
  if (categories.length === 0) return null;

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={styles.headerLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {t('evergreen.title', { defaultValue: 'Popular categories' })}
        </Text>
      </View>
      <HorizontalRail
        contentContainerStyle={styles.railContent}
        accessibilityLabel={t('evergreen.railA11y', { defaultValue: 'Popular categories' })}
      >
        {categories.map((category) => (
          <AnimatedPressable
            key={category.id}
            style={styles.tile}
            onPress={() => {
              haptic.light();
              navigation.navigate('CategoryDetail', {
                categoryId: category.id,
              });
            }}
            activeOpacity={0.9}
            accessibilityRole="button"
            accessibilityLabel={t('evergreen.tileA11y', {
              name: category.name,
              count: category.count,
              defaultValue: '{{name}}, {{count}} listings',
            })}
            accessibilityHint={t('evergreen.tileHint', { defaultValue: 'Opens the category' })}
          >
            <View style={styles.mediaWrap}>
              {category.cover ? (
                <CachedImage
                  uri={category.cover}
                  style={styles.media}
                  contentFit="cover"
                  downscaleWidth={TILE_WIDTH}
                />
              ) : (
                // No cover in the scan — a quiet surface, never a grey
                // scaffold pretending to be media.
                <View style={styles.mediaEmpty} />
              )}
            </View>
            <Text style={styles.tileName} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {category.name}
            </Text>
            <Text style={styles.tileCount} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {t('evergreen.listings', {
                count: category.count,
                defaultValue: '{{count}} listings',
              })}
            </Text>
          </AnimatedPressable>
        ))}
      </HorizontalRail>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    section: {
      paddingBottom: Space.sm,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: Space.md,
      marginBottom: Space.xs,
    },
    headerLabel: {
      fontFamily: TypographyV2.meta.fontFamily,
      fontSize: TypographyV2.meta.size,
      color: colors.textPrimary,
    },
    railContent: {
      paddingHorizontal: Space.md,
      gap: COMMERCE_GRID_GEOMETRY.rail.gutter,
    },
    tile: {
      width: TILE_WIDTH,
    },
    mediaWrap: {
      width: TILE_WIDTH,
      height: TILE_MEDIA_HEIGHT,
      borderRadius: COMMERCE_GRID_GEOMETRY.rail.mediaRadius,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt,
    },
    media: {
      width: TILE_WIDTH,
      height: TILE_MEDIA_HEIGHT,
    },
    mediaEmpty: {
      width: TILE_WIDTH,
      height: TILE_MEDIA_HEIGHT,
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.lg,
    },
    tileName: {
      marginTop: Space.xs,
      fontFamily: TypographyV2.body.fontFamily,
      fontSize: TypographyV2.body.size,
      fontWeight: '600',
      color: colors.textPrimary,
    },
    tileCount: {
      fontFamily: TypographyV2.meta.fontFamily,
      fontSize: TypographyV2.meta.size,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
  });
