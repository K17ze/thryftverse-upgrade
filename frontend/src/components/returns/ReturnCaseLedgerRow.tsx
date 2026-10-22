/**
 * ReturnCaseLedgerRow — one return case as a row the reader can act on.
 *
 * A return case read on its own is a state machine with a reason string. In a
 * list it has to answer four questions in one glance: which purchase this is,
 * where the case stands, what it is worth, and whether the reader is the one
 * holding it up. Those are the four facts a claim is triaged by, and every
 * field here is either read from the server or derived from a server value by
 * the same helper the order page and the Seller Hub use.
 *
 * The helpers are not re-implemented here. `getReturnCaseStatusLabel` is the
 * status text the order page renders (including "Refund approved — processing"
 * for an accepted refund that has not moved yet); `returnCaseActionLine` is the
 * line OrderLedgerRow puts on an order whose case is waiting on the viewer;
 * `getStepInState` / `resolveSellerAbsenceNotice` are the escalation window and
 * the seller's declared absence, both read from the server's own timestamps.
 * Two surfaces describing the same case with the same function cannot drift
 * into telling the reader two different things about it.
 *
 * The money column states the figure that is actually claimable, which is what
 * the Seller Hub's return queue prices too: a null `requestedAmountGbp` means
 * the buyer asked for the paid total, so the total is shown instead of nothing.
 * Once a remedy exists, its amount is shown; once a refund is confirmed, the
 * confirmed amount is shown. A replacement or a repair carries no figure, and
 * the row shows no figure — an empty money column is not a zero.
 *
 * Row grammar is the Seller Hub's returns queue exactly: flat rows on the
 * canvas, hairline separators, the item image as the only containment, tabular
 * figures on money and dates, one forward glyph as the affordance. No card, no
 * badge, no second heading. Same object, same language, on both surfaces.
 *
 * Pressing a row opens the case. That is not the same thing as doing what the
 * case is waiting for. Where a case still has a move the reader is allowed to
 * make, the row carries that move as a control of its own, gated by
 * `buyerReturnAction` — the client mirror of the server's transition table that
 * the case's own action surface renders its controls from — so a row never shows
 * a control with nothing behind it, and a case the reader cannot move describes
 * itself and offers nothing to press. Where the row already states the step the
 * reader owes, that statement *is* the control: the same words, now pressable,
 * shown once.
 */

import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Control, FontFamily, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { CachedImage } from '../CachedImage';
import { IconSize } from '../../theme/iconTokens';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { formatShortDate } from '../../utils/dateFormat';
import { haptics } from '../../utils/haptics';
import {
  buyerReturnAction,
  getReturnCaseStatusLabel,
  getStepInState,
  resolveSellerAbsenceNotice,
} from '../../utils/returnCase';
import { returnCaseActionLine, type ReturnCaseAwaiting } from '../orders/orderCapabilities';
import type { ReturnCaseListItem } from '../../services/returnsApi';
import { RETURN_CASE_CLOSED_STATUSES, type ReturnCaseStatus } from '../../services/returnsApi';
import { SkeletonLoader } from '../SkeletonLoader';

const THUMB_SIZE = 52;

const REFUND_REMEDIES: ReadonlySet<ReturnCaseListItem['proposedRemedy']> = new Set([
  'full_refund',
  'partial_refund',
]);

/**
 * States where the case has reached an outcome: its own line says what happened
 * and when, and nothing about it is still open.
 *
 * This is the server's set of endings plus 'rejected'. The widening is stated
 * rather than invented: the server still counts a declined case as open, because
 * an appeal can change it, while this ledger is asking a different question — has
 * this case an ending to report — and for that a refusal is an ending.
 */
const SETTLED_STATUSES: ReadonlySet<ReturnCaseListItem['status']> = new Set<ReturnCaseStatus>([
  ...RETURN_CASE_CLOSED_STATUSES,
  'rejected',
]);

export type ReturnCaseClaimBasis = 'refunded' | 'offered' | 'claimable';

/**
 * The figure this case carries, and what it is. Null means the case holds no
 * money figure at all — a replacement, a repair, a declined return, or a
 * request whose amount the list could not read. Callers must render nothing in
 * that case rather than £0.00.
 */
