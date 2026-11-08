import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { StatusIconChip } from '../common/StatusIconChip';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatDeadlineDateTime } from '../../utils/dateFormat';
import {
  escrowProtectionWindowDate,
  resolveEscrowReleaseState,
  type EscrowReleaseState,
} from '../../utils/orderDetailLogic';
import type { CommerceOrder } from '../../services/commerceApi';

interface Props {
  order: CommerceOrder;
}

/**
 * Every state this surface may name, and the copy that names it. `unspecified` is
 * both the fallback for a read that stated nothing and for a value this app does
 * not know, so an unknown rung can never be rendered as an invented cause.
 */
const STATE_COPY: Record<EscrowReleaseState, string> = {
  awaiting_delivery: 'order.escrowAwaitingDelivery',
  confirm_to_release: 'order.escrowConfirmToRelease',
  protection_window: 'order.escrowWindowUntil',
  window_closed: 'order.escrowWindowClosed',
  unspecified: 'order.escrowHeldUnspecified',
};

// Shown to buyers while the money for this order is still held for the seller
// (paid through delivered, before completion). What the banner says is decided by
// the order read that owns the escrow columns — see resolveEscrowReleaseState and
// backend src/lib/escrowRelease.ts. It used to decide this itself: it compared the
// stated instant in moneyProjection.estimatedReleaseAt against the device clock, hid
// itself once that clock passed the instant, and chose its sentence from
// normalisedStatus, which produced a promise ("auto-releases in N days if not
// confirmed") that inverts how the money actually moves — the release sweep pays
// out on status='delivered', i.e. on delivery being confirmed.
export function EscrowBanner({ order }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');

  const themed = useMemo(() => ({
    escrowBanner: { backgroundColor: colors.successSubtle, borderColor: colors.successBorder },
    escrowTitle: { color: colors.textPrimary },
    escrowSub: { color: colors.textSecondary },
    escrowDate: { color: colors.textMuted } }), [colors]);

  const projection = order.moneyProjection ?? null;
  const state = resolveEscrowReleaseState(projection);
  if (state === null) return null;

  const windowDate = escrowProtectionWindowDate(state, projection?.estimatedReleaseAt);
  // A window this read cannot name a date for is not a window the banner may
  // describe: fall back to the generic line rather than a date invented locally.
  const copyKey = state === 'protection_window' && windowDate === null
    ? STATE_COPY.unspecified
    : STATE_COPY[state];
  const message = copyKey === STATE_COPY.protection_window
    ? t(copyKey, { date: formatDeadlineDateTime(windowDate!) })
    : t(copyKey);

  return (
    <View style={[styles.escrowBanner, themed.escrowBanner]}>
      {/* Escrow-held status disc — 'lock-closed' is what concept="lock"
          variant="filled" resolved to; the shared chip carries it on the
          success-accent disc. */}
      <StatusIconChip icon="lock-closed" accentColor={colors.successText} size="sm" />
      <View style={styles.escrowTextWrap}>
        <Text style={[styles.escrowTitle, themed.escrowTitle]}>
          {t('order.escrowTitle')}
        </Text>
        <Text
          style={[
            styles.escrowSub,
            themed.escrowSub,
            windowDate !== null ? styles.escrowTabular : null,
          ]}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {message}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  escrowBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.smPlus,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    marginHorizontal: Space.md,
    marginBottom: Space.sm,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth },
  escrowTextWrap: {
    flex: 1,
    gap: Space.xxs },
  escrowTitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  escrowSub: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  escrowTabular: {
    fontVariant: ['tabular-nums'] } });
