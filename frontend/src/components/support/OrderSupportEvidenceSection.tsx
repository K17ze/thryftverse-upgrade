/**
 * OrderSupportEvidenceSection — the one place this flow decides what a claim needs as evidence.
 *
 * It used to be decided in three places at once, and they disagreed. The screen held a map
 * keyed by support topic and it said `return: { needsPhotos: false }`, so the picker that
 * fills a case's evidence was never rendered for a return at all — while the same screen
 * showed a photograph picker, with a hint about photographing the damage, to a complaint about
 * an item that arrived damaged. The submit path sent `evidenceMediaUrls` for the return flow
 * anyway, so the capability existed and the control did not: every return this app opened
 * carried no evidence, and a seller was left deciding a condition claim on a sentence alone.
 * The number of attachments was written twice more besides — once in the upload hook's
 * `maxFiles` and once in the list's own count line.
 *
 * The requirement is the server's, and this component reads it. Backend
 * RETURN_REQUEST_MEDIA_REQUIREMENTS in src/routes/returns.ts states the minimum each kind of
 * claim turns on and `evidenceExpectationForReason` puts it on every case read;
 * RETURN_REQUEST_OPTIONS in services/returnsApi.ts mirrors it so the question can be asked
 * before a case is opened rather than after. That split — the server owns the number, this
 * client owns the wording — is the same one migration 379 states for claim reasons, and
 * __tests__/orderLifecycleContracts.test.ts fails if the two lists drift apart.
 *
 * The reference arrives at the same arrangement from the shipped artifact.
 * `com.ebay.mobile.aftersales.rtn.wiremodel.PhotoModule` exposes
 * `getMinimumPhotosRequired(): java.lang.Integer` — nullable, so a flow may require none —
 * beside `getMaximumPhotosAllowed(): int`, `getPhotoRequiredReturnReasons()` and
 * `getPhotoInstructionReturnReasons()`, which are the reasons a requirement applies to, and
 * `getPhotoRequiredMessage()` for the case that is short of it (evidence_id
 * ev_105b4798c0680bd2fe23bad782d6824b68cb560be405dfa607c80b5a11b1b379). eBay does not keep
 * this policy in a screen either, and it does not apply one requirement to every return:
 * a change-of-mind dispute is not settled by photographs of the item.
 *
 * What it renders: the question named once, the instruction for the specific claim, and — only
 * when the claim asks for more attachments than there are — how far short it is. Nothing here
 * blocks the buyer. A statutory claim is not void because a camera was not used, the reference's
 * own minimum is nullable, and refusing a case for it is a decision for a running system, not
 * one this screen makes on its own.
 */

import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Meta } from '../ui/Text';
import { SupportEvidenceFileList } from './SupportEvidenceFileList';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { RETURN_REQUEST_OPTIONS, type ReturnRequestReason } from '../../services/returnsApi';
import type { UseSupportEvidenceFilesResult } from '../../hooks/support/useSupportEvidenceFiles';

/**
 * How many attachments this surface accepts. Stated once so the hook that stops picking and
 * the list that shows how many are in cannot disagree: the ticket contract accepts five, and
 * this form deliberately asks for fewer than the contract allows.
 */
export const ORDER_SUPPORT_EVIDENCE_SLOTS = 3;

/**
 * Evidence for the topics that file a ticket. A return is not in this map on purpose: its
 * evidence belongs to the reason the case is opened under, which is answered above this
 * section. The two vocabularies naming the same claim is a separate defect and is left named
 * as one rather than quietly merged here.
 */
const TOPIC_EVIDENCE: Record<string, { required: boolean; hintKey: string | null }> = {
  not_received: { required: false, hintKey: null },
  not_as_described: { required: true, hintKey: 'orderSupport.evidenceHintDiscrepancy' },
  damaged: { required: true, hintKey: 'orderSupport.evidenceHintDamage' },
  wrong_item: { required: true, hintKey: 'orderSupport.evidenceHintWrongItem' },
  payment_issue: { required: false, hintKey: null },
  other: { required: false, hintKey: 'orderSupport.evidenceHintOptional' },
};

