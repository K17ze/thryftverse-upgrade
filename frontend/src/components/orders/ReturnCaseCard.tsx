import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { haptics } from '../../utils/haptics';
import {
  getStepInState,
  getReturnCaseStatusLabel,
  resolveSellerAbsenceNotice,
} from '../../utils/returnCase';
import type { ReturnCase, ReturnCaseEvent } from '../../services/returnsApi';
import { RETURN_CASE_CLOSED_STATUSES } from '../../services/returnsApi';
import { ReturnCaseActions, type ReturnCaseAction } from './ReturnCaseActions';
import { ReturnCaseClaimFacts } from '../returns/ReturnCaseClaimFacts';
import { ReturnCaseHistory } from '../returns/ReturnCaseHistory';
import { ReturnCaseShipmentFacts } from '../returns/ReturnCaseShipmentFacts';
import { readerLocale } from '../../utils/readerLocale';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  returnCase: ReturnCase;
  /** The case's own account of what has been done to it, carried by the same read
   *  that carried the case: both case reads return `events`
   *  (GET /orders/:orderId/return-case and GET /return-cases/:id). It is required
   *  rather than optional because a card that decides a case without it is the
   *  surface where that omission costs most — the reason a seller gave for refusing,
   *  the words a buyer used when they asked, the correction that replaced a tracking
   *  reference. */
  events: readonly ReturnCaseEvent[];
  /** Only the buyer can request platform step-in. */
  isBuyer: boolean;
  isStepInSubmitting: boolean;
  onStepIn: () => void;
  onOpenLabel: (url: string) => void;
  /** Supplied only by a page that can show an attachment full size. The card is
       mounted inside the order page's scroll, so the viewer itself belongs to the
       page; what the card can do is hand the request up, and show the affordance
       only where it can be honoured. */
  onOpenAttachment?: (index: number) => void;
  formatPrice: (amountGbp: number) => string;
  /** Legal state-machine transition dispatch — wired to returnsApi in the
   *  parent. When absent the card renders status only. */
  onAction?: (action: ReturnCaseAction) => void;
  isActionSubmitting?: boolean;
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleDateString(readerLocale(), {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Return/refund status card for the order detail screen. Flat section — a
 * status line, the requested amount, what the case is about, what it records
 * about its parcel, the platform step-in affordance, and the return label when
 * the backend provides one.
 *
 * The substance of the case — the entitlement it was opened under, the buyer's
 * account of the item, the media attached to it — is not phrased here. It is
 * rendered by components/returns/ReturnCaseClaimFacts.tsx from the same owner the
 * action sheet reads, because a card that worded a case in its own words is how two
 * surfaces end up describing one case differently.
 *
 * What has already been done to the case is rendered by
 * components/returns/ReturnCaseHistory.tsx, last, in the same order the case sheet
 * uses: everything above this card's account is what the case is and what it asks of
 * the reader, and the record is read after that. It is mounted here for the same
 * reason it is mounted there. A buyer who was refused has the seller's reason for
 * refusing on the page they read the refusal on; a seller about to decide sees the
 * account their own decision will be read back from. Before this, the order page held
 * those events in its hook and showed none of them.
 *
 * Step-in copy is truthful by construction: the window shown is the
 * server-computed `stepInEligibleAt`, not a locally assumed duration.
 */
export function ReturnCaseCard({
  returnCase,
  events,
  isBuyer,
  isStepInSubmitting,
  onStepIn,
  onOpenLabel,
  onOpenAttachment,
  formatPrice,
  onAction,
  isActionSubmitting = false }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');

  const themed = useMemo(() => ({
    title: { color: colors.textPrimary },
    sub: { color: colors.textMuted },
    body: { color: colors.textSecondary },
    divider: { borderTopColor: colors.borderSubtle },
    stepInText: { color: colors.brand } }), [colors]);

  const stepIn = getStepInState(returnCase);
  // The card holds the case's own events, so the position it states comes from the record: a
  // request for more evidence that nothing has answered changes what this case is waiting on, and
  // the header of the surface the buyer was told to open has to say the same thing the account
  // below it says. A case read that carried no events states the plain status label.
  const statusLabel = getReturnCaseStatusLabel(returnCase, { events });

  // The seller's declared absence, stated beside the request it affects. The
  // fact and its wording come from resolveSellerAbsenceNotice, which reads only
  // server-resolved values: this card forms no opinion of its own about whether
  // a seller is away, and never states it to the seller, whose own surfaces
  // already say "Away until …".
  const sellerAbsenceLine = isBuyer
    ? resolveSellerAbsenceNotice(returnCase, stepIn.state)
    : null;

  // The outcome treatment has to follow what actually happened, not merely that
  // something happened.
  //
  // refund_confirmed is the one status the server reaches only from a succeeded
  // refund execution, so a success mark there is honest. 'closed' says a case
  // ended, not how: an operator closing it, a buyer withdrawing their own
  // request, and a closure after an accepted remedy all arrive at the same
  // status — and a green tick on a return the buyer cancelled is a fabricated
  // success. An ended case is therefore rendered as ended, in the muted end
  // treatment, with the label — which reads "Return withdrawn" when the case
  // carries withdrawnAt — naming how it ended. 'rejected' keeps its own
  // treatment because it is the one ending the buyer can still act on.
  const isRefunded = returnCase.status === 'refund_confirmed';
  const isEnded = RETURN_CASE_CLOSED_STATUSES.has(returnCase.status);
  const isDeclined = returnCase.status === 'rejected';
  const isEscalated = returnCase.status === 'appealed';
  const statusIcon = isRefunded
    ? 'checkmark-circle-outline'
    : isEnded || isDeclined
      ? 'close-circle-outline'
      : isEscalated
        // Escalated means the buyer-protection process has engaged on this case.
        // `shield-outline` was a bare shield with no verdict in it, and the same card
        // already renders `protection` further down — one noun, not two shields.
        ? 'protection'
        : 'time-outline';
  const statusColor = isRefunded
    ? colors.successText
    : isEnded
      ? colors.textMuted
      : isDeclined
        ? colors.dangerText
        : isEscalated
          ? colors.warningText
          : colors.brand;

  return (
    <View style={styles.section}>
      {/* Status line */}
      <View style={styles.statusRow}>
        <AppIcon name={statusIcon} size="md" color={statusColor} decorative />
        <View style={styles.statusText}>
          <Text style={[styles.title, themed.title]}>{statusLabel}</Text>
          {returnCase.requestedAmountGbp !== null ? (
            <Text style={[styles.sub, themed.sub]}>
              {t('returnCase.requestedRefund', { amount: formatPrice(returnCase.requestedAmountGbp) })}
            </Text>
          ) : (
            <Text style={[styles.sub, themed.sub]}>{t('returnCase.fullRefundRequested')}</Text>
          )}
          {returnCase.status === 'appealed' && returnCase.appealedAt ? (
            <Text style={[styles.sub, themed.sub]}>
              {t('returnCase.escalatedAt', { date: formatDateTime(returnCase.appealedAt) })}
            </Text>
          ) : null}
        </View>
      </View>

      {sellerAbsenceLine ? (
        <Text style={[styles.body, themed.body]}>{sellerAbsenceLine}</Text>
      ) : null}

      {/* Platform step-in — buyer only, while the case waits on the seller */}
      {isBuyer && stepIn.state === 'pending' && stepIn.eligibleAt ? (
        <Text style={[styles.body, themed.body]}>
          {t('returnCase.stepInPending', { date: formatDateTime(stepIn.eligibleAt) })}
        </Text>
      ) : null}
      {isBuyer && stepIn.state === 'eligible' ? (
        <Pressable
          style={({ pressed }) => [styles.stepInRow, pressed && styles.pressed]}
          onPress={() => { haptics.tap(); onStepIn(); }}
          disabled={isStepInSubmitting}
          accessibilityRole="button"
          accessibilityLabel={t('detail.stepInConfirm')}
          accessibilityState={{ busy: isStepInSubmitting }}
        >
          <AppIcon name="protection" size="compact" color="brand" decorative />
          <Text style={[styles.stepInText, themed.stepInText]}>
            {isStepInSubmitting ? t('returnCase.requesting') : t('detail.stepInConfirm')}
          </Text>
        </Pressable>
      ) : null}
      {isBuyer && stepIn.state === 'escalated' ? (
        <Text style={[styles.body, themed.body]}>
          {t('returnCase.escalatedNotice')}
        </Text>
      ) : null}

      {/* What this return is about, stated before what this return records about
          its parcel: the entitlement the request was opened under, the buyer's own
          account of the item, and the media they attached. All three are on the case
          read this card already has, and this is the surface the buyer reaches a
          return from first. The wording comes from the same owner the action sheet
          and the ledger rows read — the card forms no opinion of its own about what
          a case is. */}
      <ReturnCaseClaimFacts
        caseFacts={returnCase}
        viewerRole={isBuyer ? 'buyer' : 'seller'}
        onOpenAttachment={onOpenAttachment}
        events={events}
      />

      {/* What this return records about its parcel — the same sentence the
          seller's queue and the buyer's ledger state, from one owner. The label
          is offered here because this is the surface that can open it. */}
      <ReturnCaseShipmentFacts
        caseFacts={returnCase}
        tone="case"
        onOpenLabel={onOpenLabel}
      />

      {/* Where an approved return goes back — the seller's declared return
          address (migration 436), carried by this same case read. Buyer-facing
          and approved-only: that is the state where a destination is needed.
          Fail-closed — a seller who declared none gets the honest line, never a
          fabricated address (§11). */}
      {isBuyer && returnCase.status === 'approved' ? (
        returnCase.sellerReturnAddress ? (
          <View>
            <Text style={[styles.sub, themed.sub]}>{t('returnCase.returnTo')}</Text>
            <Text style={[styles.body, themed.body]}>
              {[
                returnCase.sellerReturnAddress.name,
                returnCase.sellerReturnAddress.street,
                returnCase.sellerReturnAddress.city,
                returnCase.sellerReturnAddress.postcode,
              ].join(', ')}
            </Text>
          </View>
        ) : (
          <Text style={[styles.body, themed.body]}>
            {t('returnCase.returnAddressPending')}
          </Text>
        )
      ) : null}

      {/* Role/state-legal transitions — the server still re-validates; the
          card only surfaces moves the current status permits. */}
      {onAction ? (
        <ReturnCaseActions
          returnCase={returnCase}
          role={isBuyer ? 'buyer' : 'seller'}
          isSubmitting={isActionSubmitting}
          onAction={onAction}
          formatPrice={formatPrice}
        />
      ) : null}

      {/* What has been done to the case, last, by the same component the case sheet
          mounts and from the same owner that words it. The controls stay above the
          record they are acting on. An account this client cannot read renders
          nothing — the component decides that, not this card. */}
      <ReturnCaseHistory
        events={events}
        viewerRole={isBuyer ? 'buyer' : 'seller'}
        formatPrice={formatPrice}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingVertical: Space.sm,
    gap: Space.sm },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minHeight: Control.row },
  statusText: {
    flex: 1,
    gap: Space.xxs },
  title: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing },
  sub: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  body: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight + 3,
    fontFamily: TypographyV2.meta.fontFamily },
  stepInRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingVertical: Space.xs,
    minHeight: Control.row },
  stepInText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  pressed: {
    opacity: 0.6 } });
