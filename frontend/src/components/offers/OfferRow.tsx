import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';

import { Space, Radius, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import type { IoniconsGlyphName } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { ListingOffer, ListingOfferStatus } from '../../services/listingOffersApi';
import { isLikerOffer, offerAuthorId } from './offerChains';

type AppTFunction = ReturnType<typeof useAppTranslation>['t'];

export type OfferRowAction = 'accept' | 'counter' | 'decline' | 'cancel';

/**
 * Effective display status. The backend expires offers lazily on write/read
 * of specific resources, so a `pending` row whose `expiresAt` has already
 * passed must render as expired — and must not offer actions the server
 * would reject with 410.
 */
export function effectiveOfferStatus(offer: ListingOffer, nowMs: number): ListingOfferStatus {
  if (offer.status === 'pending' && Date.parse(offer.expiresAt) <= nowMs) {
    return 'expired';
  }
  return offer.status;
}

/**
 * Actions derived from the server's actual authorization rules
 * (POST /offers/:id/accept|decline|cancel|counter):
 *   - The participant who did NOT author the pending offer may accept —
 *     the seller accepts a buyer's offer; the buyer accepts a seller's
 *     counter (`offered_by_user_id !== actor` is the server's own check).
 *   - Only the seller can decline; only the buyer can cancel — cancel is
 *     the buyer's exit whether or not the pending offer is theirs. Decline
 *     on the seller's OWN pending counter retracts it (the server's only
 *     check is `seller_id === actor`).
 *   - Either participant can counter, but only when the pending offer was
 *     made by the OTHER party.
 */
export function resolveOfferActions(
  offer: ListingOffer,
  currentUserId: string | undefined,
  nowMs: number,
): OfferRowAction[] {
  if (!currentUserId) return [];
  if (effectiveOfferStatus(offer, nowMs) !== 'pending') return [];
  const isSeller = offer.sellerId === currentUserId;
  const isBuyer = offer.buyerId === currentUserId;
  const ownMove = offerAuthorId(offer) === currentUserId;
  if (isSeller && !ownMove) return ['accept', 'counter', 'decline'];
  if (isBuyer && !ownMove) return ['accept', 'counter', 'cancel'];
  if (isBuyer && ownMove) return ['cancel'];
  if (isSeller && ownMove) return ['decline'];
  return [];
}

/**
 * The en.json `offers:` key behind each action button, actor-aware.
 * A 'cancel' the buyer fires on a pending offer they did NOT author is a
 * decline in the server's contract (POST /offers/:id/cancel is buyer-only
 * and works on any pending row where they are buyer_id) — the label must
 * say "Decline", not "Cancel offer". Retracting your own pending move is
 * "Withdraw" for a seller counter and "Cancel offer" for a buyer's own.
 */
export function offerActionCopyKey(
  action: OfferRowAction,
  ownMove: boolean,
): 'offers:action.accept' | 'offers:action.counter' | 'offers:action.decline' | 'offers:action.withdraw' | 'offers:action.cancel' {
  switch (action) {
    case 'accept':
      return 'offers:action.accept';
    case 'counter':
      return 'offers:action.counter';
    case 'decline':
      // Retracting your own counter is a withdrawal, not a rejection.
      return ownMove ? 'offers:action.withdraw' : 'offers:action.decline';
    case 'cancel':
      return ownMove ? 'offers:action.cancel' : 'offers:action.decline';
  }
}

export type OfferStatusCopyKey =
  | 'offers:status.pending'
  | 'offers:status.accepted'
  | 'offers:status.declined'
  | 'offers:status.expired'
  | 'offers:status.cancelled'
  | 'offers:status.countered';

/** The single source mapping each contract status to its copy key. */
export function offerStatusCopyKey(status: ListingOfferStatus): OfferStatusCopyKey {
  switch (status) {
    case 'accepted':
      return 'offers:status.accepted';
    case 'declined':
      return 'offers:status.declined';
    case 'expired':
      return 'offers:status.expired';
    case 'cancelled':
      return 'offers:status.cancelled';
    case 'countered':
      return 'offers:status.countered';
    case 'pending':
    default:
      return 'offers:status.pending';
  }
}

export function formatOfferTimeLeft(expiresAt: string, nowMs: number, t: AppTFunction): string {
  const ms = Date.parse(expiresAt) - nowMs;
  if (!Number.isFinite(ms) || ms <= 0) return t('offers:status.expired');
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return t('offers:row.minutesLeft', { count: Math.max(1, minutes) });
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return t('offers:row.hoursMinutesLeft', { hours, minutes: minutes % 60 });
  const days = Math.floor(hours / 24);
  return t('offers:row.daysHoursLeft', { days, hours: hours % 24 });
}

export interface OfferRowProps {
  offer: ListingOffer;
  /** 'received' — the viewer sells the listing; 'sent' — the viewer buys. */
  direction: 'received' | 'sent';
  currentUserId: string | undefined;
  /** Resolved listing title; undefined while the record is loading. */
  listingTitle?: string | null;
  listingImageUri?: string | null;
  /** Resolved counterparty display name, or an honest role fallback. */
  counterpartyLabel: string;
  /**
   * Pre-computed "£18 you · £24 Alice" line for the rounds before this
   * row in its counter chain (see offerChains.chainHistorySummary).
   * Null when the row opens the negotiation.
   */
  chainSummary?: string | null;
  /** Shared clock from the parent screen so all rows tick together. */
  nowMs: number;
  /** True while a mutation for this offer is in flight. */
  isActing: boolean;
  onPress: (offer: ListingOffer) => void;
  onAction: (offer: ListingOffer, action: OfferRowAction) => void;
}

/**
 * Flat offer row for the Offers surface. Hairline-separated list row —
 * no card, no pill chrome. Status is a single glyph + word in a semantic
 * colour; money is tabular-nums; expiry counts down against a shared clock.
 * The meta line names the actor who made this move (the server returns a
 * row per counter round, so "who" is data, not direction), and a second
 * muted line carries the prior rounds when this row sits on a chain.
 */
export function OfferRow({
  offer,
  direction,
  currentUserId,
  listingTitle,
  listingImageUri,
  counterpartyLabel,
  chainSummary,
  nowMs,
  isActing,
  onPress,
  onAction,
}: OfferRowProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('offers');
  const { formatFromFiat } = useFormattedPrice();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const status = effectiveOfferStatus(offer, nowMs);
  const tone = statusTone(status, colors);
  const statusWord = t(offerStatusCopyKey(status));
  const actions = resolveOfferActions(offer, currentUserId, nowMs);
  const ownMove = offerAuthorId(offer) === currentUserId;
  const amount = formatFromFiat(offer.offerPriceGbp, 'GBP', { displayMode: 'fiat' });
  const authorLabel = ownMove ? t('offers:role.you') : counterpartyLabel;
  const timeLeft = status === 'pending' ? formatOfferTimeLeft(offer.expiresAt, nowMs, t) : null;
  const awaitingMyResponse = !ownMove;

  const metaParts: string[] = [authorLabel];
  if (offer.counterRound > 0) metaParts.push(t('offers:row.round', { round: offer.counterRound }));
  if (status === 'pending' && !awaitingMyResponse) metaParts.push(t('offers:row.awaitingReply'));
  if (status === 'accepted' && offer.orderId) metaParts.push(t('offers:row.orderPlaced'));
  if (isLikerOffer(offer)) metaParts.push(t('offers:row.privateOffer'));

  const a11y = `${listingTitle ?? t('offers:row.listingFallback')} — ${direction === 'received' ? t('offers:row.from') : t('offers:row.to')} ${counterpartyLabel}, offer ${amount}, ${statusWord}, ${metaParts.join(', ')}${timeLeft ? `, ${timeLeft}` : ''}`;

  return (
    <View style={styles.row}>
      <AnimatedPressable
        style={styles.rowMain}
        onPress={() => onPress(offer)}
        disabled={isActing}
        activeOpacity={0.7}
        scaleValue={0.99}
        hapticFeedback={isActing ? undefined : "light"}
        accessibilityRole="button"
        accessibilityLabel={a11y}
        accessibilityHint={t('offers:row.openHint')}
        accessibilityState={{ disabled: isActing }}
      >
        {listingImageUri ? (
          <CachedImage uri={listingImageUri} style={styles.thumb} contentFit="cover" />
        ) : (
          <View style={[styles.thumb, styles.thumbFallback]} accessible={false}>
            <AppIcon name="pricetag-outline" size="lg" color="textMuted" />
          </View>
        )}
        <View style={styles.body}>
          <Text style={styles.title} numberOfLines={1}>
            {listingTitle ?? t('offers:row.listingFallback')}
          </Text>
          <View style={styles.metaRow}>
            <AppIcon name={tone.icon} size="micro" color={tone.color} accessible={false} />
            <Text style={[styles.metaStatus, { color: tone.color }]}>{statusWord}</Text>
            <Text style={styles.meta} numberOfLines={1}>
              {` · ${metaParts.join(' · ')}`}
            </Text>
          </View>
          {chainSummary ? (
            <Text style={styles.history} numberOfLines={1}>
              {`${t('offers:row.historyLabel')} ${chainSummary}`}
            </Text>
          ) : null}
        </View>
        <View style={styles.trailing}>
          <Text style={styles.amount} numberOfLines={1}>{amount}</Text>
          {timeLeft ? (
            <Text style={[styles.expiry, { color: expiryToneColor(offer.expiresAt, nowMs, colors) }]}>
              {timeLeft}
            </Text>
          ) : null}
        </View>
      </AnimatedPressable>

      {actions.length > 0 ? (
        <View style={styles.actionsRow}>
          {actions.map((action) => {
            const label = t(offerActionCopyKey(action, ownMove));
            return (
              <Pressable
                key={action}
                style={({ pressed }) => [styles.actionBtn, pressed && styles.actionBtnPressed]}
                onPress={() => onAction(offer, action)}
                disabled={isActing}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={`${label} — ${listingTitle ?? t('offers:row.listingFallback')}, ${amount}`}
                accessibilityState={{ disabled: isActing, busy: isActing }}
              >
                <Text
                  style={[
                    styles.actionText,
                    action === 'accept' && { color: colors.brand, fontFamily: TypographyV2.bodyStrong.fontFamily },
                    action === 'counter' && { color: colors.textPrimary },
                    (action === 'decline' || action === 'cancel') && { color: colors.textSecondary },
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

// ── helpers ────────────────────────────────────────────────────────────

function statusTone(
  status: ListingOfferStatus,
  colors: ThemeColors,
): { color: string; icon: IoniconsGlyphName } {
  switch (status) {
    case 'accepted':
      return { color: colors.successText, icon: 'checkmark-circle-outline' };
    case 'declined':
      return { color: colors.textMuted, icon: 'close-circle-outline' };
    case 'expired':
      return { color: colors.warningText, icon: 'time-outline' };
    case 'cancelled':
      return { color: colors.textMuted, icon: 'remove-circle-outline' };
    case 'countered':
      return { color: colors.brand, icon: 'swap-horizontal-outline' };
    case 'pending':
    default:
      return { color: colors.textSecondary, icon: 'hourglass-outline' };
  }
}

function expiryToneColor(expiresAt: string, nowMs: number, colors: ThemeColors): string {
  const ms = Date.parse(expiresAt) - nowMs;
  if (!Number.isFinite(ms) || ms <= 0) return colors.textMuted;
  if (ms <= 60 * 60 * 1000) return colors.dangerText;
  if (ms <= 12 * 60 * 60 * 1000) return colors.warningText;
  return colors.textMuted;
}

// ── styles ─────────────────────────────────────────────────────────────

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    row: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    rowMain: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.smMd,
      paddingHorizontal: Space.md,
      paddingVertical: Space.smMd,
      minHeight: Control.row + Space.md,
    },
    thumb: {
      width: 44,
      height: 44,
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt,
    },
    thumbFallback: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    body: {
      flex: 1,
      gap: Space.xxs,
      minWidth: 0,
    },
    title: {
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
    },
    metaStatus: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
    },
    meta: {
      flexShrink: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary,
    },
    history: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    trailing: {
      alignItems: 'flex-end',
      gap: Space.xxs,
    },
    amount: {
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    expiry: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      fontVariant: ['tabular-nums'],
    },
    actionsRow: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: Space.lg,
      paddingHorizontal: Space.md,
      paddingBottom: Space.xs,
    },
    actionBtn: {
      minHeight: Control.row,
      justifyContent: 'center',
      paddingHorizontal: Space.xs,
    },
    actionBtnPressed: {
      opacity: 0.6,
    },
    actionText: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
    },
  });
