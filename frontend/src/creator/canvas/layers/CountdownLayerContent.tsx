import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { Space, Radius, Typography, IconGrammar } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import type { CreatorLayer } from '../../core/projectStore/composition';
// The remaining-time string is the published render's string too - one rule for
// the ticking preview, the exported frame and the published SVG.
import {
  formatCountdownRemaining,
  remainingUntilMs,
} from '../../../../modules/thryft-media-export/src/stickerTimeFormats';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

// ── Countdown layer content ────────────────────────────────────────
// Countdown to a date/time with live timer.
export function CountdownLayerContent({ layer }: { layer: Extract<CreatorLayer, { type: 'countdown' }> }) {
  const { payload } = layer;
  const { t } = useAppTranslation('creator');
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const remaining = remainingUntilMs(payload.endDateTime, now);
  const timeStr = formatCountdownRemaining(remaining);

  return (
    <View style={[countdownStyles.container, { backgroundColor: payload.color }]} accessibilityLabel={t('layers.countdownA11y', { label: payload.label, time: timeStr })} accessibilityRole="timer" accessibilityHint={t('layers.countdownHint')}>
      <View style={countdownStyles.iconRow}>
        <AppIcon name="time-outline" size={IconGrammar.badge} color={payload.textColor} decorative />
        {/* The icon already paints with the ink the document carries. The label
            and the readout inherited the platform's default instead, so a
            countdown showed two inks at once and a saved draft could not match
            what was composed. The published render uses the stored colour for
            all three (`compositionRenderer.ts:1858,1881-1883`). */}
        <Text style={[countdownStyles.label, { color: payload.textColor }]}>{payload.label}</Text>
      </View>
      <Text style={[countdownStyles.time, { color: payload.textColor }]}>{timeStr}</Text>
    </View>
  );
}

const countdownStyles = StyleSheet.create({
  container: {
    borderRadius: Radius.lg,
    paddingHorizontal: Space.md + 2,
    paddingVertical: Space.smPlus,
    minWidth: 150,
    maxWidth: '100%',
    alignItems: 'center' },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginBottom: Space.xxs },
  label: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size,
    letterSpacing: 0.3,
    textTransform: 'uppercase' },
  time: {
    fontFamily: TypographyV2.meta.fontFamily,
    fontSize: TypographyV2.screenTitle.size,
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.5 } });