export function resolveReturnCaseClaim(
  item: ReturnCaseListItem,
): { amountGbp: number; basis: ReturnCaseClaimBasis } | null {
  if (item.status === 'refund_confirmed') {
    // refund_confirmed is only reachable from a succeeded refund execution, and
    // a full refund stores the paid total as its amount (resolveRemedyAmountGbp).
    return item.remedyAmountGbp === null
      ? null
      : { amountGbp: item.remedyAmountGbp, basis: 'refunded' };
  }
  if (
    item.proposedRemedy !== null &&
    REFUND_REMEDIES.has(item.proposedRemedy) &&
    item.remedyAmountGbp !== null
  ) {
    return { amountGbp: item.remedyAmountGbp, basis: 'offered' };
  }
  if (SETTLED_STATUSES.has(item.status)) return null;
  // An open request with no stated amount is a request for the paid total —
  // the basis the Seller Hub's queue and the order page both price on.
  const claimable = item.requestedAmountGbp ?? item.listContext.orderTotalGbp;
  return claimable === null ? null : { amountGbp: claimable, basis: 'claimable' };
}

const CLAIM_WORDS: Record<ReturnCaseClaimBasis, string> = {
  refunded: 'refunded',
  offered: 'offered',
  claimable: 'claimed',
};

/**
 * The words a case is known by on any surface that names it: the listing it came
 * from, or the order it came from when that listing no longer exists. A deleted
 * item is still a real case, so naming it never means inventing a title.
 * Exported because the surface that acts on a case has to name the same case the
 * row named, in the same words.
 */
export function returnCaseRowTitle(item: ReturnCaseListItem): string {
  const orderRef = item.orderId.slice(0, 8).toUpperCase();
  return item.listContext.itemTitle ?? `Return on order #${orderRef}`;
}

export interface ReturnCaseLedgerRowProps {
  item: ReturnCaseListItem;
  /** Which side the reader is on for this list. Decides whose action the row
   *  names and which counterparty it names. */
  viewerRole: 'buyer' | 'seller';
  /** Opens the order this case came from, carrying which case was chosen. An
   *  order can hold a settled case and an open one, so naming the row is naming
   *  one of them and the destination has to know which. */
  onOpenOrder: (orderId: string, returnCaseId: string) => void;
  /** Takes the reader to the move this case legally allows them, from the row.
   *  Offered only where `buyerReturnAction` names an action. A caller that only
   *  navigates does not pass it, and the row describes the case as before. */
  onActOnCase?: (item: ReturnCaseListItem) => void;
}

