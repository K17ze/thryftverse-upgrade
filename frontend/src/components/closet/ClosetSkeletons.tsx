import React from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { SkeletonLoader } from '../SkeletonLoader';
import { FeedLayout, Space, Radius, AspectRatio } from '../../theme/designTokens';

// ── Inventory skeleton geometry — the same cell model ClosetMediaGrid lays
//    out: the grid's content inset, a half-gutter pad inside each cell, and
//    FeedLayout.tileWidth for the visible tile. The skeleton is rendered as
//    the grid's own empty body, so it inherits the grid's content box and
//    must not add its own rails — the placeholders land on the exact
//    columns and widths the saved grid will occupy (AGENTS.md §14, §16). ──
const SKEL_COLUMNS = 3;
const SKEL_GAP = FeedLayout.gridGap;
const SKEL_CELL_PAD = SKEL_GAP / 2;

// ── Board card skeleton geometry — matches ClosetBoardCard 2-column grid ──
const BOARD_COLS = 2;
const BOARD_GAP = Space.sm;

/** 3-column media grid loading skeleton (Saved / Wishlist tabs). */
export function ClosetMosaicSkeleton() {
  const { width: SCREEN_W } = useWindowDimensions();
  const tileW = FeedLayout.tileWidth(SCREEN_W, SKEL_COLUMNS);
  const tileH = tileW / AspectRatio.portrait;
  const columnW = (SCREEN_W - FeedLayout.gridContentInset * 2) / SKEL_COLUMNS;
  return (
    <View style={styles.wrap}>
      {[0, 1].map((rowIdx) => (
        <View key={rowIdx} style={styles.row}>
          {Array.from({ length: SKEL_COLUMNS }, (_, colIdx) => (
            <View key={colIdx} style={[styles.cell, { width: columnW }]}>
              <SkeletonLoader width={tileW} height={tileH} borderRadius={Radius.xl} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** 2-column board card loading skeleton (Collections tab). */
export function ClosetBoardSkeleton() {
  const { width: SCREEN_W } = useWindowDimensions();
  const cardW = (SCREEN_W - Space.xl - BOARD_GAP) / BOARD_COLS;
  const cardH = cardW / AspectRatio.portrait + 8;
  return (
    <View style={styles.boardWrap}>
      <View style={styles.row}>
        <SkeletonLoader width={cardW} height={cardH} borderRadius={Radius.lg} />
        <SkeletonLoader width={cardW} height={cardH} borderRadius={Radius.lg} />
      </View>
      <View style={styles.row}>
        <SkeletonLoader width={cardW} height={cardH} borderRadius={Radius.lg} />
        <SkeletonLoader width={cardW} height={cardH} borderRadius={Radius.lg} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    // No rails of its own: the skeleton renders inside the grid's content
    // box, which already carries the 12pt inset that resolves to the 16pt
    // keyline once the cell pad is added.
    gap: SKEL_GAP,
    marginTop: Space.sm },
  row: {
    flexDirection: 'row' },
  cell: {
    paddingHorizontal: SKEL_CELL_PAD },
  boardWrap: {
    paddingHorizontal: Space.md,
    gap: BOARD_GAP,
    marginTop: Space.sm } });
