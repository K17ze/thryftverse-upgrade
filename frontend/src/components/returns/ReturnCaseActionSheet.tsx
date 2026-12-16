/**
 * ReturnCaseActionSheet — a return case, opened for action, over the surface that
 * named it.
 *
 * Two surfaces reach it: a buyer pressing the move on their returns ledger, a seller
 * pressing the move on the queue in the Seller Hub. They press the same thing, so
 * they get the same sheet — the case named in the words the reader just pressed, its
 * state as the case's own read states it, and the order page's controls underneath.
 * Those controls are components/orders/ReturnCaseActions.tsx, unchanged: it is the
 * only place in this app that decides what a transition costs or how it is worded,
 * and a second surface inventing its own controls is how two surfaces end up offering
 * a reader two different sets of moves on one case.
 *
 * This component decides nothing about the case. It adds two sentences of its own,
 * both of which the reader would otherwise have to infer: what the server said about
 * the move they attempted, and when nothing further is theirs to do. Under the controls
 * it renders the account the case's own read carried with the case —
 * components/returns/ReturnCaseHistory.tsx, worded by describeReturnCaseAccount in
 * utils/returnCase.ts — which is the record of every decision already taken on this
 * return, including the reason each side gave for making it. That is the one part of
 * this sheet that speaks about the past, and the reason it sits below the controls and
 * carries a heading of its own: a line about a decision someone already made must not
 * be read as the statement of what the case is now.
 *
 * Above the controls it renders what the case is about: components/returns/
 * ReturnCaseClaimFacts.tsx, worded by describeReturnCaseEntitlement,
 * describeReturnCaseStatement and returnCaseEvidenceLabel in utils/returnCase.ts —
 * the entitlement a return was opened under, the buyer's own account of the item, and
 * the media only they are allowed to attach. Every case read already carried all
 * three, and no surface had ever shown one of them. Where the record still accepts a
 * change to that media — the reader the evidence route accepts, a case at the states
 * it accepts — the removal is offered on the attachment itself, through the same
 * action machinery as every other move on the case, so a refusal reaches the reader
 * the way every other refusal does and the host's refetch on an accepted move is what
 * makes the tiles, the count and the shortfall line agree again. The sheet therefore holds one
 * ordering and does not mix it: what this case is now, what it is asking of the
 * reader, and only then what has already happened to it.
 *
 * It has the states the request actually has. Reading a case shows bars in the shape
 * of the controls they are waiting for, not a spinner alone in an empty sheet. A
 * failed read says what failed and offers the read again — and shows no state for the
 * case, because the row's copy of it is not evidence for what the case is now. A
 * refused transition stays above the form that can still be corrected. An accepted
 * transition is followed by the case's next permitted move, which is why the sheet
 * stays open: a seller who has approved a request still has to send the parcel back,
 * and closing the sheet would only send them to the row that sent them. Nothing here
 * re-derives state locally — the case shown after a transition is the case the server
 * described afterwards.
 */
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomSheet } from '../BottomSheet';
import { ReturnCaseActions } from '../orders/ReturnCaseActions';
import { ReturnCaseHistory } from './ReturnCaseHistory';
import { ReturnCaseClaimFacts, returnCaseEvidenceViewerMedia } from './ReturnCaseClaimFacts';
import { ReturnCaseShipmentFacts } from './ReturnCaseShipmentFacts';
import { FullscreenMediaViewer } from '../product/FullscreenMediaViewer';
import type { OrderRole } from '../orders/orderCapabilities';
import {
  getReturnCaseStatusLabel,
  buyerReturnAction,
  sellerReturnAction,
  describeReturnCaseEvidenceRoom,
  returnCaseShipmentCorrection,
} from '../../utils/returnCase';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { FontFamily, HitSlop, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { haptics } from '../../utils/haptics';
import type { ReturnCaseActionSheetState } from '../../hooks/useReturnCaseActionSheet';
import { IconSize } from '../../theme/iconTokens';

/** Fixed widths for the reading state: bars in the shape of the controls they are
 *  waiting for, deterministic, so nothing reflows when the case arrives. */
const READING_WIDTHS = ['62%', '86%', '44%'] as const;

export interface ReturnCaseActionSheetProps<T> {
  onDismiss: () => void;
  /** What the row called this case. A sheet that names a case differently from the
   *  row that opened it makes the reader wonder whether they are in the right place. */
  title: string;
  /** Which side of the case the reader is on. The controls and the gate follow it. */
  role: OrderRole;
  /** The state owned by useReturnCaseActionSheet. */
  state: ReturnCaseActionSheetState<T>;
  formatPrice: (amountGbp: number) => string;
}

export function ReturnCaseActionSheet<T>({
  onDismiss,
  title,
  role,
  state,
  formatPrice,
}: ReturnCaseActionSheetProps<T>) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const returnCase = state.returnCase;
  // The same gate the row asked. If the case no longer permits a move for this
  // reader — a transition just taken, or a case that moved elsewhere while the sheet
  // was closed — the sheet says which, in one plain sentence, instead of rendering
  // an empty panel under a title.
  const legalMove = returnCase
    ? (role === 'buyer' ? buyerReturnAction(returnCase.status) : sellerReturnAction(returnCase.status))
    : null;
  // Restating the parcel a case records is not a move on the state table, so it is
  // in neither role's action map - and a buyer at 'reverse_shipped' has no legal
  // move left at all. Opening the controls anyway, for that one act, is the
  // difference between a sheet that lets a reader fix a tracking they typed wrong
  // and a sheet that tells them nothing is needed from them while their seller is
  // watching for a parcel under the wrong reference.
  const shipmentCorrection = returnCase ? returnCaseShipmentCorrection(returnCase) : null;
  const canAct = legalMove !== null || shipmentCorrection !== null;

  // Which attachment the reader asked to see full size, and what the viewer is
  // given. Both come from describeReturnCaseEvidence, so the tiles in this sheet and
  // the pages in the viewer are the same list in the same order: a viewer that
  // opened a different attachment from the one that was tapped would be worse than
  // no viewer at all. The viewer belongs here, beside the sheet rather than inside
  // it, because a full-size attachment is not part of a scrolling panel — it is the
  // screen for a moment, and the sheet's own scroll is not its container.
  const [attachmentIndex, setAttachmentIndex] = useState<number | null>(null);
  const media = useMemo(
    () => (returnCase ? returnCaseEvidenceViewerMedia(returnCase, role) : []),
    [returnCase, role],
  );

  // Whether this reader may still change what the case holds. It is the same answer the
  // append control is gated by - the states the evidence route accepts, and the reader it
  // accepts - with the half that control does not ask: a case holding attachments can have
  // one taken back off it whether or not it has room for more. Nothing is offered on the
  // strength of a case looking editable; the record has to accept the change (§11).
  const evidenceRoom = returnCase ? describeReturnCaseEvidenceRoom(returnCase, role) : null;

  return (
    <>
      <BottomSheet visible onDismiss={onDismiss} snapPoint={0.7}>
      <View style={styles.sheet}>
        <Text style={styles.title} numberOfLines={2}>
          {title}
        </Text>
        {returnCase ? (
          <Text style={styles.status} numberOfLines={1}>
            {getReturnCaseStatusLabel(returnCase, { events: state.events })}
          </Text>
        ) : null}

        {returnCase ? (
          // What the case is about, above anything that can be done about it: the
          // entitlement the request was opened under, the buyer's own account of the
          // item, and the media they sent with it. Every case read carries these and
          // no surface has ever shown them, so a seller has been declining returns
          // without knowing the buyer paid for protection on the order, without the
          // sentence the buyer wrote, and without their photographs — and a buyer has
          // been re-reading a case without ever seeing what they submitted. The
          // attachments are tappable because this sheet can open them: full size, in
          // the same viewer the item page, the auction page and the look page use.
          <ReturnCaseClaimFacts
            caseFacts={returnCase}
            viewerRole={role}
            events={state.events}
            onOpenAttachment={setAttachmentIndex}
            // The removal goes through the same action machinery as every other move on
            // this case, so the refusal the server gives arrives in the same place as every
            // other refusal, the seller is told through the same transition record, and the
            // host's own refetch on an accepted move is what makes the tiles, the count and
            // the shortfall line agree again. It is dispatched with the id the case's read
            // carried on that tile, which is the whole point of the identity the record now
            // keeps: the sheet is not reconstructing which attachment the reader meant from
            // an address or a position, it is repeating back the one it was shown.
            onRemoveAttachment={evidenceRoom?.canEdit === true
              ? (evidenceId) => {
                  void state.run({ type: 'evidence-remove', evidenceId });
                }
              : undefined}
          />
        ) : null}

        {returnCase ? (
          // The parcel this case is about, stated above the controls that act on
          // it. A seller confirming an arrival, or a reader checking what has been
          // sent, is told which delivery the record already names — the same
          // sentence the queue row and the ledger row state.
          <ReturnCaseShipmentFacts caseFacts={returnCase} tone="case" />
        ) : null}

        {state.outcome ? (
          // Three endings, three renderings: the confirmation above the next
          // move, the refusal above the form that can still be corrected, and
          // — for a transition whose answer was lost (§37.7) — the pending
          // line, stated in the warning register rather than the refusal one
          // and announced, because the reader cannot see the wire and the
          // case re-read under it is still in flight.
          <Text
            style={
              state.outcome.tone === 'ok' ? styles.confirmation
                : state.outcome.tone === 'unknown' ? styles.pending
                  : styles.refusal
            }
            accessibilityLiveRegion={state.outcome.tone === 'unknown' ? 'polite' : undefined}
          >
            {state.outcome.text}
          </Text>
        ) : null}

        {state.phase === 'reading' ? (
          <View
            style={styles.reading}
            accessibilityRole="progressbar"
            accessibilityLabel="Reading this return"
          >
            {READING_WIDTHS.map((width) => (
              <View key={width} style={[styles.readingLine, { width }]} />
            ))}
          </View>
        ) : null}

        {state.phase === 'failed' ? (
          <>
            <Text style={styles.refusal}>{state.readError}</Text>
            <Pressable
              onPress={() => {
                haptics.tap();
                state.retry();
              }}
              accessibilityRole="button"
              accessibilityLabel="Read this return again"
              hitSlop={HitSlop.around(IconSize.micro)}
              style={({ pressed }) => [
                styles.retry,
                pressed && styles.retryPressed,
              ]}
            >
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </>
        ) : null}

        {state.phase === 'ready' && returnCase ? (
          canAct ? (
            <ReturnCaseActions
              returnCase={returnCase}
              role={role}
              isSubmitting={state.isSubmitting}
              onAction={(action) => void state.run(action)}
              formatPrice={formatPrice}
            />
          ) : (
            <Text style={styles.settled}>
              Nothing more is needed from you on this return.
            </Text>
          )
        ) : null}

        {state.phase === 'ready' && returnCase && state.events.length > 0 ? (
          // Below what is being asked of the reader, in the same sheet, because it is
          // the same case: what has already happened to it, and the words each side
          // gave for the decisions they made. A buyer who was refused is told why in
          // the seller's own sentence; a seller who is being asked to approve a
          // request can read what the buyer said when they made it; a tracking number
          // somebody corrected leaves a record the other side can see. The controls
          // stay above it and stay dominant.
          <ReturnCaseHistory
            events={state.events}
            viewerRole={role}
            formatPrice={formatPrice}
          />
        ) : null}
      </View>
      </BottomSheet>

      {media.length > 0 && attachmentIndex !== null ? (
        // Opened beside the sheet, not inside it: a full-size attachment fills the
        // window, keeps its own close control, names which attachment is showing and
        // how many there are, and offers pinch and double-tap zoom. Closing it comes
        // back to the sheet with the case still open, which is the point — looking
        // closely at an attachment was never a different place.
        <FullscreenMediaViewer
          media={media}
          initialIndex={attachmentIndex}
          visible
          onClose={() => setAttachmentIndex(null)}
        />
      ) : null}
    </>
  );
}

