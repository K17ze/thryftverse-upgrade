import React from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { ClosetBoardCard } from './ClosetBoardCard';
import { SkeletonLoader } from '../SkeletonLoader';
import { FeedLayout, Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { BoardItem } from './boardItems';

export type { BoardItem } from './boardItems';

interface MoodboardCollectionGridProps {
  boards: BoardItem[];
  onPressBoard: (id: string) => void;
  emptyComponent?: React.ReactNode;
  /** Same-slot loading skeleton — the grid owns its geometry, so the
   *  skeleton reserves the live card shape instead of full-width blocks
   *  that jump when boards populate. */
  isLoading?: boolean;
}

export function MoodboardCollectionGrid({
  boards,
  onPressBoard,
  emptyComponent,
  isLoading = false,
}: MoodboardCollectionGridProps) {
  const { width: screenWidth } = useWindowDimensions();
  /* The grid owns the column count and the tile width, at the gutters this
     container actually applies, and passes the width down. Each card used to
     derive its own `(window − Space.lg)/2` from the window while sitting in a box
     inset by 2×`Space.md` with an 8pt gap — two of them measured `window − 16`
     against `window − 32` available, so the board grid rendered one card per row
     at every phone width. */
  const columns = FeedLayout.columnsFor(screenWidth);
  const cardWidth = FeedLayout.tileWidth(screenWidth, columns, Space.md);
  if (isLoading && boards.length === 0) {
    return <BoardsGridSkeleton cardWidth={cardWidth} />;
  }
  if (boards.length === 0) {
    return <>{emptyComponent}</>;
  }

  return (
    <View style={styles.grid}>
      {boards.map((board, index) => (
        <ClosetBoardCard
          key={board.id}
          title={board.title}
          itemCount={board.itemCount}
          covers={board.covers}
          updatedAt={board.updatedAt}
          isPrivate={board.isPrivate}
          onPress={() => onPressBoard(board.id)}
          index={index}
          width={cardWidth}
        />
      ))}
    </View>
  );
}

/**
 * Same-slot skeleton for the board grid: the live card is a square collage
 * with a title + meta block under it, so the skeleton reserves the square at
 * the real cardWidth (the grid's own column ladder) plus two text rungs —
 * the anatomy the card populates into, rung for rung.
 */
function BoardsGridSkeleton({ cardWidth, count = 6 }: { cardWidth: number; count?: number }) {
  return (
    <View style={styles.grid} accessibilityLabel="Loading boards">
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ width: cardWidth, gap: Space.xs }}>
          {/* Default skeleton surface — same grammar as the looks grid's
              skeleton; no per-grid recolour. */}
          <SkeletonLoader width={cardWidth} height={cardWidth} borderRadius={Radius.xl} />
          <SkeletonLoader width="70%" height={TypographyV2.body.lineHeight} borderRadius={Radius.sm} />
          <SkeletonLoader width="45%" height={TypographyV2.meta.lineHeight} borderRadius={Radius.sm} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: FeedLayout.gridGap,
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
  },
});