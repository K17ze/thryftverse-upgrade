import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { formatTime } from '../../utils/dateFormat';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { getReservationNoticeState } from '../../utils/reservationNotice';
import { resolveHoldLiveness } from '../../utils/orderDetailLogic';

// Tick cadence — used only when the payload carries no server answer about the
// hold. The notice shows the clock time the hold ends, not a live countdown, so
// a slow refresh is honest and cheap; when the backend has answered, no clock is
// being polled at all.
const NOTICE_TICK_MS = 15_000;

interface Props {
  /** Server-issued deadline — orders.checkout_expires_at / reservation
   *  expires_at, forwarded verbatim from the order payload. Absent on an order
   *  that took no hold: the notice then renders nothing rather than a guessed
   *  countdown. */
  expiresAt: string | null | undefined;
  /** The reservation row's status as the backend recorded it ('converted' =
   *  the hold became the sale, 'expired'/'cancelled' = already released). */
  reservationStatus?: 'active' | 'converted' | 'expired' | 'cancelled' | null;
  /** The backend's own answer about the deadline, computed by the database that
   *  stores it and enforced by the pay path (410 CHECKOUT_RESERVATION_EXPIRED).
   *  Null/undefined on payloads that carry none: the handset clock is consulted
   *  as a fallback, never as the authority. */
  reservationExpired?: boolean | null;
}

// Listing-hold notice. The order's reservation expires at a fixed server
// time; the copy states that truth and never promises availability beyond
// it. 'lapsed' means the backend's own clock has released the hold, or the
// server-recorded reservation says so — so the wording stays at "may be
// released", and the Pay button's fate belongs to the payment flow's error
// states, not to this notice.
function CheckoutReservationNoticeBase({
  expiresAt,
  reservationStatus,
  reservationExpired,
}: Props) {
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
  const state = resolveHoldLiveness(reservationStatus, reservationExpired, clockState);
  if (!state) return null;
  // 'held' needs a deadline to name. A live hold on an order that carries no
  // TTL renders nothing, not a time invented from an absent field.
  const deadline = state === 'lapsed' ? null : expiresAt;
  if (state === 'held' && !deadline) return null;

  const lapsed = state === 'lapsed';
  const message = deadline
    ? t('checkout.reservationHeldUntil', { time: formatTime(deadline) })
    : t('checkout.reservationLapsed');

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
        color={lapsed ? colors.warningText : colors.textMuted}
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

export const CheckoutReservationNotice = React.memo(CheckoutReservationNoticeBase);
CheckoutReservationNotice.displayName = 'CheckoutReservationNotice';

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.sm,
  },
  text: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    fontVariant: ['tabular-nums'],
  },
});