// The sheet holds the case's own action surface, so it carries no card of its own
// and no heading above those controls: the sheet is already the containment, and the
// case is named by the row that was just pressed. The one heading in this file belongs
// to the record under the controls, and it is there because the sheet now holds two
// different things in one voice — what this case is now, and what has happened to it.
// A reader must not take a line about a past decision for the statement of the present
// one, so the boundary between them is drawn rather than left to be guessed.
const createStyles = (colors: ThemeColors) => StyleSheet.create({
  sheet: {
    gap: Space.xs,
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
  // What the server said, said in the surface that asked: the refusal above the form
  // that can still be corrected, the confirmation above the next move, and the
  // pending line — a transition whose answer was lost — in the warning register:
  // not danger (nothing was refused) and not confirmation (nothing was proven).
  refusal: {
    fontSize: TypographyV2.caption.size,
    lineHeight: TypographyV2.caption.lineHeight,
    fontFamily: FontFamily.regular,
    color: colors.dangerText,
  },
  pending: {
    fontSize: TypographyV2.caption.size,
    lineHeight: TypographyV2.caption.lineHeight,
    fontFamily: FontFamily.medium,
    color: colors.warningText,
  },
  confirmation: {
    fontSize: TypographyV2.caption.size,
    lineHeight: TypographyV2.caption.lineHeight,
    fontFamily: FontFamily.medium,
    color: colors.textSecondary,
  },
  settled: {
    fontSize: TypographyV2.caption.size,
    lineHeight: TypographyV2.caption.lineHeight,
    fontFamily: FontFamily.regular,
    color: colors.textSecondary,
  },
  reading: {
    gap: Space.sm,
    paddingTop: Space.xs,
  },
  readingLine: {
    height: 14,
    borderRadius: Radius.sm,
    backgroundColor: colors.surfaceAlt,
  },
  retry: {
    alignSelf: 'flex-start',
    paddingVertical: Space.xxs,
  },
  retryPressed: {
    opacity: 0.6,
  },
  retryText: {
    fontSize: TypographyV2.caption.size,
    lineHeight: TypographyV2.caption.lineHeight,
    fontFamily: FontFamily.semibold,
    color: colors.brand,
  },
});
