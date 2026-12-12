import React from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { EmptyState } from '../EmptyState';
import { AppButton } from '../ui/AppButton';
import { FlagshipEmptyGraphic } from '../flagship';
import { OutfitCard } from '../outfit/OutfitCard';
import { FeedLayout, Space } from '../../theme/designTokens';
import type { ClosetOutfitLike } from '../../domain/closet';
import { closetStyles } from './closetStyles';

type OutfitCardData = ClosetOutfitLike & { thumbs: string[] };

interface ClosetOutfitsSectionProps {
  outfits: OutfitCardData[];
  /** True when the user has no outfits at all (vs. an empty search result). */
  hasAnyOutfits: boolean;
  searchQuery: string;
  onCreateOutfit: () => void;
  onPressOutfit: () => void;
  onLongPressOutfit: (outfit: OutfitCardData) => void;
}

/** Outfits tab body — 2-column outfit cards over the two empty states. */
export function ClosetOutfitsSection({
  outfits,
  hasAnyOutfits,
  searchQuery,
  onCreateOutfit,
  onPressOutfit,
  onLongPressOutfit,
}: ClosetOutfitsSectionProps) {
  const { colors } = useAppTheme();
  const { width: SCREEN_W } = useWindowDimensions();
  /* `outfitsGrid` insets itself by Space.md on both sides with a Space.sm gap, so
     the tile width has to be resolved against those gutters. It used to be
     `(SCREEN_W − Space.lg)/2`, which is 16pt wider than the content box can hold
     two of — so the outfit grid rendered one card per row with the whole right
     half of the viewport empty, and it did that on every phone width. */
  const columns = FeedLayout.columnsFor(SCREEN_W);

  if (outfits.length === 0) {
    if (!hasAnyOutfits) {
      return (
        <EmptyState
          graphic={<FlagshipEmptyGraphic variant="bag" size={120} />}
          title="No outfits yet"
          subtitle="Combine items from your closet into styled outfits."
          ctaLabel="Create Outfit"
          onCtaPress={onCreateOutfit}
        />
      );
    }
    return (
      <EmptyState
        icon="search-outline"
        title="No outfits found"
        subtitle={`No outfits matching "${searchQuery}".`}
      />
    );
  }

  return (
    <>
      <View style={closetStyles.outfitsGrid}>
        {outfits.map((outfit) => (
          <OutfitCard
            key={outfit.id}
            name={outfit.name}
            itemIds={outfit.itemIds}
            thumbnailUris={outfit.thumbs}
            backgroundColor={outfit.backgroundColor}
            onPress={onPressOutfit}
            onLongPress={() => onLongPressOutfit(outfit)}
            style={{ width: FeedLayout.tileWidth(SCREEN_W, columns, Space.md) }}
          />
        ))}
      </View>
      <AppButton
        title="Create Outfit"
        icon={<AppIcon concept="add" size="sm" color={colors.background} decorative />}
        onPress={onCreateOutfit}
        style={closetStyles.createCollectionBtn}
      />
    </>
  );
}
