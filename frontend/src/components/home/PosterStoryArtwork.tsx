import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Video, ResizeMode } from '../compat/Video';
import { CachedImage } from '../CachedImage';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';;
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { isVideoUri } from '../../utils/media';
import { safeValidateDocument, type CreatorDocument } from '../../creator/core/projectStore/composition';
import { resolveCoverPage } from '../../creator/core/projectStore/composition/coverSelection';
import { CreatorCanvas } from '../../creator/canvas/CreatorCanvas';
import { resolvePosterStoryCoverFrame, type PosterStory } from '../../services/postersApi';
import { useAppTranslation } from '../../i18n/useAppTranslation';

const POSTER_CARD_WIDTH = 76;
const POSTER_CARD_HEIGHT = 135;

export const PosterStoryArtwork = React.memo(function PosterStoryArtwork({ story }: { story: PosterStory }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('home');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const frame = resolvePosterStoryCoverFrame(story);
  const composition = React.useMemo<CreatorDocument | null>(() => {
    if (!story.compositionDocument) return null;
    const result = safeValidateDocument(story.compositionDocument);
    return result.success && result.data?.type === 'poster' ? result.data : null;
  }, [story.compositionDocument]);
  // The WYSIWYG path renders the authored composition — the cover page
  // when one was chosen, clamped into bounds, first page otherwise.
  const compositionPage = composition ? resolveCoverPage(composition) : null;

  if (composition && compositionPage) {
    return (
      <CreatorCanvas
        document={composition}
        page={compositionPage}
        canvasWidth={POSTER_CARD_WIDTH}
        canvasHeight={POSTER_CARD_HEIGHT}
        mode="preview"
      />
    );
  }

  const frameMediaUrl = frame?.mediaUrl ?? '';
  if (isVideoUri(frameMediaUrl)) {
    // A still poster is the right rail artwork — mounting a video player
    // per rail tile is wasteful, and processed mediaUrl is an m3u8
    // playlist. Fall back to the player only when no poster exists.
    if (frame?.posterUrl) {
      return <CachedImage uri={frame.posterUrl} style={styles.posterImage} contentFit="cover" priority="high" />;
    }
    return (
      <Video
        source={{ uri: frameMediaUrl }}
        style={styles.posterImage}
        resizeMode={ResizeMode.COVER}
        shouldPlay={false}
        isLooping
        isMuted
      />
    );
  }

  if (frame?.mediaUrl) {
    return <CachedImage uri={frame.mediaUrl} style={styles.posterImage} contentFit="cover" priority="high" />;
  }

  // Quiet text-only Poster preview — no decorative sparkle/orb. The caption
  // is the artwork when no media is available (audit: anti-AI art direction).
  const backgroundColor = frame?.backgroundColor ?? colors.surfaceAlt;
  return (
    <View style={[styles.posterTextArtwork, { backgroundColor }]}>
      <Text style={styles.posterTextArtworkCopy} numberOfLines={5} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {frame?.caption || t('poster.fallback')}
      </Text>
    </View>
  );
});

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  posterImage: {
    width: '100%',
    height: '100%' },
  posterTextArtwork: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.sm,
    gap: Space.xs },
  posterTextArtworkCopy: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.bold,
    textAlign: 'center',
    letterSpacing: TypographyV2.meta.letterSpacing },
});
