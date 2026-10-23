/**
 * ReturnCaseLedgerRow â€” one return case as a row the reader can act on.
 *
 * A return case read on its own is a state machine with a reason string. In a
 * list it has to answer four questions in one glance: which purchase this is,
 * where the case stands, what it is worth, and whether the reader is the one
 * holding it up. Those are the four facts a claim is triaged by, and every
 * field here is either read from the server or derived from a server value by
 * the same helper the order page and the Seller Hub use.
 *
 * The helpers are not re-implemented here. `getReturnCaseStatusLabel` is the
 * status text the order page renders (including "Refund approved â€” processing"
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
 * the row shows no figure â€” an empty money column is not a zero.
 *
 * Row grammar is the Seller Hub's returns queue exactly: flat rows on the
 * canvas, hairline separators, the item image as the only containment, tabular
 * figures on money and dates, one forward glyph as the affordance. No card, no
 * badge, no second heading. Same object, same language, on both surfaces.
 *
 * Pressing a row opens the case. That is not the same thing as doing what the
 * case is waiting for. Where a case still has a move the reader is allowed to
 * make, the row carries that move as a control of its own, gated by
 * `buyerReturnAction` â€” the client mirror of the server's transition table that
 * the case's own action surface renders its controls from â€” so a row never shows
 * a control with nothing behind it, and a case the reader cannot move describes
 * itself and offers nothing to press. Where the row already states the step the
 * reader owes, that statement *is* the control: the same words, now pressable,
 * shown once.
 */

