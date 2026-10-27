import React, { useMemo } from 'react';
import { Text, StyleSheet, AccessibilityActionEvent, AccessibilityActionInfo } from 'react-native';
import type { IoniconsGlyphName } from '../../theme/iconTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import {
  NotificationRowBase,
  NotificationThumbnail,
  NotificationStatusIcon,
  NotificationActionButton } from './NotificationRowBase';
import {
  Space,
  FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import {
  readPayloadNumber,
  readPayloadString,
  type NotificationEventV2 } from '../../services/notificationsApi';

// ---------------------------------------------------------------------------
// AuctionNotificationRow — auction lifecycle events
// ---------------------------------------------------------------------------
// Covers every NotificationEventType the registry assigns semanticRole
// 'auction' — one distinct glyph per lifecycle event, never a shared flag:
//   bid ledger   auction_bid · auction_prebid · auction_bid_retracted
//   live stakes  auction_outbid · live_outbid · auction_ending_soon
//   outcomes     auction_won (+ second-chance variant) · auction_sold
//   no sale      auction_reserve_not_met · auction_cancelled
//   settlement   auction_sold_awaiting_payment · auction_payment_expired
// Layout: urgency icon → current bid / status → object thumbnail + action button
// Action-required events show a clear primary action (e.g. "Bid again").
// ---------------------------------------------------------------------------

export interface AuctionNotificationRowProps {
  event: NotificationEventV2;
  time: string;
  aggregatedCount?: number;
  inAttentionSection?: boolean;
  onPress: () => void;
  onAction?: () => void;
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
}

export interface AuctionVisual {
  icon: IoniconsGlyphName;
  /** Accent key into ThemeColors — 'brand' carries the neutral/info events
   *  that have no outcome valence (same convention as CommerceNotificationRow). */
  accentKey: 'dangerText' | 'successText' | 'warningText' | 'brand';
  urgencyLabel: string;
  actionLabel: string;
}

/** The app's namespaced t — keys resolve against the notifications
 *  namespace (plus common), not the legacy flat translation namespace. */
type AppTFunction = ReturnType<typeof useAppTranslation>['t'];

/**
 * Resolve the glyph, accent and labels for an auction-role event.
 *
 * One metaphor per lifecycle event — the accent mirrors the outcome valence
 * (win → success, pending/defected → danger, informational/waiting → warning
 * or brand-neutral), matching the registry's attention level. Exported for
 * the glyph-map coverage test (auctionNotificationGlyphMap.test.ts).
 */
export function resolveAuctionVisual(
  event: Pick<NotificationEventV2, 'eventType' | 'payload'>,
  t: AppTFunction,
): AuctionVisual {
  const urgency = (key: string) => String(t(`rows.auction.${key}`));
  const action = (key: string) => String(t(`actions.${key}`));
  switch (event.eventType) {
    case 'auction_outbid':
      return { icon: 'trending-up-outline', accentKey: 'dangerText', urgencyLabel: urgency('outbid'), actionLabel: action('bidAgain') };
    case 'auction_won':
      // A second-chance offer reaches the next-highest bidder under eventType
      // 'auction_won' carrying payload.event 'auction_second_chance'
      // (backend workers/handlers/auctionSweepHandler.ts) — a podium finish
      // rather than the outright win, so it wears the medal, not the trophy.
      return readPayloadString(event.payload, 'event') === 'auction_second_chance'
        ? { icon: 'medal-outline', accentKey: 'successText', urgencyLabel: urgency('secondChance'), actionLabel: action('completePurchase') }
        : { icon: 'trophy-outline', accentKey: 'successText', urgencyLabel: urgency('won'), actionLabel: action('completePurchase') };
    case 'auction_ending_soon':
      return { icon: 'time-outline', accentKey: 'warningText', urgencyLabel: urgency('endingSoon'), actionLabel: action('placeBid') };
    case 'live_outbid':
      // A live-lot outbid routes to the live session, not AuctionDetail —
      // the action label names the real destination.
      return { icon: 'flash-outline', accentKey: 'dangerText', urgencyLabel: urgency('outbid'), actionLabel: action('bidAgain') };
    case 'auction_bid':
      // A new bid on the seller's lot — registry 'info' demand signal, so the
      // accent stays brand-neutral instead of an alarm colour.
      return { icon: 'hammer-outline', accentKey: 'brand', urgencyLabel: urgency('newBid'), actionLabel: action('viewAuction') };
    case 'auction_prebid':
      // Same 'info' demand signal as auction_bid (an absentee commitment on a
      // scheduled lot) — brand-neutral accent, bookmark for "registered early".
      return { icon: 'bookmark-outline', accentKey: 'brand', urgencyLabel: urgency('prebid'), actionLabel: action('viewAuction') };
    case 'auction_bid_retracted':
      return { icon: 'return-down-back-outline', accentKey: 'warningText', urgencyLabel: urgency('bidRetracted'), actionLabel: action('viewAuction') };
    case 'auction_cancelled':
      // Dead auction — a broken outcome for bidders and watchers, so the
      // accent is the failure colour (matches commerce's order_cancelled).
      return { icon: 'close-circle-outline', accentKey: 'dangerText', urgencyLabel: urgency('cancelled'), actionLabel: action('viewAuction') };
    case 'auction_reserve_not_met':
      // Ended below reserve — bids failed to climb, the mirror image of the
      // outbid trending-up mark.
      return { icon: 'trending-down-outline', accentKey: 'warningText', urgencyLabel: urgency('reserveNotMet'), actionLabel: action('viewAuction') };
    case 'auction_sold_awaiting_payment':
      // The buyer's payment window is still running — an hourglass, not a
      // settled mark (this is also the glyph the seller-side second-chance
      // notice 'auction_second_chance_seller' arrives under).
      return { icon: 'hourglass-outline', accentKey: 'warningText', urgencyLabel: urgency('awaitingPayment'), actionLabel: action('viewAuction') };
    case 'auction_payment_expired':
      // The payment deadline elapsed — the sale fell through or rolled into
      // a second-chance offer, so the accent is the failure colour.
      return { icon: 'timer-outline', accentKey: 'dangerText', urgencyLabel: urgency('paymentExpired'), actionLabel: action('viewAuction') };
    case 'auction_sold':
      // Terminal sale state — payment confirmed / Buy Now completed.
      return { icon: 'bag-check-outline', accentKey: 'successText', urgencyLabel: urgency('sold'), actionLabel: action('viewAuction') };
    default:
      // Forward-compat: a registry member added after this map still renders
      // a generic mark rather than crashing the row.
      return { icon: 'flag-outline', accentKey: 'warningText', urgencyLabel: urgency('update'), actionLabel: action('viewAuction') };
  }
}

export function AuctionNotificationRow({
  event,
  time,
  aggregatedCount,
  inAttentionSection = false,
  onPress,
  onAction,
  accessibilityActions,
  onAccessibilityAction }: AuctionNotificationRowProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const { currencySymbol } = useFormattedPrice();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const visual = useMemo(() => resolveAuctionVisual(event, t), [event, t]);
  const accentColor = colors[visual.accentKey] ?? colors.brand;
  const isUnread = !event.readAt;

  const objectLabel = event.objectRef?.label ?? t('rows.auction.theAuction');
  const objectImage = event.objectRef?.imageUrl ?? event.imageUrl ?? undefined;

  // Structured bid data from the payload — never from prose text.
  const currentBid = readPayloadNumber(event.payload, 'currentBidGbp') ?? readPayloadNumber(event.payload, 'currentBid');
  const minimumNextBid = readPayloadNumber(event.payload, 'minimumNextBidGbp') ?? readPayloadNumber(event.payload, 'minimumNextBid');
  const currency = readPayloadString(event.payload, 'currency') ?? currencySymbol;

  const bidAmount = currentBid != null
    ? `${currency}${currentBid.toFixed(2)}`
    : minimumNextBid != null
      ? `${currency}${minimumNextBid.toFixed(2)}`
      : null;
  const bidPrefix = currentBid != null
    ? t('rows.auction.currentBid')
    : minimumNextBid != null
      ? t('rows.auction.nextBid')
      : null;

  // Deduplicate title vs body: Avoid repeating "Auction won" in both lines.
  const titleText = event.title || visual.urgencyLabel;
  const rawBody = event.body?.trim();
  const description = rawBody && rawBody !== titleText
    ? rawBody
    : objectLabel && objectLabel !== t('rows.auction.theAuction')
      ? objectLabel
      : event.objectRef?.label ?? t('rows.auction.update');

  const accessibilityLabel = `${isUnread ? t('a11y.unread') : ''}${event.requiresAction ? t('a11y.actionRequired') : ''}${event.actorRef?.displayName ? `${event.actorRef.displayName}. ` : ''}${titleText} on ${objectLabel}${bidAmount ? `. ${bidPrefix} ${bidAmount}` : ''}. ${time}${event.requiresAction ? `. ${t('a11y.button', { label: visual.actionLabel })}` : ''}`;

  const leading = (
    <NotificationStatusIcon
      icon={visual.icon}
      accentColor={accentColor}
    />
  );

  const trailing = event.requiresAction ? (
    <NotificationActionButton
      label={visual.actionLabel}
      onPress={onAction ?? onPress}
      colors={colors}
      variant="primary"
    />
  ) : objectImage ? (
    <NotificationThumbnail
      uri={objectImage}
      colors={colors}
      fallbackIcon="trophy-outline"
      size={44}
    />
  ) : undefined;

  return (
    <NotificationRowBase
      event={event}
      time={time}
      aggregatedCount={aggregatedCount}
      inAttentionSection={inAttentionSection}
      onPress={onPress}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      leading={leading}
      trailing={trailing}
      accessibilityLabel={accessibilityLabel}
    >
      <Text style={[styles.title, isUnread && styles.titleUnread]} numberOfLines={1}>
        {titleText}
      </Text>
      <Text style={styles.body} numberOfLines={2}>
        {description}
      </Text>
      {bidAmount ? (
        <Text style={styles.bidAmount} numberOfLines={1}>
          {bidPrefix} {bidAmount}
        </Text>
      ) : null}
    </NotificationRowBase>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    title: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      flexShrink: 1 },
    titleUnread: {
      color: colors.textPrimary,
      fontFamily: FontFamily.semibold },
    body: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary,
      lineHeight: TypographyV2.body.lineHeight },
    bidAmount: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary,
      lineHeight: TypographyV2.body.lineHeight,
      fontVariant: ['tabular-nums'],
      marginTop: Space.xs / 2 } });
}
