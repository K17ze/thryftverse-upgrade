import React from 'react';
import { AuctionGridCard } from '../auction';
import { valueStateForStanding } from '../auction/AuctionValueLockup';
import { resolveAuctionTiming, type AuctionEffectiveState } from '../../hooks/useServerClock';
import {
  resolvePriceAmount,
  resolvePriceLabel,
  resolvePriceStanding,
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
 * `liveScope` presents the lot as live (`state="live"`) because the Live composition has
 * already scoped its cards to live auctions; the price standing is resolved under that
 * presentation rather than guessed at by the card.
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
  // The state this card is presenting. The Live composition already scoped its lots to live
  // auctions, so it says so; everywhere else the resolved state is the card's state.
  const presentedState: AuctionEffectiveState = liveScope ? 'live' : timing.effectiveState;
  const standing = resolvePriceStanding(item, { effectiveState: presentedState });
  // The number is the number the standing describes. The `||` fallback that used to sit here is
  // the exact thing resolvePriceAmount exists to forbid: a lot whose bids were retracted has a
  // bid count and a zeroed current bid, and must not print its opening ask under a current word.
  const valueLockup = formatValueLockup(resolvePriceAmount(item));
  const timeLabel = urgency === 'finalMinutes'
    ? formatFinalMinutesCountdown(timing.msToEnd)
    : resolveTimeLabel(timing);
  const effectiveState = liveScope
    ? 'live'
    : timing.effectiveState === 'live' ? 'live' : timing.effectiveState === 'upcoming' ? 'upcoming' : 'ended';
  return (
    <AuctionGridCard
      title={item.title}
      imageUrl={item.imageUrl || null}
      brand={item.brand ?? null}
      category={item.category ?? null}
      coverMedia={item.coverMedia ?? null}
      primaryText={valueLockup.primaryText}
      equivalentText={valueLockup.equivalentText}
      valueState={valueStateForStanding(standing)}
      priceLabel={resolvePriceLabel(standing)}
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