export function ReturnCaseLedgerRow({
  item,
  viewerRole,
  onOpenOrder,
  onActOnCase,
}: ReturnCaseLedgerRowProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();

  const context = item.listContext;
  const awaiting: ReturnCaseAwaiting = context.awaiting;
  const settled = SETTLED_STATUSES.has(item.status);

  const status = getReturnCaseStatusLabel(item);
  // Named by the same helper the surface that acts on this row uses, so the row
  // and the sheet cannot end up describing the same case with different words.
  const title = returnCaseRowTitle(item);

  const counterparty = viewerRole === 'buyer' ? context.sellerUsername : context.buyerUsername;
  const date = formatShortDate(item.createdAt);
  const contextParts = viewerRole === 'buyer'
    ? [date, counterparty ? `@${counterparty}` : null].filter(Boolean)
    : [counterparty ? `From @${counterparty}` : null, date].filter(Boolean);
  const contextLine = contextParts.join(' · ');

  // The reader's own next step, in the same words the order row uses. A case
  // waiting on the other side renders nothing here: it is not their work.
  const actionLine = returnCaseActionLine({
    role: viewerRole,
    awaiting,
    status: item.status,
    respondBy: item.stepInEligibleAt,
    formatDate: formatShortDate,
  });

  // Whether the reader still has a move to make on this case, and what that move
  // is called. This is the gate the case's own action surface renders its
  // controls from (utils/returnCase.ts): a row may only offer a control the
  // surface behind it can honour, and a case whose next move belongs to somebody
  // else — the seller opening a parcel, Thryft deciding an appeal, money already
  // on its way — offers none.
  const legalAction = viewerRole === 'buyer' ? buyerReturnAction(item.status) : null;

  // Where the row already states the step the reader owes — the line the order
  // row prints for the same case — that statement becomes the control, so the
  // promise and the press are one thing and the words are not shown twice.
  // Where the row states no step and a move is still legal, because the case is
  // waiting on the other side while the reader can still add evidence, post the
  // item back, or step out of the claim, the control names what it does.
  const actionControl = legalAction && onActOnCase
    ? {
        label: actionLine?.text ?? legalAction.label,
        accessibleLabel: actionLine
          ? `${actionLine.text}. Opens the actions on this return`
          : `${legalAction.label} on this return`,
        overdue: actionLine?.overdue ?? false,
      }
    : null;

  // The escalation window, read from the server's timestamp exactly as the
  // order page reads it — the two surfaces cannot disagree about a deadline.
  const stepIn = getStepInState(item);

  // A buyer looking at a stalled return needs to know the seller is away, and
  // that they do not have to wait for them. Derived only when the case is
  // waiting on the seller and the server resolved the absence.
  const sellerAwayLine = viewerRole === 'buyer'
    ? resolveSellerAbsenceNotice(item, stepIn.state)
    : null;

  // How a case ended has to be said correctly, because the three endings mean
  // different things to the two people reading this row. A case the buyer ended
  // reads "Withdrawn", never "Resolved": the seller was released rather than
  // answered, and the buyer's own decision is not something that happened to
  // them. `withdrawnAt` is only ever set by the buyer's own withdraw route, and
  // a case read that did not carry it says nothing about how it ended.
  const withdrawalDate = item.status === 'closed' ? item.withdrawnAt ?? null : null;
  const settledLine = withdrawalDate
    ? `Withdrawn ${formatShortDate(withdrawalDate)}`
    : settled && item.resolvedAt
      ? `${item.status === 'rejected' ? 'Declined' : 'Resolved'} ${formatShortDate(item.resolvedAt)}`
      : null;

  const claim = resolveReturnCaseClaim(item);
  const claimText = claim === null ? null : formatFromFiat(claim.amountGbp, 'GBP');
  // A screen reader needs the word, not just the number: £8.00 is a very
  // different fact as an offer, a claim, or money that has already landed.
  const claimSpoken = claim === null || claimText === null
    ? null
    : `${claimText} ${CLAIM_WORDS[claim.basis]}`;

  const accessibilityLabel = [
    title,
    status,
    contextLine,
    claimSpoken,
    // Where the row carries the step as a control, the control says it. The row
    // does not also say it — the same sentence read out twice is not more
    // information, it is the same information announced by two elements.
    actionControl ? null : actionLine?.text ?? null,
    settledLine,
    sellerAwayLine,
  ].filter(Boolean).join('. ');

  return (
    <AnimatedPressable
      style={styles.row}
      onPress={() => onOpenOrder(item.orderId, item.id)}
      activeOpacity={0.7}
      scaleValue={0.985}
      hapticFeedback="light"
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <View style={styles.thumbWrap}>
        {context.itemImageUrl ? (
          <CachedImage
            uri={context.itemImageUrl}
            style={styles.thumb}
            contentFit="cover"
            downscaleWidth={THUMB_SIZE * 2}
          />
        ) : (
          <View style={[styles.thumb, styles.thumbEmpty]}>
            <AppIcon concept="package" size={IconSize.sm} color="textMuted" accessible={false} />
          </View>
        )}
      </View>

      <View style={styles.info}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.status} numberOfLines={1}>
          {status}
        </Text>
        <Text style={styles.context} numberOfLines={1}>
          {contextLine}
        </Text>
        {actionControl ? (
          <Pressable
            onPress={() => {
              // The haptic belongs with the control that was pressed, not with the
              // screen that receives the callback: the same control is mounted by
              // two surfaces, and each was answering the press differently.
              haptics.tap();
              onActOnCase?.(item);
            }}
            accessibilityRole="button"
            accessibilityLabel={actionControl.accessibleLabel}
            accessibilityHint="Opens the actions available on this return"
            hitSlop={HitSlop.around(12)}
            style={({ pressed }) => [
              styles.actionControl,
              pressed && styles.actionControlPressed,
            ]}
          >
            <AppIcon
              name={actionControl.overdue ? 'alert-circle' : 'return-down-back-outline'}
              size={IconSize.micro}
              color={actionControl.overdue ? 'dangerText' : 'warningText'}
              accessible={false}
            />
            <Text
              style={[
                styles.meta,
                { color: actionControl.overdue ? colors.dangerText : colors.brand },
              ]}
              numberOfLines={1}
            >
              {actionControl.label}
            </Text>
          </Pressable>
        ) : actionLine ? (
          <View style={styles.metaRow}>
            <AppIcon
              name={actionLine.overdue ? 'alert-circle' : 'return-down-back-outline'}
              size={IconSize.micro}
              color={actionLine.overdue ? 'dangerText' : 'warningText'}
              accessible={false}
            />
            <Text
              style={[styles.meta, { color: actionLine.overdue ? colors.dangerText : colors.warningText }]}
              numberOfLines={1}
            >
              {actionLine.text}
            </Text>
          </View>
        ) : null}
        {sellerAwayLine && !actionLine?.overdue ? (
          <Text style={styles.meta} numberOfLines={2}>
            {sellerAwayLine}
          </Text>
        ) : null}
      </View>

      <View style={styles.facts}>
        {claimText ? (
          <Text style={styles.amount} numberOfLines={1}>
            {claimText}
          </Text>
        ) : null}
        {settledLine ? (
          <Text style={styles.meta} numberOfLines={1}>
            {settledLine}
          </Text>
        ) : null}
      </View>

      <AppIcon concept="forward" size={IconSize.xs} color="textMuted" accessible={false} />
    </AnimatedPressable>
  );
}

