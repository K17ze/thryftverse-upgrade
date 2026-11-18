import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Control, Stroke, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import type { HouseGlyphName } from '../common/HouseGlyphs';
import { AppInput } from '../ui/AppInput';
import { haptics } from '../../utils/haptics';
import type { ReturnCase, ReturnCaseStatus, ReturnRemedy } from '../../services/returnsApi';
import { RETURN_WITHDRAWAL_OPTIONS, type ReturnWithdrawalReason } from '../../services/returnsApi';
// The states a return is still its buyer's own to end come from the same owner that
// now words the account of a closed case, so the control that offers the ending and
// the record of one cannot disagree: RETURN_CASE_WITHDRAWABLE_STATUSES is the client
// mirror of the server's BUYER_WITHDRAWABLE_STATUSES
// (backend src/routes/returns.ts), and from 'reverse_shipped' on the return is a
// parcel the seller is expecting, so the route out of that state is the escalation
// this surface already offers.
import {
  RETURN_CASE_WITHDRAWABLE_STATUSES,
  describeReturnCaseEvidenceRoom,
  describeReturnCaseEvidenceShortfall,
  returnCaseShipmentCorrection,
} from '../../utils/returnCase';
import type { OrderRole } from './orderCapabilities';
import { useSupportEvidenceFiles } from '../../hooks/support/useSupportEvidenceFiles';
import { SupportEvidenceFileList } from '../support/SupportEvidenceFileList';
import { SUPPORT_EVIDENCE_MAX_FILES } from '../../services/supportEvidence';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/**
 * Legal state-machine transitions for a return case — mirrors
 * backend routes/returns.ts VALID_TRANSITIONS. Every action the card
 * renders maps 1:1 to a server route; nothing here invents a transition.
 */
export type ReturnCaseAction =
  | { type: 'decision'; decision: 'approved' | 'rejected'; reason: string }
  | { type: 'reverse_shipment'; carrier: string; trackingNumber: string; labelUrl?: string }
  | { type: 'receipt' }
  | { type: 'inspection'; notes: string; condition: string }
  | { type: 'remedy'; remedy: ReturnRemedy; amountGbp?: number; notes?: string }
  | { type: 'remedy_accept' }
  | { type: 'remedy_reject'; reason: string }
  | { type: 'appeal'; reason: string }
  /** Buyer ends their own request — POST /return-cases/:id/withdraw. Legal only
   *  while the item is still with the buyer; the server answers 409 with its own
   *  wording otherwise, and that wording is what the caller shows. */
  | { type: 'withdraw'; reason: ReturnWithdrawalReason; note?: string }
  /** Buyer evidence — POST /return-cases/:id/evidence, which appends. The server only
   *  accepts verified upload URLs while the case is in 'requested'/'evidence_review', and
   *  refuses an append that takes the case past the attachments one case holds
   *  (RETURN_CASE_EVIDENCE_LIMIT). A request that asked to restate the case's whole set
   *  could not say which attachment it meant, so the route no longer offers one: taking
   *  one back is its own action, below. */
  | { type: 'evidence'; urls: string[] }
  /** Buyer takes one attachment off their own case —
   *  DELETE /return-cases/:id/evidence/:evidenceId. The id is the one the case's record
   *  gave that attachment, read from the tile this action was reached from, so the
   *  sentence "remove this photograph" is something the record can act on. Same window and
   *  same reader as an append; the case's state is deliberately not moved by it. */
  | { type: 'evidence-remove'; evidenceId: string }
  /** Seller asks for more evidence before deciding — POST /return-cases/:id/evidence-request.
   *  The note is what the seller needs, and the route requires it: an ask that does not say what
   *  would answer it leaves the buyer guessing at what to send. Legal only while the case is at
   *  'requested'/'evidence_review'. At 'requested' it moves the case onto the state the case's
   *  own state table already names — a return waiting on evidence — and at 'evidence_review' it
   *  records the ask and leaves the case where it is. What the seller writes lands in the
   *  transition's own words, which is what the case's account quotes back as theirs. */
  | { type: 'evidence-request'; note: string };

