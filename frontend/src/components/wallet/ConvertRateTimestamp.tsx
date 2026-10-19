import React from 'react';
import { View, Text } from 'react-native';

import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { createConvertStyles } from './convertStyles';

interface Props {
  /** Label prefix — "Rate as of" on the amount step, "Reference rate as of" on review. */
  label: string;
  rateTimestampLabel: string | null;
  /**
   * Server quote-validity label (e.g. "held for 4:32"), only present while
   * the payload's `expiresAt` is live. Absent → no countdown is rendered.
   */
  expiryLabel?: string | null;
  /** The server expiry has lapsed — caller renders the expired label
   *  instead of the countdown so a stale rate never reads as live. */
  expiredLabel?: string | null;
  isQuoteExpired?: boolean;
}

// Rate observation timestamp + server quote-validity countdown. The
// convert contract emits observedAt/expiresAt/validForSeconds on preview
// and execution; older payloads carry neither, in which case this renders
// only the observation timestamp — never a client-invented validity clock.
export function ConvertRateTimestamp({
  label,
  rateTimestampLabel,
  expiryLabel,
  expiredLabel,
  isQuoteExpired,
}: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createConvertStyles(colors), [colors]);

  if (!rateTimestampLabel) {
    return null;
  }

  const suffix = isQuoteExpired
    ? expiredLabel ?? null
    : expiryLabel ?? null;

  return (
    <View style={styles.rateTimestampRow}>
      <AppIcon
        name="time-outline"
        size={IconSize.micro}
        color={isQuoteExpired ? colors.warningText : colors.textMuted}
        accessible={false}
      />
      <Text style={[styles.rateTimestampText, { color: colors.textMuted }]}>
        {label} {rateTimestampLabel}
      </Text>
      {suffix ? (
        <Text
          style={[
            styles.rateTimestampText,
            { color: isQuoteExpired ? colors.warningText : colors.textMuted },
          ]}
        >
          {' · '}
          {suffix}
        </Text>
      ) : null}
    </View>
  );
}
