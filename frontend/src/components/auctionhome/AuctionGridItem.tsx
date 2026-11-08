import React from 'react';
import { AuctionGridCard } from '../auction';
import { resolveAuctionTiming } from '../../hooks/useServerClock';
import {
  resolvePriceLabel,
  resolveTimeLabel,
  resolveUrgency,
  formatFinalMinutesCountdown,
  type AuctionHomeItem } from '../../utils/auctionHomeLogic';
import type { FormatValueLockup } from '../../hooks/auctionhome';

/**
 * Shared auction grid card for the home surface — resolves timing, urgency
 * and the 1ZE/local value lockup once so search results, browse results,
 * the watching grid, the explore feed and the live continuation grid all
 * render the identical card treatment.
 *
 * `liveScope` forces the known-live presentation (`state="live"`,
 * `valueState="current"`) used inside the Live composition, where every
 * card is already scoped to live auctions.
 */
export function AuctionGridItem({
  item,
  secondClock,
  formatValueLockup,
  onPress,
  onToggleWatch,
  watchBusy,
  cardWidth,
  testID,
  liveScope }: {
  item: AuctionHomeItem;
  secondClock: number;
  formatValueLockup: FormatValueLockup;
  onPress: (auctionId: string) => void;
  /**
   * Watch toggle. Only wired when the surface's payload carries a per-card watched
   * flag (`item.isWatched`), which `/auctions/home` emits; a surface without that
   * fact passes nothing and the card renders no heart rather than a guess.
   */
  onToggleWatch?: (auctionId: string, nextWatched: boolean) => void;
  watchBusy?: boolean;
  cardWidth?: number;
  testID?: string;
  liveScope?: boolean;
}) {
  const timing = resolveAuctionTiming(item, secondClock);
  const urgency = resolveUrgency(timing);
  const valueLockup = formatValueLockup(item.currentBidGbp || item.startingBidGbp);
  const timeLabel = urgency === 'finalMinutes'
    ? formatFinalMinutesCountdown(timing.msToEnd)
    : resolveTimeLabel(timing);
  const effectiveState = liveScope
    ? 'live'
    : timing.effectiveState === 'live' ? 'live' : timing.effectiveState === 'upcoming' ? 'upcoming' : 'ended';
  const valueState = liveScope
    ? 'current'
    : effectiveState === 'ended' ? 'final' : effectiveState === 'upcoming' ? 'starting' : 'current';
  return (
    <AuctionGridCard
      title={item.title}
      imageUrl={item.imageUrl || null}
      brand={item.brand ?? null}
      izeText={valueLockup.izeText}
      localText={valueLockup.localText}
      valueState={valueState}
      priceLabel={resolvePriceLabel(item, timing)}
      bidCount={item.bidCount}
      watcherCount={item.watcherCount}
      countdownText={timeLabel}
      urgent={urgency === 'finalMinutes' || urgency === 'endingSoon'}
      state={effectiveState}
      viewerState={item.viewerState}
      onPress={() => onPress(item.id)}
      isWatched={onToggleWatch ? item.isWatched : undefined}
      onToggleWatch={onToggleWatch ? () => onToggleWatch(item.id, !item.isWatched) : undefined}
      watchBusy={watchBusy}
      cardWidth={cardWidth}
      testID={testID}
    />
  );
}
