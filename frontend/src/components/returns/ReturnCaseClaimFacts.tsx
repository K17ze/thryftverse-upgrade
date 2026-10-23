/**
 * ReturnCaseClaimFacts — what a return case is about, stated on the surface that
 * is being asked to decide it.
 *
 * A return case carries three facts about its own substance, and every read of a
 * case serves all three: `basis`, the entitlement the case was opened under,
 * decided by the server when the case was created (backend src/routes/returns.ts
 * decides 'protection' only when the order carried a buyer protection fee);
 * `description`, the buyer's own account of the item, written once and never
 * rewritten; and `evidence_media_urls`, media only the buyer may attach
 * (returns.ts answers 403 "Only the buyer can upload evidence"). The seller reading
 * the queue and the buyer re-reading their own returns have both been acting on
 * that case without any of it. A seller could decline a return without knowing the
 * buyer had paid for protection on the order, or without the sentence the buyer
 * wrote, or the photographs they sent. The buyer could not see what they had
 * submitted.
 *
 * eBay's returns surface treats exactly these facts as part of the case read:
 * `aftersales.rtn.wiremodel.PhotoModule` carries `imageFileIds`,
 * `maximumPhotosAllowed`, `minimumPhotosRequired`, `photoInstruction` and
 * `photoRequiredMessage` (evidence_id ev_105b4798…), and
 * `ReturnPhotoModuleTransformer` (ev_c11073c6…) turns it into UI state with an
 * `imageLoaderFactory`, a `nonFatalReporter` and a `returnMediaGalleryComposeEvent`
 * — an attachment that fails to load is a failed attachment, not a broken page. The
 * per-cell shape is `PhotoCellUxState` (ev_33746e00…): a loading state, an
 * authenticated URL, an index and a total for the accessibility label. ThryftVerse
 * already has that machinery in CachedImage — a pending tile, and a failed load that
 * says it failed instead of leaving a blank square — so this component uses it and
 * owns only the attribution and the count, which utils/returnCase.ts words.
 *
 * Nothing here is inferred. The entitlement is a copy of the basis row and only
 * appears while a decision on the merits is open; the statement appears only when a
 * buyer actually wrote one, and it is quoted as theirs; attachments are named by
 * whose they are and where they sit in the list, so a tile that could not be loaded
 * is still a known part of the record. No fact here is shown as a badge, a chip or a
 * colour: these are sentences about a case, and the sheet they sit in is the
 * containment.
 */

import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { CachedImage } from '../CachedImage';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { FontFamily, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import {
  describeReturnCaseEntitlement,
  describeReturnCaseStatement,
  returnCaseEvidenceLabel,
} from '../../utils/returnCase';
import type { ReturnCase } from '../../services/returnsApi';

/** The width at which a photograph of an item is worth looking at, and the width
 *  CachedImage resolves the rendition for. A thumbnail smaller than this is a
 *  square you can tell the shape of but not the condition. */
const EVIDENCE_TILE = 132;

/** A statement is shown in full or not at all, and a case description may run to
 *  the 2,000 characters the server accepts. This is the point where the reader is
 *  told, in the open, that what they are reading is shorter than what was written. */
const STATEMENT_LINES = 6;

export interface ReturnCaseClaimFactsProps {
  /** The case's own substance, exactly as its read carries it. */
  caseFacts: Pick<
    ReturnCase,
    'basis' | 'status' | 'description' | 'evidenceMediaUrls'
  >;
  /** Which side of the case is reading, because attribution is part of the fact. */
  viewerRole: 'buyer' | 'seller';
}

export function ReturnCaseClaimFacts({
  caseFacts,
  viewerRole,
}: ReturnCaseClaimFactsProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const entitlement = describeReturnCaseEntitlement(caseFacts);
  const statement = describeReturnCaseStatement(caseFacts, viewerRole);
  const attachments = (caseFacts.evidenceMediaUrls ?? []).filter(
    (url) => typeof url === 'string' && url.trim().length > 0,
  );

  // A case with no basis wording, no written account and no attachments says
  // nothing here. An empty section is a claim about the case, and it would be a
  // false one.
  if (entitlement === null && statement === null && attachments.length === 0) {
    return null;
  }

  return (
    <View style={styles.section}>
      {entitlement !== null ? (
        <Text style={styles.entitlement}>{entitlement}</Text>
      ) : null}

      {statement !== null ? (
        <View
          style={styles.statement}
          accessible
          accessibilityLabel={statement.spoken}
        >
          <Text accessibilityElementsHidden style={styles.attribution}>
            {statement.attribution}
          </Text>
          <Text
            accessibilityElementsHidden
            numberOfLines={STATEMENT_LINES}
            style={styles.quote}
          >
            {statement.quote}
          </Text>
        </View>
      ) : null}

      {attachments.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.strip}
        >
          {attachments.map((url, index) => (
            <CachedImage
              // The evidence route appends to the recorded list, so the same
              // attachment can legitimately appear twice; the position in the
              // record is what makes each one addressable.
              key={`${index}-${url}`}
              uri={url}
              style={styles.tile}
              contentFit="cover"
              downscaleWidth={EVIDENCE_TILE}
              accessibilityRole="image"
              accessibilityLabel={returnCaseEvidenceLabel(
                index,
                attachments.length,
                viewerRole,
              )}
              // CachedImage's own failure treatment, used truthfully: the
              // attachment is still part of the record, only its preview is not
              // available. A blank square would read as an empty case.
              emptyIcon="image-outline"
              emptyLabel="No preview"
            />
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    section: {
      gap: Space.smPlus,
    },
    entitlement: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight + 3,
      fontFamily: FontFamily.regular,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary,
    },
    statement: {
      gap: Space.xxs,
    },
    attribution: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
    },
    // The buyer's own account is the content of the case, so it is set at body
    // weight and at full strength. Everything else in this section is there to say
    // whose words they are and when they were written.
    quote: {
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight + 3,
      fontFamily: FontFamily.regular,
      color: colors.textPrimary,
    },
    strip: {
      gap: Space.sm,
      paddingVertical: Space.xxs,
    },
    tile: {
      width: EVIDENCE_TILE,
      height: EVIDENCE_TILE,
      borderRadius: Radius.lg,
      backgroundColor: colors.surfaceAlt,
    },
  });
}