/** Loading rows that carry the same geometry as the rows above them. */
export function ReturnCaseLedgerRowSkeleton({ count = 4 }: { count?: number }) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  return (
    <View>
      {Array.from({ length: count }).map((_, index) => (
        <View key={index} style={styles.skeletonRow}>
          <SkeletonLoader width={THUMB_SIZE} height={THUMB_SIZE} borderRadius={Radius.md} />
          <View style={styles.info}>
            <SkeletonLoader width="60%" height={TypographyV2.caption.lineHeight} borderRadius={Radius.sm} />
            <SkeletonLoader width="42%" height={TypographyV2.meta.lineHeight} borderRadius={Radius.sm} />
          </View>
          <SkeletonLoader width={48} height={TypographyV2.caption.lineHeight} borderRadius={Radius.sm} />
        </View>
      ))}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  // Flat rows, hairline separated — the hub's returns queue grammar.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    minHeight: Control.row,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
  },
  thumbWrap: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: Radius.md,
  },
  thumbEmpty: {
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: {
    flex: 1,
    gap: Space.xxs,
  },
  title: {
    fontSize: TypographyV2.caption.size,
    lineHeight: TypographyV2.caption.lineHeight,
    fontFamily: FontFamily.medium,
    color: colors.textPrimary,
  },
  status: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textSecondary,
  },
  context: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textMuted,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  meta: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
    color: colors.textMuted,
  },
  // The action a row can carry is text in the same slot the descriptive line
  // occupies, in brand colour, with the same leading glyph: no box drawn around
  // it, no pill, no second row. Its 44pt target comes from the hit slop on the
  // text, not from a visible grey control (§4 separate hit area).
  actionControl: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    alignSelf: 'flex-start',
    paddingVertical: Space.xxs,
  },
  actionControlPressed: {
    opacity: 0.6,
  },
  facts: {
    alignItems: 'flex-end',
    gap: Space.xxs,
    maxWidth: 128,
  },
  amount: {
    fontSize: TypographyV2.caption.size,
    lineHeight: TypographyV2.caption.lineHeight,
    fontFamily: FontFamily.semibold,
    fontVariant: ['tabular-nums'],
    color: colors.textPrimary,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    minHeight: Control.row,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
  },
});