import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { HitSlop } from '../../theme/designTokens';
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
  resolveReturnCaseClaim,
  returnCaseRowTitle,
  RETURN_CASE_CLAIM_WORDS,
  RETURN_CASE_HAS_OUTCOME_STATUSES,
  describeReturnCaseShipment,
  returnCaseShipmentCorrection,
} from '../../utils/returnCase';
import { returnCaseActionLine, type ReturnCaseAwaiting } from '../orders/orderCapabilities';
import { ReturnCaseShipmentFacts } from './ReturnCaseShipmentFacts';
import type { ReturnCaseListItem } from '../../services/returnsApi';
import { SkeletonLoader } from '../SkeletonLoader';
import {
  createReturnCaseLedgerRowStyles,
  SKELETON_FIGURE_WIDTH,
  SKELETON_LINE_RADIUS,
  SKELETON_META_HEIGHT,
  SKELETON_THUMB_RADIUS,
  SKELETON_TITLE_HEIGHT,
  THUMB_SIZE,
} from './returnCaseLedgerRowStyles';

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
  const styles = React.useMemo(() => createReturnCaseLedgerRowStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();

  const context = item.listContext;
  const awaiting: ReturnCaseAwaiting = context.awaiting;
  const settled = RETURN_CASE_HAS_OUTCOME_STATUSES.has(item.status);

  // Whether a request for more evidence is standing on this case, unanswered. The list read that
  // ranked and counted this row carried the answer on the row itself, from the same expression it
  // ordered and counted with - so the header line above this list and the line this row renders
  // cannot answer the question differently. One value, asked once, serves the status line and the
  // action line alike.
  const evidenceRequested = context.evidenceRequested === true;
  const evidenceRecord = { stated: evidenceRequested };

  const status = getReturnCaseStatusLabel(item, evidenceRecord);
  // Named by the same helper the surface that acts on this row uses, so the row
  // and the sheet cannot end up describing the same case with different words.
  const title = returnCaseRowTitle(item);

  const counterparty = viewerRole === 'buyer' ? context.sellerUsername : context.buyerUsername;
  const date = formatShortDate(item.createdAt);
  const contextParts = viewerRole === 'buyer'
    ? [date, counterparty ? `@${counterparty}` : null].filter(Boolean)
    : [counterparty ? `From @${counterparty}` : null, date].filter(Boolean);
  const contextLine = contextParts.join(' Â· ');

  // The reader's own next step, in the same words the order row uses. A case
  // waiting on the other side renders nothing here: it is not their work. A case
  // that has asked this reader for evidence is the one exception, and it is stated
  // from the same fact the status line above was resolved from.
  const actionLine = returnCaseActionLine({
    role: viewerRole,
    awaiting,
    status: item.status,
    respondBy: item.stepInEligibleAt,
    evidenceRequested,
    formatDate: formatShortDate,
  });

  // Whether the reader still has a move to make on this case, and what that move
  // is called. This is the gate the case's own action surface renders its
  // controls from (utils/returnCase.ts): a row may only offer a control the
  // surface behind it can honour, and a case whose next move belongs to somebody
  // else â€” the seller opening a parcel, Thryft deciding an appeal, money already
  // on its way â€” offers none.
  // A restatement of the parcel is added to that gate for one reason: this row
  // states the tracking, so it is where a buyer finds out it is wrong, and the
  // surface it opens renders the control that fixes it against the same endpoint
  // the server accepts it on. It is not a step the reader owes, which is why it is
  // a separate helper rather than another entry in the action map - the row would
  // otherwise be blaming them for a delay they caused by mistyping a number.
  const legalAction = viewerRole === 'buyer'
    ? buyerReturnAction(item.status) ?? returnCaseShipmentCorrection(item)
    : null;

  // Where the row already states the step the reader owes â€” the line the order
  // row prints for the same case â€” that statement becomes the control, so the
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
  // order page reads it â€” the two surfaces cannot disagree about a deadline.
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

  // Priced by the same function the seller's queue prices this case with, on the
  // order total this list read carried. Where the list could not read the order the
  // case belongs to there is no figure to state, and the money column stays empty.
  const claim = resolveReturnCaseClaim(item, context.orderTotalGbp);
  const claimText = claim === null ? null : formatFromFiat(claim.amountGbp, 'GBP');
  // A screen reader needs the word, not just the number: Â£8.00 is a very
  // different fact as an offer, an agreement, a claim, or money that has landed.
  const claimSpoken = claim === null || claimText === null
    ? null
    : `${claimText} ${RETURN_CASE_CLAIM_WORDS[claim.basis]}`;
  // What the buyer sent back. A buyer who posted a parcel and recorded a
  // tracking reference has never been shown it again anywhere in this app; this
  // row is where they come to check whether their return is moving.
  const parcel = describeReturnCaseShipment(item);

  const accessibilityLabel = [
    title,
    status,
    contextLine,
    claimSpoken,
    parcel?.spoken ?? null,
    // Where the row carries the step as a control, the control says it. The row
    // does not also say it â€” the same sentence read out twice is not more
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
        {/* What this case records about its parcel, in the same words the case's
            own card and the seller's queue use. A buyer checking whether their
            return is moving is checking a tracking reference; a buyer who posted
            the parcel themselves recorded it and has never been shown it again. */}
        <ReturnCaseShipmentFacts caseFacts={item} />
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
  const styles = React.useMemo(
    () => createReturnCaseLedgerRowStyles(colors),
    [colors],
  );
  return (
    <View>
      {Array.from({ length: count }).map((_, index) => (
        <View key={index} style={styles.skeletonRow}>
          <SkeletonLoader
            width={THUMB_SIZE}
            height={THUMB_SIZE}
            borderRadius={SKELETON_THUMB_RADIUS}
          />
          <View style={styles.info}>
            <SkeletonLoader
              width="60%"
              height={SKELETON_TITLE_HEIGHT}
              borderRadius={SKELETON_LINE_RADIUS}
            />
            <SkeletonLoader
              width="42%"
              height={SKELETON_META_HEIGHT}
              borderRadius={SKELETON_LINE_RADIUS}
            />
          </View>
          <SkeletonLoader
            width={SKELETON_FIGURE_WIDTH}
            height={SKELETON_TITLE_HEIGHT}
            borderRadius={SKELETON_LINE_RADIUS}
          />
        </View>
      ))}
    </View>
  );
}
