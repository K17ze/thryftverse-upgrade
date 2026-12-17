import React from 'react';
import { View, Text, StyleSheet, type TextStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { HorizontalRail } from '../HorizontalRail';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Control } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';

const LOOK_CARD_WIDTH = 120;
const LOOK_CARD_HEIGHT = 160;

type NavT = NativeStackNavigationProp<RootStackParamList>;

export interface HomeLookBreakLook {
  id: string;
  mediaUri: string;
  title?: string;
  sellerUsername?: string;
  sellerAvatar?: string;
  taggedCount?: number;
  /** Progressive first paint — blurhash frame while the cover decodes. */
  blurhash?: string;
  /** Authored crop anchor for the cover. */
  focalPoint?: { x: number; y: number } | null;
}

export interface HomeLookBreakProps {
  looks: HomeLookBreakLook[];
  windowWidth: number;
  /** Content-container inset = edge rail − per-cell pad; widened by the
   *  window gutter (eBay EBAY-003) on medium/expanded windows. */
  gridInset: number;
}

export function HomeLookBreak({ looks, windowWidth, gridInset }: HomeLookBreakProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const haptic = useHaptic();
  const { t } = useAppTranslation('home');
  const navigation = useNavigation<NavT>();

  return (
    <View style={[styles.flashListItem, { width: windowWidth - gridInset * 2 }]}>
      <View style={styles.inner}>
        <View style={styles.headerRow}>
          <Text style={styles.headerLabel} maxFontSizeMultiplier={1.4}>
            {t('looks.shopLabel')}
          </Text>
          {/* The rail shows six; the destination walks the whole ranked lane
              with the server's own cursor. A text verb on the 44pt target —
              no pill, no chevron chrome around a label that is the action. */}
          <AnimatedPressable
            onPress={() => { haptic.selection?.(); navigation.navigate('LooksExplore'); }}
            style={styles.seeAllTarget}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('looks.seeAll')}
          >
            <Text style={styles.seeAllLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {t('looks.seeAll')}
            </Text>
          </AnimatedPressable>
        </View>
        <HorizontalRail contentContainerStyle={styles.scrollContent}>
          {looks.map((look) => (
            <AnimatedPressable
              key={look.id}
              onPress={() => { haptic.light(); navigation.navigate('LookDetail', { lookId: look.id }); }}
              style={styles.lookCard}
              accessibilityRole="button"
              accessibilityLabel={t('looks.cardA11y', {
                title: look.title ? ` ${look.title}` : '',
                creator: look.sellerUsername ?? '',
                tagged: look.taggedCount ? t('looks.taggedSuffix', { count: look.taggedCount }) : '' })}
              accessibilityHint={t('looks.cardA11yHint')}
            >
              <CachedImage
                uri={look.mediaUri}
                style={styles.lookImage}
                contentFit="cover"
                downscaleWidth={LOOK_CARD_WIDTH}
                blurhash={look.blurhash}
                focalPoint={look.focalPoint ?? undefined}
              />
              {/* Bottom scrim + overlay row — the same media-anchored readout
                  grammar HomeDiscoveryCard paints for price: creator on the
                  left (who styled it), shoppable count on the right (how
                  many pieces it tags). Flex row, so a long handle ellipsises
                  instead of colliding with the count. */}
              <LinearGradient
                colors={['transparent', colors.mediaOverlayScrim]}
                locations={[0.5, 1]}
                style={styles.bottomScrim}
                pointerEvents="none"
              />
              <View style={styles.bottomOverlay} pointerEvents="none">
                {look.sellerUsername ? (
                  <Text style={[styles.overlayText, styles.creatorText]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    @{look.sellerUsername}
                  </Text>
                ) : null}
                {look.taggedCount && look.taggedCount > 0 ? (
                  <Text style={[styles.overlayText, styles.taggedText]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {t('looks.itemsCount', { count: look.taggedCount })}
                  </Text>
                ) : null}
              </View>
            </AnimatedPressable>
          ))}
        </HorizontalRail>
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  flashListItem: {
    paddingHorizontal: Space.xs,
    paddingBottom: Space.sm },
  inner: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Space.xs },
  headerLabel: {
    fontFamily: TypographyV2.meta.fontFamily,
    fontSize: TypographyV2.meta.size,
    color: colors.textPrimary },
  // 44pt vertical hit target with a transparent surface — the visible shape
  // is the label alone (AGENTS.md §4: separate hit area from visible shape).
  seeAllTarget: {
    minHeight: Control.hit,
    justifyContent: 'center',
    marginLeft: Space.sm },
  seeAllLabel: {
    fontFamily: TypographyV2.meta.fontFamily,
    fontSize: TypographyV2.meta.size,
    color: colors.textSecondary },
  scrollContent: {
    gap: Space.sm },
  lookCard: {
    width: LOOK_CARD_WIDTH,
    // Media grammar — same 16pt tile radius as the feed grid tiles; a
    // rail card isn't a sheet/dialog surface.
    borderRadius: Radius.xl,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt },
  lookImage: {
    width: LOOK_CARD_WIDTH,
    height: LOOK_CARD_HEIGHT },
  bottomScrim: {
    ...StyleSheet.absoluteFill },
  // Same measured inset as the feed card's on-media strip — Space.xsSm side
  // rails on the rail card's narrower measure, Space.xsSm off the bottom.
  bottomOverlay: {
    position: 'absolute',
    left: Space.xsSm,
    right: Space.xsSm,
    bottom: Space.xsSm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  overlayText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.scrimTextPrimary,
    textShadowColor: colors.overlay,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3 } as TextStyle,
  // Creator truncates first — the count is short and never yields.
  creatorText: {
    flexShrink: 1 },
  taggedText: {
    marginLeft: 'auto',
    flexShrink: 0 },
});