/** What this claim is being asked to provide, and whether it is a condition of the claim. */
export interface OrderSupportEvidenceAsk {
  /** Whether the section names its attachments as part of the claim or as optional. */
  readonly required: boolean;
  /** This client's copy for what to put in a photograph. Null means nothing to instruct. */
  readonly hintKey: string | null;
  /** The server's minimum for this kind of claim, mirrored. Null when the claim does not
   *  turn on a photograph, which is what the server's absence of an entry means. */
  readonly minimumCount: number | null;
}

/**
 * The ask for the claim being made. For a return that is the reason chosen for the case;
 * for a ticket topic it is the topic's own guidance. Null for anything else, including a
 * return whose reason has not been answered yet — an unanswered question is not a claim
 * this section can describe (§11).
 */
export function resolveOrderSupportEvidenceAsk(
  topic: string | null,
  returnReason: ReturnRequestReason | null,
): OrderSupportEvidenceAsk | null {
  if (topic === 'return') {
    if (returnReason === null) return null;
    const option = RETURN_REQUEST_OPTIONS.find((entry) => entry.code === returnReason);
    if (!option) return null;
    return {
      required: option.evidence !== null,
      // A claim that turns on nothing the buyer can photograph is still worth attaching to,
      // and the form says which of the two it is.
      hintKey: option.evidence?.hintKey ?? 'orderSupport.evidenceOptional',
      minimumCount: option.evidence?.minimumCount ?? null,
    };
  }
  if (topic === null) return null;
  const topicAsk = TOPIC_EVIDENCE[topic];
  if (!topicAsk) return null;
  return { required: topicAsk.required, hintKey: topicAsk.hintKey, minimumCount: null };
}

export interface OrderSupportEvidenceSectionProps {
  /** The support topic being filed, or 'return' when a return case is being opened. */
  topic: string | null;
  /** The reason chosen for a return case. Ignored for every other topic. */
  returnReason: ReturnRequestReason | null;
  /** The attachment state this section is shown against, taken as the fields it reads. */
  evidence: Pick<
    UseSupportEvidenceFilesResult,
    'files' | 'canAdd' | 'uploadedUrls' | 'pickPhotos' | 'pickDocument' | 'retryFile' | 'removeFile'
  >;
}

export function OrderSupportEvidenceSection({
  topic,
  returnReason,
  evidence,
}: OrderSupportEvidenceSectionProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('support');
  const styles = useMemo(() => createStyles(colors), [colors]);

  const ask = resolveOrderSupportEvidenceAsk(topic, returnReason);
  const shortBy = ask?.minimumCount !== null && ask?.minimumCount !== undefined
    ? Math.max(ask.minimumCount - evidence.uploadedUrls.length, 0)
    : 0;

  // A claim with nothing to ask for shows nothing. A heading for an empty request is the
  // kind of control that leads nowhere.
  if (ask === null) return null;

  return (
    <View>
      <Meta color={colors.textMuted} style={styles.sectionLabel}>
        {ask.required ? t('orderSupport.evidence') : t('orderSupport.evidenceOptional')}
      </Meta>
      <View style={styles.container}>
        {ask.hintKey ? (
          <Text style={styles.hint}>{t(ask.hintKey)}</Text>
        ) : null}
        {shortBy > 0 ? (
          // The requirement was stated above, so the count is stated with it. Not a warning
          // and not a block: the case can still be opened, and what it is short of is now
          // visible here — and once it is opened, in the case's own account of itself.
          <Text style={styles.hint}>
            {evidence.uploadedUrls.length} of {ask.minimumCount} photographs attached
          </Text>
        ) : null}
        <SupportEvidenceFileList
          files={evidence.files}
          maxFiles={ORDER_SUPPORT_EVIDENCE_SLOTS}
          canAdd={evidence.canAdd}
          onAddPhotos={evidence.pickPhotos}
          onAddDocument={evidence.pickDocument}
          onRetry={evidence.retryFile}
          onRemove={evidence.removeFile}
        />
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // The same treatment the rest of this form gives a labelled group: a quiet meta
    // heading, then the control on the canvas, with no second container around it.
    sectionLabel: {
      marginLeft: Space.sm,
      marginBottom: Space.sm,
    },
    container: {
      padding: Space.md,
    },
    hint: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      lineHeight: TypographyV2.meta.lineHeight,
      marginBottom: Space.sm,
    },
  });
}
