import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { FeedLayout, Space } from '../../theme/designTokens';
import { getSlotPluralLabel, type OutfitSlot, type StyleItem } from '../../services/styleGraph';
import { EmptyState } from '../EmptyState';
import { T } from '../ui/Text';
import { OutfitBuilderItemThumb } from './OutfitBuilderItemThumb';

export interface OutfitBuilderItemSectionProps {
  activeSlot: OutfitSlot;
  slotItems: StyleItem[];
  selectedItemId: string | undefined;
  onToggleItem: (item: StyleItem) => void;
  screenWidth: number;
}

/** Section header + item grid for the active slot (with its own per-slot empty
 *  state). The grid columns and tile width come from the published feed owner at
 *  the insets this section actually applies. */
function OutfitBuilderItemSectionImpl({
  activeSlot,
  slotItems,
  selectedItemId,
  onToggleItem,
  screenWidth }: OutfitBuilderItemSectionProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(), []);
  /* `grid` insets by Space.md on both sides and gaps by the published cell gutter.
     The thumb used to size itself `(screenWidth − Space.lg)/2` from a screen width
     it was handed, so two of them measured `screenWidth − 24` against a
     `screenWidth − 32` content box and the "2-column item grid" this file documents
     could only ever lay out one column — on every phone width. */
  const columns = FeedLayout.columnsFor(screenWidth);
  const thumbWidth = FeedLayout.tileWidth(screenWidth, columns, Space.md);
  return (
    <>
      {/* Section Header */}
      <View style={styles.sectionHeader}>
        <T.Title2 color={colors.textPrimary}>{getSlotPluralLabel(activeSlot)}</T.Title2>
        <T.Meta color={colors.textMuted}>{slotItems.length} items</T.Meta>
      </View>

      {/* Item Grid */}
      {slotItems.length === 0 ? (
        <EmptyState
          icon="shirt-outline"
          title="No items"
          subtitle={`You don't have any ${getSlotPluralLabel(activeSlot).toLowerCase()} in your closet yet.`}
        />
      ) : (
        <View style={styles.grid}>
          {slotItems.map((item) => (
            <View key={item.id}>
              <OutfitBuilderItemThumb
                item={item}
                onPress={() => onToggleItem(item)}
                isSelected={selectedItemId === item.id}
                thumbWidth={thumbWidth}
              />
            </View>
          ))}
        </View>
      )}
    </>
  );
}

export const OutfitBuilderItemSection = React.memo(OutfitBuilderItemSectionImpl);

function createStyles() {
  return StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: Space.md,
    marginBottom: Space.sm },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: FeedLayout.gridGap,
    paddingHorizontal: Space.md } });
}
