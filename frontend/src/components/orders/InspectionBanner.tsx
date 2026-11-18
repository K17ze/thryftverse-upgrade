import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { StatusIconChip } from '../common/StatusIconChip';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, Radius, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { t } from '../../i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatDeadlineDateTime } from '../../utils/dateFormat';
import {
  escrowProtectionWindowDate,
  resolveEscrowReleaseState,
  type EscrowReleaseFacts,
  type EscrowReleaseState,
} from '../../utils/orderDetailLogic';

// Shown to buyers when status = 'delivered' (not yet 'completed').
// Presents two clear paths: "Everything is OK" (confirm receipt, releases
// escrow) or "Report an issue" (opens support with issue categories).
//
// The window itself is stated by the order read, and judged there too:
// resolveEscrowReleaseState answers from moneyProjection.escrowState and
// moneyProjection.releaseWindowClosed, which the backend projects in the same
// statement that loads the order (src/lib/escrowRelease.ts) using the release
// sweep's own predicate. This component used to count the days left against the
// device clock and call a window closed when the phone said so — the same order
// was open to one device and closed to another, and neither answer was
// the answer the sweep would act on. Per P0-4: "The client may format time. It
// must not invent a deadline that changes rights, money, delivery promise or
// eligibility." Formatting a stated instant is allowed; deciding it is not.
//
// The title, the two actions and the footnote still read from the legacy flat
// `orderDetail.inspection.*` table, which is English-only; the money sentences are
// namespaced and localised in all 13 catalogues.
const STATE_COPY: Record<EscrowReleaseState, string> = {
  awaiting_delivery: 'order.escrowAwaitingDelivery',
  confirm_to_release: 'order.escrowConfirmToRelease',
  protection_window: 'order.escrowWindowUntil',
  window_closed: 'order.escrowWindowClosed',
  unspecified: 'order.escrowHeldUnspecified',
};

export function InspectionBanner({
  money,
  onConfirmReceipt,
  onReportIssue }: {
  /** The order read's stated money facts. Absent facts render the generic line,
   *  never an invented window or a device-clock reading. */
  money?: (EscrowReleaseFacts & { estimatedReleaseAt?: string | null }) | null;
  onConfirmReceipt: () => void;
  onReportIssue: () => void;
}) {
  const { colors } = useAppTheme();
  const { t: tCommerce } = useAppTranslation('commerce');

  const state = resolveEscrowReleaseState(money ?? undefined);
  const windowDate = escrowProtectionWindowDate(state, money?.estimatedReleaseAt);
  // A window this read cannot name a date for is a window this banner may not
  // describe: the generic line is the honest render, not a locally derived one.
  const copyKey = state === null
    ? null
    : state === 'protection_window' && windowDate === null
      ? STATE_COPY.unspecified
      : STATE_COPY[state];
  const moneyReleased = state === null;

  return (
    <View style={[styles.inspectionBanner, { borderColor: colors.brandBorder, backgroundColor: colors.brandSubtle }]}>
      <View style={styles.inspectionHeader}>
        {/* Protection-window status disc — was a one-off 36pt brandSubtle
            circle; now the shared chip so the disc grammar matches the
            other status surfaces (40pt, accent-tinted).
            The glyph asks for `protection`, the drawn house shield. It used to ask
            for `shieldCheck`, which resolves through iconTokens.ts:348 to
            'checkmark-circle' — so the buyer-protection window banner printed a plain
            checkmark, the identical picture a successful field prints. Design.md:978
            specifies a shield here; HouseGlyphs.tsx now draws one. */}
        <StatusIconChip icon="protection" accentColor={colors.brand} size="sm" />
        <View style={styles.inspectionHeaderText}>
          <Text style={[styles.inspectionTitle, { color: colors.textPrimary }]}>
            {t('orderDetail.inspection.title')}
          </Text>
          <Text
            style={[
              styles.inspectionSub,
              { color: colors.textSecondary },
              windowDate !== null ? styles.inspectionTabular : null,
            ]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.content}
          >
            {copyKey === null
              ? tCommerce('order.escrowReleasedToSeller')
              : copyKey === STATE_COPY.protection_window
                ? tCommerce(copyKey, { date: formatDeadlineDateTime(windowDate!) })
                : tCommerce(copyKey)}
          </Text>
        </View>
      </View>

      <View style={styles.inspectionActions}>
        <Pressable
          style={[styles.inspectionPrimaryBtn, { backgroundColor: colors.brand }]}
          onPress={onConfirmReceipt}
          accessibilityRole="button"
          accessibilityLabel={t('orderDetail.inspection.confirmA11yLabel')}
        >
          <AppIcon name="protection" variant="filled" size="standard" color="textInverse" decorative />
          <Text style={[styles.inspectionPrimaryBtnText, { color: colors.textInverse }]}>
            {t('orderDetail.inspection.everythingOk')}
          </Text>
        </Pressable>

        <Pressable
          style={[styles.inspectionSecondaryBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
          onPress={onReportIssue}
          accessibilityRole="button"
          accessibilityLabel={t('orderDetail.inspection.reportA11yLabel')}
        >
          <AppIcon concept="error" size="standard" color="dangerText" decorative />
          <Text style={[styles.inspectionSecondaryBtnText, { color: colors.dangerText }]}>
            {t('orderDetail.inspection.reportIssue')}
          </Text>
        </Pressable>
      </View>

      {/* "Funds are held in escrow until you confirm" is only true while they are
          held. When the read states the release, this footnote would contradict the
          line above it, so it does not render. */}
      {moneyReleased ? null : (
        <Text style={[styles.inspectionFootnote, { color: colors.textMuted }]}>
          {t('orderDetail.inspection.footnote')}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  inspectionBanner: {
    marginHorizontal: Space.md,
    marginBottom: Space.sm,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
    gap: Space.sm },
  inspectionHeader: {
    flexDirection: 'row',
    gap: Space.sm,
    alignItems: 'flex-start' },
  inspectionHeaderText: {
    flex: 1,
    gap: Space.xxs },
  inspectionTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  inspectionSub: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight },
  inspectionActions: {
    gap: Space.xsSm },
  inspectionPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    paddingVertical: Space.smPlus,
    borderRadius: Radius.lg,
    minHeight: Control.row },
  inspectionPrimaryBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  inspectionSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    paddingVertical: Space.smPlus,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row },
  inspectionSecondaryBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  inspectionFootnote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight },
  inspectionTabular: {
    fontVariant: ['tabular-nums'] } });