type FormKind =
  | 'decision_approved'
  | 'decision_rejected'
  | 'shipment'
  | 'inspection'
  | 'remedy'
  | 'appeal'
  | 'remedy_reject'
  | 'withdraw'
  | 'evidence'
  | 'evidence-ask';

const REMEDY_OPTIONS: { remedy: ReturnRemedy }[] = [
  { remedy: 'full_refund' },
  { remedy: 'partial_refund' },
  { remedy: 'replacement' },
  { remedy: 'repair' },
  { remedy: 'reject' },
];

interface ActionRowProps {
  label: string;
  /** The row renders through AppIcon, so the mark may be one of this app's drawn
   *  nouns or a real Ionicons key. It used to be typed to the Ionicons library alone,
   *  which made the house vocabulary unreachable here by type. */
  icon: HouseGlyphName | React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** What pressing this row does, for a reader who cannot see the form it opens.
   *  Optional because most of these rows submit directly, and saying so would be
   *  noise; a row that opens a prefilled form is the case where it is not. */
  hint?: string;
}

interface Props {
  returnCase: ReturnCase;
  role: OrderRole;
  isSubmitting: boolean;
  onAction: (action: ReturnCaseAction) => void;
  formatPrice: (amountGbp: number) => string;
}

/**
 * Buyer evidence-append form — the typed file list (photo + PDF, per-file
 * uploading/failed + server ids). Only verified upload URLs are dispatched
 * as the 'evidence' action; in-flight and failed rows gate the submit.
 * Rendered only while the backend still accepts evidence (requested /
 * evidence_review); the server re-validates the window itself.
 */
