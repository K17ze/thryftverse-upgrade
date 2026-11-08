import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { formatTime } from '../../utils/dateFormat';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { resolveOrderHoldNotice } from '../../utils/orderDetailLogic';
import { getReservationNoticeState } from '../checkout/checkoutViewModels';
import type { CommerceOrder } from '../../services/commerceApi';

// Tick cadence — used only for payloads that carry no server answer about the
// hold (older backends). When the payload does answer, no clock is being
// polled: the notice shows the clock time the hold ends, not a live countdown,
// and the liveness decision belongs to the server that owns the deadline.
const NOTICE_TICK_MS = 15_000;

export interface OrderHoldNoticeProps {
  /** Raw order status — the notice only exists on an unpaid order. */
  status: string | undefined;
  /** Server-issued hold deadline (order.checkoutExpiresAt). */
  expiresAt: string | null | undefined;
  /** Live reservation status — server truth for whether the hold stands.
   *  'expired'/'cancelled' render as lapsed even if the clock disagrees;
   *  'converted' means the hold became the sale (unreachable on a created
   *  order) and renders nothing. */
  reservationStatus: CommerceOrder['reservationStatus'];
  /** Server truth about the deadline itself, decided by the database clock in
   *  the same payload. Null/undefined on older payloads: the device clock is
   *  consulted as a fallback, never as the authority. */
  reservationExpired: CommerceOrder['reservationExpired'];
  isBuyer: boolean;
}

/**
 * Checkout-hold deadline on the order surface — the "how long do I have to
 * pay" answer a 'created' order owes the buyer, and the release signal the
 * seller is waiting on. Rendered from the reservation contract GET
 * /orders/:id serializes (checkoutExpiresAt + reservationStatus +
 * reservationExpired); absent fields render nothing rather than a guessed
 * deadline.
 */
function OrderHoldNoticeBase({
  status,
  expiresAt,
  reservationStatus,
  reservationExpired,
  isBuyer,
}: OrderHoldNoticeProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const serverAnswered = reservationExpired !== undefined && reservationExpired !== null;
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (serverAnswered) return;
    const id = setInterval(() => setNowMs(Date.now()), NOTICE_TICK_MS);
    return () => clearInterval(id);
  }, [serverAnswered]);

  const clockState = serverAnswered ? null : getReservationNoticeState(expiresAt, nowMs);
  const state = resolveOrderHoldNotice(
    status ?? '',
    reservationStatus,
    reservationExpired,
    clockState
  );
  if (!state) return null;
  // 'held' needs a deadline to name. The server can report a live hold on an
  // order that took no reservation TTL; the honest render is nothing, not a
  // time invented from an absent field.
  if (state === 'held' && !expiresAt) return null;

  const lapsed = state === 'lapsed';
  const message = lapsed
    ? t(isBuyer ? 'order.holdBuyerLapsed' : 'order.holdSellerLapsed')
    : t(isBuyer ? 'order.holdBuyerUntil' : 'order.holdSellerUntil', {
        time: formatTime(expiresAt!),
      });

  return (
    <View
      style={styles.row}
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={message}
    >
      <AppIcon
        name="clock"
        size={IconSize.xs}
        color={lapsed ? 'warningText' : 'textMuted'}
        accessible={false}
      />
      <Text
        style={[styles.text, { color: lapsed ? colors.warningText : colors.textMuted }]}
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
      >
        {message}
      </Text>
    </View>
  );
}

export const OrderHoldNotice = React.memo(OrderHoldNoticeBase);
OrderHoldNotice.displayName = 'OrderHoldNotice';

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xxs,
  },
  text: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    fontVariant: ['tabular-nums'],
  },
});
