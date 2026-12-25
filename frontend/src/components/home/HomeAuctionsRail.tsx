/**
 * HomeAuctionsRail - the home surface's live-market entry block. eBay's home
 * and Vinted's both open with what is closing; this rail does the same, pulling
 * the server's own closing-soon projection (GET /auctions/home) into a
 * snap-scroll row of the canonical auction card.
 *
 * Honesty rules (the home rails' grammar, in auction clothing):
 *  - the rail renders ONLY when the server returns real lots - closing-soon
 *    first, falling back to live - and is absent, silently, when there are none;
 *  - the header names the truth it shows: "Ending soon" for the closing-soon
 *    window, "Live now" for the live fallback - never a closing-soon label over
 *    lots that are not closing soon;
 *  - every card fact (price standing, countdown, bid count, watchers) is resolved
 *    by the shared AuctionGridItem from the wire row, never re-derived or invented;
 *  - no watch heart is rendered here: the toggle needs per-card watched state and
 *    a busy flag this surface does not carry, and the card renders no heart rather
 *    than a guess (AuctionGridItem's own contract).
 *
 * The wire row (MarketAuction, nested seller) is mapped to the card surface's
 * AuctionHomeItem (flat seller, settlement timestamps) by toAuctionHomeItem - a
 * pure, field-for-field projection, nothing fabricated.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { HorizontalRail } from '../HorizontalRail';
import { AuctionGridItem } from '../auctionhome/AuctionGridItem';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useBucketedServerClock } from '../../hooks/useServerClock';
import { useAuctionValueLockup } from '../../hooks/auctionhome';
import { getAuctionHome, type MarketAuction } from '../../services/marketApi';
import type { AuctionHomeItem } from '../../utils/auctionHomeLogic';
import { COMMERCE_GRID_GEOMETRY } from '../commerce/tileGridGeometry';
import type { RootStackParamList } from '../../navigation/types';

/** Wire row -> card-surface view model. Field-for-field: the nested seller
 * projection is flattened, the two settlement timestamps the card contract
 * carries as optional are filled from the row's own values, and the cover image
 * falls back to '' (the card renders its plain placeholder - no fabricated
 * media). Nothing is invented. */
function toAuctionHomeItem(a: MarketAuction): AuctionHomeItem {
  return {
    id: a.id,
    listingId: a.listingId,
    sellerId: a.seller.id,
    sellerUsername: a.seller.username,
    sellerDisplayName: a.seller.displayName,
    sellerAvatarUrl: a.seller.avatarUrl,
    title: a.title,
    imageUrl: a.imageUrl ?? '',
    brand: a.brand,
    startsAt: a.startsAt,
    endsAt: a.endsAt,
    startingBidGbp: a.startingBidGbp,
    currentBidGbp: a.currentBidGbp,
    minimumNextBidGbp: a.minimumNextBidGbp,
    bidCount: a.bidCount,
    watcherCount: a.watcherCount,
    buyNowPriceGbp: a.buyNowPriceGbp,
    reservePriceGbp: a.reservePriceGbp,
    viewerState: a.viewerState,
    isWatched: a.isWatched,
    hasWinner: a.hasWinner,
    winnerBidderId: a.winnerBidderId,
    cancelledAt: a.cancelledAt ?? null,
    settledAt: a.settledAt ?? null,
    lifecycle: a.lifecycle,
    terminalReason: a.terminalReason,
    category: a.category,
    coverMedia: a.coverMedia,
    preBidCount: a.preBidCount,
  };
}

export function HomeAuctionsRail() {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { t } = useAppTranslation('home');
  const { formatValueLockup } = useAuctionValueLockup();
  const [items, setItems] = React.useState<MarketAuction[] | null>(null);
  // Which projection fed the rail - the header must name the truth it shows.
  const [isClosingSoon, setIsClosingSoon] = React.useState(false);
  const [serverNow, setServerNow] = React.useState<string | null>(null);
  // The bucketed clock is what the auction card's countdown resolves against
  // (second precision in the final minutes, minute otherwise) - same source
  // AuctionHomeScreen's cards read.
  const { secondClock } = useBucketedServerClock(serverNow);

  React.useEffect(() => {
    let mounted = true;
    getAuctionHome()
      .then((home) => {
        if (!mounted) return;
        setServerNow(home.serverNow);
        // Closing-soon first; live only as the fallback when nothing closes
        // soon. No lots at all -> the rail stays absent (items stays null).
        const closing = home.closingSoon ?? [];
        const useClosing = closing.length > 0;
        const rail = useClosing ? closing : (home.live ?? []);
        setIsClosingSoon(useClosing);
        setItems(rail.length > 0 ? rail : null);
      })
      .catch(() => {
        // A failed read renders nothing - never an empty section, never a
        // cached guess standing in for the market.
        if (mounted) setItems(null);
      });
    return () => {
      mounted = false;
    };
  }, []);

  if (!items || items.length === 0) return null;

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={styles.headerLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {isClosingSoon
            ? t('endingSoonAuctions', { defaultValue: 'Ending soon' })
            : t('liveNowAuctions', { defaultValue: 'Live now' })}
        </Text>
      </View>
      <HorizontalRail
        contentContainerStyle={styles.railContent}
        accessibilityLabel={isClosingSoon
          ? t('endingSoonRailA11y', { defaultValue: 'Auctions ending soon' })
          : t('liveNowRailA11y', { defaultValue: 'Live auctions' })}
      >
        {items.map((raw) => {
          const item = toAuctionHomeItem(raw);
          return (
            <AuctionGridItem
              key={item.id}
              item={item}
              secondClock={secondClock}
              formatValueLockup={formatValueLockup}
              cardWidth={COMMERCE_GRID_GEOMETRY.rail.tileWidth}
              onPress={(auctionId) => navigation.navigate('AuctionDetail', { auctionId })}
            />
          );
        })}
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
  });