function ReturnEvidenceForm({
  isSubmitting,
  room,
  onCancel,
  onSubmit,
}: {
  isSubmitting: boolean;
  /** How many more attachments this case can still hold. The picker is capped to
   *  the smaller of that and this app's per-submission cap, so a file list never
   *  offers a count the record would refuse, and the count line it shows is the
   *  room that is really there. */
  room: number;
  onCancel: () => void;
  onSubmit: (urls: string[]) => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');
  const { show } = useToast();
  const styles = useMemo(() => createStyles(), []);
  const maxFiles = Math.min(SUPPORT_EVIDENCE_MAX_FILES, Math.max(1, room));
  const evidence = useSupportEvidenceFiles({
    maxFiles,
    show,
  });

  const canAttach =
    evidence.uploadedUrls.length > 0 &&
    !evidence.isUploading &&
    !evidence.hasFailedFiles;

  return (
    <View style={styles.form}>
      <SupportEvidenceFileList
        files={evidence.files}
        maxFiles={SUPPORT_EVIDENCE_MAX_FILES}
        canAdd={evidence.canAdd}
        onAddPhotos={() => void evidence.pickPhotos()}
        onTakePhoto={() => void evidence.takePhoto()}
        onAddDocument={() => void evidence.pickDocument()}
        onRetry={evidence.retryFile}
        onRemove={evidence.removeFile}
      />
      <View style={styles.formActions}>
        <Pressable
          onPress={onCancel}
          disabled={isSubmitting}
          accessibilityRole="button"
          accessibilityLabel={t('common:buttons.cancel')}
          style={({ pressed }) => [styles.formCancel, pressed && styles.pressed]}
        >
          <Text style={[styles.formCancelText, { color: colors.textMuted }]}>{t('common:buttons.cancel')}</Text>
        </Pressable>
        <Pressable
          onPress={() => onSubmit(evidence.uploadedUrls)}
          disabled={isSubmitting || !canAttach}
          accessibilityRole="button"
          accessibilityLabel={t('returnCase.attachEvidence')}
          accessibilityState={{ busy: isSubmitting, disabled: isSubmitting || !canAttach }}
          style={({ pressed }) => [
            styles.formSubmit,
            { backgroundColor: colors.brand },
            (pressed || isSubmitting || !canAttach) && styles.pressed,
          ]}
        >
          <Text style={[styles.formSubmitText, { color: colors.textInverse }]}>
            {isSubmitting ? t('returnCase.submitting') : t('returnCase.attachEvidence')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Per-role, per-status transition controls for the return case card.
 * Only transitions legal for the current status are rendered — the server
 * still re-validates (409 on an illegal move), so this is a UX mirror, not
 * a second source of truth.
 */
export function ReturnCaseActions({ returnCase, role, isSubmitting, onAction, formatPrice }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');
  const [activeForm, setActiveForm] = useState<FormKind | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [carrierText, setCarrierText] = useState('');
  const [trackingText, setTrackingText] = useState('');
  const [labelUrlText, setLabelUrlText] = useState('');
  const [conditionText, setConditionText] = useState('');
  const [notesText, setNotesText] = useState('');
  const [remedyChoice, setRemedyChoice] = useState<ReturnRemedy>('full_refund');
  const [remedyAmountText, setRemedyAmountText] = useState('');
  const [withdrawReason, setWithdrawReason] = useState<ReturnWithdrawalReason>('keeping_item');
  const [withdrawNote, setWithdrawNote] = useState('');

  const styles = useMemo(() => createStyles(), []);
  const status: ReturnCaseStatus = returnCase.status;
  const isBuyer = role === 'buyer';

  const remedyText = (remedy: ReturnRemedy | null): string => {
    if (remedy === 'reject') return t('returnCase.remedy.no_refund_offered');
    if (remedy === null) return t('returnCase.remedy.pending');
    return t(`returnCase.remedy.${remedy}`);
  };
  // Whether this case can take more attachments, and how many, is answered by the
  // owner that mirrors the append route's own rules — the states it accepts, the
  // reader it accepts, and the room its contracts leave. Nothing here decides a
  // limit of its own.
  const evidenceRoom = describeReturnCaseEvidenceRoom(
    returnCase,
    isBuyer ? 'buyer' : 'seller',
  );

  const openForm = (kind: FormKind, presetReason = '') => {
    haptics.tap();
    setReasonText(presetReason);
    setActiveForm(kind);
  };

  // The shipment form opens the same way whether it is filling in a fact or
  // changing one, and it starts from what the case records. At 'approved' those
  // columns are empty, so the form is empty. At 'reverse_shipped' they hold the
  // reference this reader is here to fix, and asking them to retype a tracking
  // number they can already see on the card above the form would be busywork.
  const openShipmentForm = () => {
    haptics.tap();
    setCarrierText(returnCase.returnCarrier ?? '');
    setTrackingText(returnCase.returnTrackingNumber ?? '');
    setLabelUrlText(returnCase.returnLabelUrl ?? '');
    setActiveForm('shipment');
  };

  const submit = (action: ReturnCaseAction) => {
    haptics.tap();
    onAction(action);
  };

  const ActionRow = ({ label, icon, onPress, disabled, danger, hint }: ActionRowProps) => (
    <Pressable
      style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
      onPress={onPress}
      disabled={disabled || isSubmitting}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ busy: isSubmitting }}
    >
      <AppIcon name={icon} size="compact" color={danger ? 'dangerText' : 'brand'} decorative />
      <Text style={[styles.actionText, { color: danger ? colors.dangerText : colors.brand }]}>{label}</Text>
    </Pressable>
  );

  const FormShell = ({ children, submitLabel, submitDisabled, onSubmit }: {
    children: React.ReactNode;
    submitLabel: string;
    submitDisabled?: boolean;
    onSubmit: () => void;
  }) => (
    <View style={styles.form}>
      {children}
      <View style={styles.formActions}>
        <Pressable
          onPress={() => setActiveForm(null)}
          disabled={isSubmitting}
          accessibilityRole="button"
          accessibilityLabel={t('common:buttons.cancel')}
          style={({ pressed }) => [styles.formCancel, pressed && styles.pressed]}
        >
          <Text style={[styles.formCancelText, { color: colors.textMuted }]}>{t('common:buttons.cancel')}</Text>
        </Pressable>
        <Pressable
          onPress={onSubmit}
          disabled={isSubmitting || submitDisabled}
          accessibilityRole="button"
          accessibilityLabel={submitLabel}
          accessibilityState={{ busy: isSubmitting, disabled: isSubmitting || !!submitDisabled }}
          style={({ pressed }) => [
            styles.formSubmit,
            { backgroundColor: colors.brand },
            (pressed || isSubmitting || submitDisabled) && styles.pressed,
          ]}
        >
          <Text style={[styles.formSubmitText, { color: colors.textInverse }]}>
            {isSubmitting ? t('returnCase.submitting') : submitLabel}
          </Text>
        </Pressable>
      </View>
    </View>
  );

  // Restating the parcel a case already records is not a move on the state table -
  // the case stays where it is - so it appears in neither role's action map. It is
  // offered here, at the case's own action surface, in the words the same helper
  // the other surfaces use gives it, and only in the states where the server would
  // accept it (utils/returnCase.ts mirrors decideReverseShipment).
  const shipmentCorrection = returnCaseShipmentCorrection(returnCase);

  // Either party may record the reverse shipment once the return is approved
  // (POST /return-cases/:id/reverse-shipment accepts buyer, seller or
  // operator). Usually the buyer, who holds the item, posts it back; a seller
  // may instead supply the tracking for a label they issued.
  const shipmentForm = activeForm === 'shipment' ? (
    <FormShell
      submitLabel={shipmentCorrection ? t('returnCase.saveTrackingCorrected') : t('returnCase.saveTracking')}
      submitDisabled={!carrierText.trim() || !trackingText.trim()}
      onSubmit={() =>
        submit({
          type: 'reverse_shipment',
          carrier: carrierText.trim(),
          trackingNumber: trackingText.trim(),
          labelUrl: labelUrlText.trim() || undefined,
        })
      }
    >
      <AppInput appearance="outline" placeholder={t('returnCase.carrierPlaceholder')} value={carrierText} onChangeText={setCarrierText} maxLength={100} />
      <AppInput appearance="outline" placeholder={t('shipment.trackingNumber')} value={trackingText} onChangeText={setTrackingText} maxLength={200} autoCapitalize="characters" />
      {isBuyer ? null : (
        <AppInput appearance="outline" placeholder={t('returnCase.labelUrlPlaceholder')} value={labelUrlText} onChangeText={setLabelUrlText} keyboardType="url" autoCapitalize="none" />
      )}
    </FormShell>
  ) : null;

  // The row is secondary by design: at 'reverse_shipped' the step the reader owes
  // is the one beside it - confirm the parcel arrived, or wait for them to do so.
  // This is the repair, not the obligation, and it is only mounted where the case
  // actually has a parcel recorded.
  const shipmentRow = shipmentCorrection && activeForm !== 'shipment' ? (
    <ActionRow
      label={t('returnCase.correctTracking')}
      icon="cube-outline"
      onPress={openShipmentForm}
      hint={t('returnCase.shipmentHint')}
    />
  ) : null;

  // ── Seller transitions ──
  if (!isBuyer) {
    const awaitingDecision = status === 'requested' || status === 'evidence_review';
    // Whether the record states this case is short of what its reason asks for. The requirement
    // is the server's and travels on the case read; this only compares it against what the case
    // holds. Null means the reason asks for nothing, which is not the same claim as nothing
    // being needed, and it is treated as the difference it is.
    const evidenceShortfall = describeReturnCaseEvidenceShortfall(returnCase);

    const decisionRows = awaitingDecision ? (
      <>
        <ActionRow
          label={t('returnCase.approveReturn')}
          icon="checkmark-circle-outline"
          onPress={() => openForm('decision_approved', t('returnCase.approveReturnReason'))}
        />
        <ActionRow
          label={t('returnCase.declineReturn')}
          icon="close-circle-outline"
          danger
          onPress={() => openForm('decision_rejected')}
        />
      </>
    ) : null;

    // The step that a ruling does not have to wait for. Where the record says the case is short
    // of what its own reason asks for, the seller is being asked to decide on evidence they do
    // not have, and Approve and Decline are the only two answers that never needed it - so the
    // ask goes first and the ruling stays below it. Where the case has what it asks for, Approve
    // keeps the dominant place and this takes the position every other secondary step in this
    // block has, the way correcting a tracking number sits beside "Item received" rather than
    // above it. Both orderings are the record's, not a preference about what sellers usually do.
    const askRow = awaitingDecision ? (
      <ActionRow
        label={t('returnCase.askEvidence')}
        icon="chatbubble-ellipses-outline"
        onPress={() => openForm('evidence-ask')}
        hint={t('returnCase.askEvidenceHint')}
      />
    ) : null;

    return (
      <View style={styles.container}>
        {evidenceShortfall !== null ? (
          <>
            {askRow}
            {decisionRows}
          </>
        ) : (
          <>
            {decisionRows}
            {askRow}
          </>
        )}
        {status === 'approved' && (
          <ActionRow
            label={t('returnCase.addReturnTracking')}
            icon="cube-outline"
            onPress={openShipmentForm}
          />
        )}
        {status === 'reverse_shipped' && (
          <>
            <ActionRow
              label={t('returnCase.itemReceived')}
              icon="archive-outline"
              onPress={() => submit({ type: 'receipt' })}
            />
            {shipmentRow}
          </>
        )}
        {status === 'received' && (
          <ActionRow
            label={t('returnCase.recordInspection')}
            icon="search-outline"
            onPress={() => openForm('inspection')}
          />
        )}
        {status === 'inspected' && (
          <ActionRow
            label={t('returnCase.proposeRemedy')}
            icon="cash-outline"
            onPress={() => openForm('remedy')}
          />
        )}

        {activeForm === 'decision_approved' || activeForm === 'decision_rejected' ? (
          <FormShell
            submitLabel={activeForm === 'decision_approved' ? t('returnCase.approve') : t('returnCase.decline')}
            submitDisabled={!reasonText.trim()}
            onSubmit={() =>
              submit({
                type: 'decision',
                decision: activeForm === 'decision_approved' ? 'approved' : 'rejected',
                reason: reasonText.trim(),
              })
            }
          >
            <AppInput
              appearance="outline"
              placeholder={activeForm === 'decision_approved' ? t('returnCase.noteForBuyerPlaceholder') : t('returnCase.declineReasonPlaceholder')}
              value={reasonText}
              onChangeText={setReasonText}
              maxLength={1000}
              multiline
            />
          </FormShell>
        ) : null}

        {activeForm === 'evidence-ask' ? (
          // The ask is the note, so the note is required: the route refuses an empty one, and an
          // ask that does not say what would answer it leaves the buyer sending something else.
          // What the case's reason already asks for is stated on this same surface above the
          // controls, so it is not restated here - this field is for what this case needs beyond
          // that. The 500 characters is the bound the route carries, which is deliberately shorter
          // than a decision's: this is a request, not a ruling.
          <FormShell
            submitLabel={t('returnCase.askBuyer')}
            submitDisabled={!reasonText.trim()}
            onSubmit={() => submit({ type: 'evidence-request', note: reasonText.trim() })}
          >
            <AppInput
              appearance="outline"
              placeholder={t('returnCase.evidenceAskPlaceholder')}
              value={reasonText}
              onChangeText={setReasonText}
              maxLength={500}
              multiline
            />
          </FormShell>
        ) : null}

        {shipmentForm}

        {activeForm === 'inspection' ? (
          <FormShell
            submitLabel={t('returnCase.recordInspection')}
            submitDisabled={!notesText.trim() || !conditionText.trim()}
            onSubmit={() =>
              submit({ type: 'inspection', notes: notesText.trim(), condition: conditionText.trim() })
            }
          >
            <AppInput appearance="outline" placeholder={t('returnCase.conditionPlaceholder')} value={conditionText} onChangeText={setConditionText} maxLength={100} />
            <AppInput appearance="outline" placeholder={t('returnCase.inspectionNotesPlaceholder')} value={notesText} onChangeText={setNotesText} maxLength={2000} multiline />
          </FormShell>
        ) : null}

        {activeForm === 'remedy' ? (
          <FormShell
            submitLabel={t('returnCase.proposeRemedy')}
            submitDisabled={
              remedyChoice === 'partial_refund' &&
              (!remedyAmountText.trim() || !Number.isFinite(Number(remedyAmountText)) || Number(remedyAmountText) <= 0)
            }
            onSubmit={() =>
              submit({
                type: 'remedy',
                remedy: remedyChoice,
                amountGbp:
                  remedyChoice === 'partial_refund' ? Number(remedyAmountText) : undefined,
                notes: notesText.trim() || undefined,
              })
            }
          >
            <View style={styles.remedyChips}>
              {REMEDY_OPTIONS.map((option) => {
                const selected = remedyChoice === option.remedy;
                return (
                  <Pressable
                    key={option.remedy}
                    onPress={() => { haptics.tap(); setRemedyChoice(option.remedy); }}
                    accessibilityRole="button"
                    accessibilityLabel={remedyText(option.remedy)}
                    accessibilityState={{ selected }}
                    style={({ pressed }) => [
                      styles.remedyChip,
                      { borderColor: selected ? colors.brand : colors.border },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.remedyChipText, { color: selected ? colors.brand : colors.textSecondary }]}>
                      {remedyText(option.remedy)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {remedyChoice === 'partial_refund' ? (
              <AppInput
                appearance="outline"
                placeholder={t('returnCase.refundAmountPlaceholder')}
                value={remedyAmountText}
                onChangeText={setRemedyAmountText}
                keyboardType="decimal-pad"
              />
            ) : null}
            <AppInput appearance="outline" placeholder={t('returnCase.notesOptionalPlaceholder')} value={notesText} onChangeText={setNotesText} maxLength={2000} multiline />
          </FormShell>
        ) : null}
      </View>
    );
  }

  // ── Buyer transitions ──
  return (
    <View style={styles.container}>
      {/* The append control is offered only where the record will take what it adds.
          describeReturnCaseEvidenceRoom answers with the states the route accepts, the
          reader the route accepts, and the room the contracts leave; a case holding
          its full set of attachments gets no button that can only produce a refusal,
          and a seller never sees a control the server answers 403. The counterpart —
          taking something back off a case that already holds it — is not here: it is
          on the attachment itself, in components/returns/ReturnCaseClaimFacts.tsx,
          because a control that removes one thing belongs on the thing it removes
          and not in a list of verbs. That is where the reference puts it too, on the
          cell (PhotoCellUxState's remove state, ev_33746e008c6dc907fc880fc59edc038eac5c7281013418bbaa8ddfb6417ac4e5). */}
      {evidenceRoom?.canAdd === true && activeForm !== 'evidence' && (
        <ActionRow
          label={t('returnCase.addEvidence')}
          icon="camera-outline"
          onPress={() => openForm('evidence')}
          hint={t('returnCase.addEvidenceHint')}
        />
      )}
      {status === 'approved' && activeForm !== 'shipment' && (
        <ActionRow
          label={t('returnCase.sentBackAddTracking')}
          icon="cube-outline"
          onPress={openShipmentForm}
        />
      )}
      {shipmentRow}
      {shipmentForm}
      {status === 'remedy_proposed' && (
        <View style={styles.remedySummary}>
          <Text style={[styles.remedySummaryTitle, { color: colors.textPrimary }]}>
            {remedyText(returnCase.proposedRemedy)}
            {returnCase.remedyAmountGbp != null ? ` · ${formatPrice(returnCase.remedyAmountGbp)}` : ''}
          </Text>
          <ActionRow
            label={t('returnCase.acceptRemedy')}
            icon="checkmark-circle-outline"
            onPress={() => submit({ type: 'remedy_accept' })}
          />
          <ActionRow
            label={t('returnCase.declineRemedyEscalate')}
            icon="protection"
            onPress={() => openForm('remedy_reject')}
          />
        </View>
      )}
      {status === 'rejected' && (
        <ActionRow
          label={t('returnCase.appealDecision')}
          icon="protection"
          onPress={() => openForm('appeal')}
        />
      )}

      {/* Ending a return you started. Until now the only way out of an
          unanswered request belonged to somebody else — the seller decided, the
          buyer escalated, an operator closed it — so a buyer who no longer wanted
          a return had no way to say so, and the case kept the seller's response
          obligation open. Placed after the actions that move a case forward:
          this one steps out of it. */}
      {RETURN_CASE_WITHDRAWABLE_STATUSES.has(status) && activeForm !== 'withdraw' && (
        <ActionRow
          label={t('returnCase.withdrawRequest')}
          icon="close-circle-outline"
          danger
          onPress={() => openForm('withdraw')}
        />
      )}
      {activeForm === 'withdraw' ? (
        <FormShell
          submitLabel={t('returnCase.withdrawSubmit')}
          submitDisabled={withdrawReason === 'other' && withdrawNote.trim().length === 0}
          onSubmit={() =>
            submit({
              type: 'withdraw',
              reason: withdrawReason,
              note: withdrawNote.trim() || undefined,
            })
          }
        >
          <Text style={[styles.formNote, { color: colors.textSecondary }]}>
            {t('returnCase.withdrawNote')}
          </Text>
          <View
            style={styles.remedyChips}
            accessibilityRole="radiogroup"
            accessibilityLabel={t('returnCase.withdrawReasonA11y')}
          >
            {RETURN_WITHDRAWAL_OPTIONS.map((option) => {
              const selected = withdrawReason === option.code;
              return (
                <Pressable
                  key={option.code}
                  onPress={() => { haptics.tap(); setWithdrawReason(option.code); }}
                  accessibilityRole="button"
                  accessibilityLabel={t(`returnCase.withdrawReason.${option.code}`)}
                  accessibilityState={{ selected }}
                  style={({ pressed }) => [
                    styles.remedyChip,
                    { borderColor: selected ? colors.brand : colors.border },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.remedyChipText, { color: selected ? colors.brand : colors.textSecondary }]}>
                    {t(`returnCase.withdrawReason.${option.code}`)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <AppInput
            appearance="outline"
            placeholder={withdrawReason === 'other' ? t('returnCase.withdrawNoteRequiredPlaceholder') : t('returnCase.withdrawNoteOptionalPlaceholder')}
            value={withdrawNote}
            onChangeText={setWithdrawNote}
            maxLength={1000}
            multiline
          />
        </FormShell>
      ) : null}

      {activeForm === 'evidence' ? (
        <ReturnEvidenceForm
          isSubmitting={isSubmitting}
          room={evidenceRoom?.room ?? 0}
          onCancel={() => setActiveForm(null)}
          onSubmit={(urls) => submit({ type: 'evidence', urls })}
        />
      ) : null}

      {activeForm === 'appeal' || activeForm === 'remedy_reject' ? (
        <FormShell
          submitLabel={activeForm === 'appeal' ? t('returnCase.submitAppeal') : t('returnCase.declineRemedySubmit')}
          submitDisabled={!reasonText.trim()}
          onSubmit={() =>
            submit(
              activeForm === 'appeal'
                ? { type: 'appeal', reason: reasonText.trim() }
                : { type: 'remedy_reject', reason: reasonText.trim() }
            )
          }
        >
          <AppInput
            appearance="outline"
            placeholder={activeForm === 'appeal' ? t('returnCase.appealPlaceholder') : t('returnCase.remedyRejectPlaceholder')}
            value={reasonText}
            onChangeText={setReasonText}
            maxLength={1000}
            multiline
          />
        </FormShell>
      ) : null}
    </View>
  );
}

const createStyles = () => StyleSheet.create({
  container: {
    gap: Space.xs,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingVertical: Space.xs,
    minHeight: Control.row,
  },
  actionText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  pressed: {
    opacity: 0.6,
  },
  form: {
    gap: Space.sm,
    paddingTop: Space.xs,
  },
  formNote: {
    fontSize: TypographyV2.caption.size,
    lineHeight: TypographyV2.caption.lineHeight,
    fontFamily: TypographyV2.caption.fontFamily,
  },
  formActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: Space.sm,
  },
  formCancel: {
    paddingVertical: Space.xs,
    paddingHorizontal: Space.sm,
    minHeight: Control.row,
    justifyContent: 'center',
  },
  formCancelText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
  formSubmit: {
    paddingVertical: Space.xsSm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    minHeight: Control.row,
    justifyContent: 'center',
  },
  formSubmitText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  remedyChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.xs,
  },
  remedyChip: {
    borderWidth: Stroke.standard,
    borderRadius: Radius.full,
    paddingVertical: Space.xs,
    paddingHorizontal: Space.smPlus,
  },
  remedyChipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  remedySummary: {
    gap: Space.xs,
  },
  remedySummaryTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
  },
});
