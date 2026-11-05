import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Control, HitSlop } from '../../theme/designTokens';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { CreatorCanvas } from '../../creator/studio/CreatorCanvas';
import type { CreatorDocument, CreatorPage } from '../../creator/core/projectStore/composition';
import { LookMediaCarousel, type LookMediaCarouselPage } from '../look/LookMediaCarousel';
import { LookHotspots, type HydratedLookTag } from '../look/LookHotspots';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface LookDetailHeroProps {
  /** Hero height = screenWidth / resolved aspect ratio. */
  height: number;
  /** Screen width — canvas width for CreatorCanvas and the wrap. */
  width: number;
  compositionDocument: CreatorDocument | null;
  compositionPage: CreatorPage | null;
  mediaPages: LookMediaCarouselPage[];
  /** Resolved aspect ratio (document canvas ratio wins over the default). */
  aspectRatio: number;
  /** Caption used as the composition page's accessibility label. */
  captionText: string;
  onFirstMediaLoad: () => void;
  onFullscreenRequest: (index: number) => void;
  /** Reports which carousel page is on screen. The save affordance follows it,
   *  so a person keeps the video they were looking at rather than the first
   *  slide of the Look. Not called for a composition hero — there is no page
   *  there, only the authored canvas. */
  onMediaIndexChange?: (index: number) => void;
  tags: HydratedLookTag[];
  onTagTap: (tag: HydratedLookTag) => void;
  formatPrice: (price: number, currencyCode?: string) => string;
  currencyCode: string;
  /** Pinterest closeup "visual search" affordance — present only when the
   *  media on screen resolves to a still image the search endpoint can
   *  read (image page → its uri; video page → its poster). Absent for
   *  pages with no still. */
  visualSearchUri?: string | null;
  onVisualSearch?: () => void;
  visualSearchA11yLabel?: string;
  visualSearchA11yHint?: string;
}

/**
 * Aspect-aware media hero — height follows the media's real aspect ratio
 * (defaulting to 4:5 until the first frame loads). Renders the authored
 * CreatorCanvas when a composition document exists, else the flagship
 * LookMediaCarousel with pinch/zoom/double-tap/preload/progress dots/
 * swipe hint — matching CommerceMediaStage quality. Interactive product
 * hotspots sit on top; tap opens the inspect sheet, never navigates
 * directly.
 */
function LookDetailHeroImpl({
  height,
  width,
  compositionDocument,
  compositionPage,
  mediaPages,
  aspectRatio,
  captionText,
  onFirstMediaLoad,
  onFullscreenRequest,
  onMediaIndexChange,
  tags,
  onTagTap,
  formatPrice,
  currencyCode,
  visualSearchUri,
  onVisualSearch,
  visualSearchA11yLabel,
  visualSearchA11yHint,
}: LookDetailHeroProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors, width), [colors, width]);
  const { t } = useAppTranslation('looks');

  return (
    <View style={[styles.heroWrap, { height }]}>
      {compositionDocument ? (
        <View
          style={styles.heroPage}
          accessibilityLabel={captionText || t('detail.composition')}
        >
          <CreatorCanvas
            document={compositionDocument}
            page={compositionPage!}
            canvasWidth={width}
            canvasHeight={height}
            mode="view"
          />
        </View>
      ) : (
        <LookMediaCarousel
          pages={mediaPages}
          aspectRatio={aspectRatio}
          accessibilityLabel={t('detail.mediaA11y', { count: mediaPages.length })}
          onFirstMediaLoad={onFirstMediaLoad}
          onFullscreenRequest={onFullscreenRequest}
          onActiveIndexChange={onMediaIndexChange}
        />
      )}

      {/* Interactive product hotspots — tap opens the inspect sheet, never
          navigates directly. Extracted to its own component with local
          activeTagId state so hotspot taps don't re-render the entire
          FlashList header (CreatorCanvas, LookSocialActions, etc). */}
      <LookHotspots
        tags={tags}
        onTagTap={onTagTap}
        formatPrice={formatPrice}
        currencyCode={currencyCode}
      />

      <LinearGradient
        colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.12)', 'rgba(0,0,0,0.42)']}
        locations={[0, 0.4, 1]}
        style={styles.heroGradient}
      />

      {/* Lens affordance — Pinterest's pin closeup carries a visual-search
          button at the image's bottom-right (visual_search_button_margin
          8dp). A small scrim pill keeps the glyph legible over any media;
          the 44pt target stays transparent per the hit-area grammar. */}
      {visualSearchUri && onVisualSearch ? (
        <AnimatedPressable
          style={styles.lensButton}
          onPress={onVisualSearch}
          hapticFeedback="light"
          hitSlop={HitSlop.around((Control.hit - 36) / 2)}
          accessibilityRole="button"
          accessibilityLabel={visualSearchA11yLabel}
          accessibilityHint={visualSearchA11yHint}
        >
          <AppIcon name="scan-outline" size={IconSize.md} color={colors.scrimTextPrimary} accessible={false} />
        </AnimatedPressable>
      ) : null}
    </View>
  );
}

export const LookDetailHero = React.memo(LookDetailHeroImpl);

function createStyles(colors: ThemeColors, screenWidth: number) {
  return StyleSheet.create({
    // ── Media pager ──
    heroWrap: {
      width: screenWidth,
      position: 'relative',
      backgroundColor: colors.surfaceAlt,
      overflow: 'hidden' },
    heroPage: { width: screenWidth, height: '100%' },
    heroGradient: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      height: Space.xxl * 3 + Space.xl + Space.xs },
    // ── Lens affordance (Pinterest visual_search_pill) ──
    // The pill is drawn over the hero art, so the box is the target: 36pt was under
    // the floor, and this is a single-glyph affordance that cannot be padded by a
    // neighbour. 44dp square, still inset by Space.xs from the hero's corner.
    lensButton: {
      position: 'absolute',
      right: Space.xs,
      bottom: Space.xs,
      width: Control.hit,
      height: Control.hit,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.mediaOverlayScrim } });
}
