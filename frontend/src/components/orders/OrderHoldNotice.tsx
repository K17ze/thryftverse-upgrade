import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { formatTime } from '../../utils/dateFormat';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { resolveOrderHoldNotice } from '../../utils/orderDetailLogic';
import { getReservationNoticeState } from '../checkout/checkoutViewModels';
import type { CommerceOrder } from '../../services/commerceApi';

// Tick cadence — the notice shows the clock time the hold ends, not a live
// countdown, so a slow refresh is honest and cheap. The 'held' → 'lapsed'
// transition can lag by up to this interval; the server remains the
// authority (the read path reconciles a lapsed 'created' order to
// cancelled, and checkout rejects expired holds with 410 regardless).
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
  isBuyer: boolean;
}

/**
 * Checkout-hold deadline on the order surface — the "how long do I have to
 * pay" answer a 'created' order owes the buyer, and the release signal the
 * seller is waiting on. Rendered from the reservation contract GET
 * /orders/:id serializes (checkoutExpiresAt + reservationStatus); absent
 * fields render nothing rather than a guessed deadline.
 */
function OrderHoldNoticeBase({
  status,
  expiresAt,
  reservationStatus,
  isBuyer,
}: OrderHoldNoticeProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), NOTICE_TICK_MS);
    return () => clearInterval(id);
  }, []);

  const clockState = getReservationNoticeState(expiresAt, nowMs);
  const state = resolveOrderHoldNotice(
    status ?? '',
    reservationStatus,
    clockState
  );
  if (!state) return null;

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
        maxFontSizeMultiplier={2}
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
    marginTop: Space.xs / 2,
  },
  text: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    fontVariant: ['tabular-nums'],
  },
});
