import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, Radius, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { HorizontalRail } from '../HorizontalRail';
import { AnimatedPressable } from '../AnimatedPressable';
import { LookMasonryTile } from '../look/LookMasonryTile';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { LookApiItem } from '../../services/looksApi';

/** Rail card width — the saved-looks tile is a preview of the look, not the
 *  inventory grid's 3-column measure. */
const SAVED_LOOK_CARD_WIDTH = 132;

interface ClosetSavedLooksSectionProps {
  looks: LookApiItem[];
  /** First fetch in flight with nothing on screen yet. */
  isLoading: boolean;
  /** The fetch failed — with no cached looks this is an error, not empty. */
  hasError: boolean;
  onRetry: () => void;
  onPressLook: (lookId: string) => void;
  /** A confirmed unsave — the row leaves the rail immediately. */
  onUnsaved: (lookId: string) => void;
}

/**
 * Saved looks — the read-back of the look save, rendered as one compact rail
 * inside the Closet's Saved tab chrome.
 *
 * Why a rail and not a grid or a tab: the tab's inventory is the saved
 * products grid; saved looks are a secondary readout of the same save gesture
 * (the bookmark), so they get one scrollable row that scrolls away with the
 * chrome instead of competing with the grid or claiming a fifth tab. The
 * consolidation the department research argued for — saved looks live in the
 * Closet, not in a fourth curation system.
 *
 * The row is honest in every state: skeleton while the first read is in
 * flight, a quiet retry when the read failed (the products below are
 * unaffected), and a plain "no saved looks yet" when there are none — no
 * illustration for a routine absence.
 */
export function ClosetSavedLooksSection({
  looks,
  isLoading,
  hasError,
  onRetry,
  onPressLook,
  onUnsaved,
}: ClosetSavedLooksSectionProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('closet');

  if (isLoading && looks.length === 0) {
    return <ClosetSavedLooksSkeleton styles={styles} />;
  }

  if (hasError && looks.length === 0) {
    // The saved looks could not be read — the products grid below is a
    // separate slice and keeps working. Never claim the saves are gone.
    return (
      <View style={styles.errorRow}>
        <Text style={styles.errorText} accessibilityLiveRegion="polite">
          {t('savedLooks.errorBody')}
        </Text>
        <AnimatedPressable
          style={styles.retryBtn}
          activeOpacity={0.9}
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel={t('common:buttons.retry')}
        >
          <Text style={styles.retryText}>{t('common:buttons.retry')}</Text>
        </AnimatedPressable>
      </View>
    );
  }

  if (looks.length === 0) {
    // Quiet two-line absence — the save affordance is taught where it lives
    // (the look surfaces), not by an illustrated wall above the grid.
    return (
      <View style={styles.emptyBlock}>
        <Text style={styles.emptyTitle}>{t('savedLooks.emptyTitle')}</Text>
        <Text style={styles.emptyBody}>{t('savedLooks.emptyBody')}</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.sectionLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {t('savedLooks.sectionTitle')}
      </Text>
      <HorizontalRail
        contentContainerStyle={styles.railContent}
        accessibilityLabel={t('savedLooks.sectionTitle')}
      >
        {looks.map((look) => (
          // The tile resolves its cover from `width: 100%` + aspectRatio, so
          // the rail card needs a bounded-width wrapper — inside a horizontal
          // rail an unbounded parent would stretch or collapse the measure.
          <View key={look.id} style={styles.cardWrap}>
            <LookMasonryTile
              look={look}
              onPress={onPressLook}
              tileWidth={SAVED_LOOK_CARD_WIDTH}
              showSaveToggle
              onSavedChange={(lookId, saved) => {
                if (!saved) onUnsaved(lookId);
              }}
            />
          </View>
        ))}
      </HorizontalRail>
    </View>
  );
}

/** Skeleton that reserves the rail's final geometry — label line plus one row
 *  of tile-shaped placeholders, so data landing never shifts the grid below. */
function ClosetSavedLooksSkeleton({ styles }: { styles: ReturnType<typeof createStyles> }) {
  return (
    <View style={styles.container} accessibilityRole="progressbar" accessibilityLabel="Loading saved looks">
      <View style={styles.skeletonLabel} />
      <View style={styles.railContent}>
        {Array.from({ length: 4 }, (_, index) => (
          <View key={index} style={styles.skeletonCard} />
        ))}
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
  },
  sectionLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    marginBottom: Space.xs,
  },
  railContent: {
    gap: Space.sm,
    // The rail's first card sits on the chrome's keyline; the trailing pad
    // lets the last card clear the edge like every other rail in the app.
    paddingRight: Space.md,
  },
  // Saved-look card — the tile sizes itself from tileWidth inside this
  // bounded wrapper; the skeleton reserves the same geometry.
  cardWrap: {
    width: SAVED_LOOK_CARD_WIDTH,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    gap: Space.sm,
  },
  errorText: {
    flexShrink: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
  },
  retryBtn: {
    // The 44pt hit floor — named, not restated (controlGeometryContract).
    minHeight: Control.hit,
    justifyContent: 'center',
    paddingHorizontal: Space.xs,
  },
  retryText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.brand,
  },
  emptyBlock: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    gap: Space.xxs,
  },
  emptyTitle: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary,
  },
  emptyBody: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
  },
  skeletonLabel: {
    height: TypographyV2.meta.lineHeight,
    width: 96,
    // The hairline corner — the rung the token documents for a skeleton line.
    borderRadius: Radius.xs,
    backgroundColor: colors.surfaceAlt,
    marginBottom: Space.xs,
  },
  skeletonCard: {
    width: SAVED_LOOK_CARD_WIDTH,
    // 4:5 — the tile's default measure, and the tile's own corner rung, so
    // the skeleton reserves the exact geometry the loaded rail lands on.
    height: Math.round((SAVED_LOOK_CARD_WIDTH * 5) / 4),
    borderRadius: Radius.lg,
    backgroundColor: colors.surfaceAlt,
  },
});