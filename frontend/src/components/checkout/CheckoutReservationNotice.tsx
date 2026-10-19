import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { formatTime } from '../../utils/dateFormat';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { getReservationNoticeState } from './checkoutViewModels';

// Tick cadence — the notice shows the clock time the hold ends, not a
// live countdown, so a slow refresh is honest and cheap. The 'held' →
// 'lapsed' transition can lag by up to this interval; the server remains
// the authority (it rejects expired checkouts with 410 regardless).
const NOTICE_TICK_MS = 15_000;

interface Props {
  /** Server-issued deadline — orders.checkout_expires_at / reservation
   *  expires_at, forwarded verbatim from the order payload. */
  expiresAt: string;
}

// Listing-hold notice. The order's reservation expires at a fixed server
// time; the copy states that truth and never promises availability beyond
// it. 'lapsed' means only that the displayed deadline passed — the server
// may still be reconciling — so the wording stays at "may be released",
// and the Pay button's fate belongs to the payment flow's error states,
// not to this notice.
function CheckoutReservationNoticeBase({ expiresAt }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), NOTICE_TICK_MS);
    return () => clearInterval(id);
  }, []);

  const state = getReservationNoticeState(expiresAt, nowMs);
  if (!state) return null;

  const lapsed = state === 'lapsed';
  const message = lapsed
    ? t('checkout.reservationLapsed')
    : t('checkout.reservationHeldUntil', { time: formatTime(expiresAt) });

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
        maxFontSizeMultiplier={2}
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
