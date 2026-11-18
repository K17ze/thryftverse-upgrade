/**
 * ReturnCaseClaimFacts — what a return case is about, stated on the surface that
 * is being asked to decide it.
 *
 * A return case carries three facts about its own substance, and every read of a
 * case serves all three: `basis`, the entitlement the case was opened under,
 * decided by the server when the case was created (backend src/routes/returns.ts
 * decides 'protection' only when the order carried a buyer protection fee);
 * `description`, the buyer's own account of the item, written once and never
 * rewritten; and `evidence`, media only the buyer may attach — one row per
 * attachment in `return_case_evidence`, each carrying the id the record issued for it
 * (381_return_case_evidence_identity.sql), which is why a surface can name one. Both
 * evidence routes answer 403 to anyone but the buyer: "Only the buyer can upload
 * evidence", "Only the buyer can change evidence on this case". The seller reading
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
 * `imageLoaderFactory`, a `nonFatalReporter` and a
 * `returnMediaGalleryComposeEvent`. The per-cell shape is `PhotoCellUxState`
 * (ev_33746e00…): a loading state, an authenticated URL, an index and a total for
 * the accessibility label. What a tap opens is the most instructive part: that
 * compose event is constructed from
 * `viewitem.mediagallery.MediaGalleryFragmentFactoryImpl` and its
 * `MediaGalleryFragmentTransitionHelperImpl` (ev_a8a8e0c5…) — eBay opens a
 * return's evidence in the same media gallery it uses to show a listing's photos,
 * with a transition from the cell that was tapped. It does not own a
 * returns-specific viewer. This section follows the same decision: attachments open
 * in components/product/FullscreenMediaViewer.tsx, the viewer the item detail page,
 * the auction page and the look page already use, and the host that can honour the
 * tap is the one that supplies it.
 *
 * Nothing here is inferred. The entitlement is a copy of the basis row and only
 * appears while a decision on the merits is open; the statement appears only when a
 * buyer actually wrote one, and it is quoted as theirs; attachments are named by
 * whose they are and where they sit in the list, so a tile that failed to load is
 * still a known part of the record. No fact here is shown as a badge, a chip or a
 * colour: these are sentences about a case, and the sheet they sit in is the
 * containment.
 *
 * What the record still accepts a change to, this shows a way to make it. Where a
 * case's evidence is still the buyer's to edit — the states the evidence routes accept,
 * and the reader those routes answer 403 to anyone else about — each attachment carries
 * a removal on itself, because a buyer who sent the wrong photograph had nowhere in this
 * application to put that right, and a control that takes one thing off belongs on the
 * thing it takes off rather than in a list of verbs. The record now says which thing:
 * the tile is handed the id `return_case_evidence` issued for that attachment, and the
 * removal is DELETE /return-cases/:id/evidence/:evidenceId addressed to it. Before that
 * there was no id to address, so the only removal this app had restated the case's whole
 * list minus the first entry that matched the address, which could not act on the
 * sentence "this one" when the same address was on the case twice — the reason eBay
 * models evidence as records with an id at all (`aftersales.paymentdispute.wiremodel.
 * EvidenceModel`, `evidenceId: java.lang.String`, ev_88bf313b857c501cb6b6a27c12e438deab0887e18a827fb5e3946c75f4eb9ad4).
 * The reference puts the control on the cell too: that cell has an
 * identity of its own (aftersales.rtn.wiremodel.ReturnPhotoCellComponent
 * getUniqueId(): java.lang.String, ev_3d3944807063a7e4e48c032715b82a062f840f83c56b11632f09564185fa6a76)
 * and the state behind that cell holds a removal in flight beside the action it offers
 * (aftersales.common.ui.compose.photo.PhotoCellUxState field _removeLoadingState, method
 * updateRemoveLoadingState(boolean), ev_33746e008c6dc907fc880fc59edc038eac5c7281013418bbaa8ddfb6417ac4e5).
 * Where the record does not accept the change, the control is not drawn (§11).
 * identity of its own (aftersales.rtn.wiremodel.ReturnPhotoCellComponent
 * getUniqueId(): java.lang.String, ev_3d3944807063a7e4e48c032715b82a062f840f83c56b11632f09564185fa6a76)
 * and the state behind that cell holds a removal in flight beside the action it offers
 * (aftersales.common.ui.compose.photo.PhotoCellUxState field _removeLoadingState, method
 * updateRemoveLoadingState(boolean), ev_33746e008c6dc907fc880fc59edc038eac5c7281013418bbaa8ddfb6417ac4e5).
 * Where the record does not accept the change, the control is not drawn (§11).
 *
 * The reason a case was opened is the fourth of these facts, and it is the one the
 * record has been holding all along without being able to say. `return_cases.reason`
 * is NOT NULL and was free text: the creation route accepted any string up to 200
 * characters, the merchant dashboard sent a category id from the picker its buyers
 * already use, and this app sent the literal string 'return' for every case it
 * opened. A surface could not name what a case was about because the field that
 * exists to say it said the same thing about a damaged item and a wrong size. The
 * categories now belong to the server - RETURN_REQUEST_REASONS in returns.ts,
 * validated by z.enum before an order row is locked, with
 * 380_return_request_reason_taxonomy.sql moving the values that column used to hold.
 * eBay keeps this as server-supplied selection data rather than a client's list:
 * `aftersales.rtn.wiremodel.ReturnReasonSelectionModule` carries one domain field,
 * `reasonsSelection: aftersales.common.wiremodel.SelectionComponent` (verified against
 * the shipped base.apk, ev_329a6fdfb40d355902374c3b5d28dc832c75dc0b3b7a8ec9d338ea74d56280f0),
 * composed by `ReturnReasonSelectionModuleTransformer`, and the evidence module beside
 * it keys its guidance off the chosen reason. A category is shown here as one line,
 * above the person's own words and never instead of them: a category says what a case
 * is about, a sentence says what happened, and the two are different facts. A value
 * this client's list does not name - a case opened before the taxonomy existed -
 * renders nothing, because claiming a category the record never stated is the kind of
 * lie §11 is about.
 */
import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, FontFamily, HitSlop, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import {
  describeReturnCaseEntitlement,
  describeReturnCaseEvidence,
  describeReturnCaseEvidenceAsk,
  describeReturnCaseEvidenceShortfall,
  describeReturnCaseReason,
  describeReturnCaseStatement,
  returnCaseEvidenceRemoveLabel,
} from '../../utils/returnCase';
import { haptics } from '../../utils/haptics';
import type { ProductMediaItem } from '../../platform/product/productDetailViewModel';
import type { ReturnCase, ReturnCaseEvent } from '../../services/returnsApi';
import { IconSize } from '../../theme/iconTokens';

/** The width at which a photograph of an item is worth looking at, and the width
 *  CachedImage resolves the rendition for. A thumbnail smaller than this is a
 *  square you can tell the shape of but not the condition. */
const EVIDENCE_TILE = 132;

/** A statement is shown in full or not at all, and a case description may run to
 *  the 2,000 characters the server accepts. This is the point where the reader is
 *  told, in the open, that what they are reading is shorter than what was written. */
const STATEMENT_LINES = 6;

/**
 * What a host is given to open one of these attachments full size.
 *
 * The tiles and the viewer are one list in one order with one set of names: a viewer
 * that opened a different attachment from the one that was tapped, or named it
 * differently, would be worse than no viewer at all — the reader would be looking at
 * something else and calling it the same thing. `contain`, because evidence is what a
 * decision is being made on and a flaw cropped out of the frame is no longer in the
 * record anybody is judging. The label the owner words for each attachment is handed
 * over as the viewer's alt text, so a screen reader is told what it is being shown
 * rather than which position in a strip is active.
 *
 * eBay reaches the same shape from the other side: a tap on a return photo opens
 * through `AfterSalesMediaGalleryComposeEvent`, which is constructed from the item
 * surface's own `viewitem.mediagallery.MediaGalleryFragmentFactoryImpl` and its
 * transition helper (ev_a8a8e0c5…). The reference does not keep a second media
 * contract for returns either.
 */
export function returnCaseEvidenceViewerMedia(
  caseFacts: Pick<ReturnCase, 'evidence'>,
  viewerRole: 'buyer' | 'seller',
): ProductMediaItem[] {
  return describeReturnCaseEvidence(caseFacts, viewerRole).map((attachment) => ({
    // The record's own identity for the attachment, which is also what the removal
    // control acts with: the page in the viewer, the tile in the strip and the row the
    // server takes off are the same thing, by identity rather than by position.
    id: attachment.id,
    uri: attachment.uri,
    kind: attachment.isVideo ? 'video' : 'image',
    fit: 'contain',
    altText: attachment.label,
  }));
}

export interface ReturnCaseClaimFactsProps {
  /** The case's own substance, exactly as its read carries it. */
  caseFacts: Pick<
    ReturnCase,
    'basis' | 'status' | 'reason' | 'description' | 'evidence' | 'evidenceExpectation'
  >;
  /** Which side of the case is reading, because attribution is part of the fact. */
  viewerRole: 'buyer' | 'seller';
  /**
   * Supplied only by a host that can open the attachment. An attachment that looks
   * tappable and is not is the same defect as a chevron that leads nowhere (§11), so
   * the affordance appears exactly where it can be honoured, and nowhere else.
   */
  onOpenAttachment?: (index: number) => void;
  /**
   * Supplied only by a host that can change what this case holds — which means a host whose
   * reader is the buyer and whose case is in a state the evidence route accepts (the same
   * window describeReturnCaseEvidenceRoom answers). An attachment that looks removable and is
   * not is the defect §11 names, so the control appears exactly where the record will accept
   * the act and nowhere else.
   *
   * It is given the record's own identity for the attachment — the `id` every case read carries
   * with it — because the tile a reader pointed at has to be the row the record takes off.
   * Neither position nor address could promise that: describeReturnCaseEvidence drops entries
   * that are not attachments, so a tile's index is not reliably a stored position, and the
   * same address on a case twice is two attachments a match-by-value cannot tell apart. Both
   * of those were the shape this application had before, and the second is precisely the case
   * where it removed something the reader did not point at.
   */
  onRemoveAttachment?: (evidenceId: string) => void;
  /**
   * The record of what has been done to this case, which is part of reading a case and not
   * something a surface asks for afterwards (both case reads answer with it). It is taken here
   * because the one thing a surface cannot tell from the case's current row is whether a request
   * the seller made is still open or has already been answered — that is a fact about the order
   * things happened in, and it belongs to the record, not to an opinion about what a seller is
   * likely to want. A host that has them passes them; a host that does not renders no line about
   * a request it cannot verify (§11).
   */
  events?: readonly ReturnCaseEvent[];
}

export function ReturnCaseClaimFacts({
  caseFacts,
  viewerRole,
  onOpenAttachment,
  onRemoveAttachment,
  events,
}: ReturnCaseClaimFactsProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // The category first, then the person's own account of it: one says what the case is
  // about, the other says what happened, and a reader is entitled to both in that order.
  const reason = describeReturnCaseReason(caseFacts);
  const entitlement = describeReturnCaseEntitlement(caseFacts);
  const statement = describeReturnCaseStatement(caseFacts, viewerRole);
  // Resolved once, here: the tiles, the labels and the viewer the host opens all
  // read the same list, in the same order, with the same count.
  const attachments = describeReturnCaseEvidence(caseFacts, viewerRole);
  // What the reason asked for, against what the record holds. The requirement is the
  // server's, so this is arithmetic on two facts the case already carries and not an
  // opinion about what a return should have included.
  const evidenceShortfall = describeReturnCaseEvidenceShortfall(caseFacts);
  // A request the seller has actually made outranks the general requirement a reason carries:
  // one is the specific thing this case is waiting on, the other is only what this kind of claim
  // usually needs. Exactly one line renders, never two - a surface stating the same shortfall
  // twice is the duplicate-heading defect §4 names - and the general line is back in place the
  // moment the specific request is answered, which the record decides.
  const evidenceAsk = describeReturnCaseEvidenceAsk(caseFacts, events, viewerRole);
  const askLine = evidenceAsk?.line ?? evidenceShortfall?.line ?? null;

  // A case with no category it can name, no basis wording, no written account and no
  // attachments says nothing here. An empty section is a claim about the case, and it
  // would be a false one.
  if (
    reason === null
    && entitlement === null
    && statement === null
    && askLine === null
    && attachments.length === 0
  ) {
    return null;
  }

  return (
    <View style={styles.section}>
      {reason !== null ? (
        // One line, and one weight: a category is named so the reader knows what they
        // are deciding, not advertised. Its meaning travels with it because a name
        // without a meaning is a label, and §4 is unambiguous about those.
        <View
          style={styles.reason}
          accessible
          accessibilityLabel={`${reason.label}. ${reason.guidance}.`}
        >
          <Text accessibilityElementsHidden style={styles.reasonLabel}>{reason.label}</Text>
          <Text accessibilityElementsHidden style={styles.reasonGuidance}>
            {reason.guidance}
          </Text>
        </View>
      ) : null}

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
          {attachments.map((attachment) => {
            // The record's id, not a position and not the address. Both evidence routes
            // append, so the same address can legitimately sit on a case twice — two
            // attachments the buyer attached twice — and only an identity the record
            // issued keeps a tile, a viewer page and a removal the same thing.
            const key = attachment.id;
            const openable = onOpenAttachment !== undefined;
            const removable = onRemoveAttachment !== undefined;
            const image = (
              <CachedImage
                uri={attachment.uri}
                style={styles.tile}
                contentFit="cover"
                downscaleWidth={EVIDENCE_TILE}
                // The tile is never announced on its own. The element that carries
                // the label — the control when there is one, the tile's own box
                // when there is not — says what this attachment is and whose it is.
                accessible={false}
                // CachedImage's own failure treatment, used truthfully: the
                // attachment is still part of the record, only its preview is not
                // available. A blank square would read as an empty case.
                emptyIcon="image-outline"
                emptyLabel="No preview"
              />
            );

            if (!openable && !removable) {
              return (
                <View key={key} accessible accessibilityLabel={attachment.label}>
                  {image}
                </View>
              );
            }

            const removeControl = removable ? (
              // The same control this application already uses to take a file out of an
              // evidence list (components/support/SupportEvidenceFileList.tsx): same glyph,
              // same corner, same 44pt target reached by hitSlop rather than by a grey circle
              // drawn around a 22pt glyph (§4). A buyer who attached the wrong photograph has
              // had nowhere to put that right until this control existed, and it is the
              // record's id for the attachment that makes "this one" something the record can
              // act on instead of a guess about which copy of an address was meant.
              <Pressable
                onPress={() => {
                  haptics.tap();
                  onRemoveAttachment(attachment.id);
                }}
                accessibilityRole="button"
                accessibilityLabel={returnCaseEvidenceRemoveLabel(attachment.index, attachment.total)}
                accessibilityHint="Removes this attachment from this return."
                hitSlop={HitSlop.around(IconSize.lg)}
                style={({ pressed }) => [styles.tileRemove, pressed && styles.tilePressed]}
              >
                <AppIcon name="close-circle" size="lg" color="dangerText" decorative />
              </Pressable>
            ) : null;

            // The attachment and the control that can take it off are two things a reader may
            // do to one object, so they are two controls beside each other rather than one
            // inside the other: React Native folds an accessible child into an accessible
            // parent, and a control a screen reader cannot reach on its own might as well have
            // no label at all (§18).
            return (
              <View key={key} style={styles.tileFrame}>
                {openable ? (
                  <Pressable
                    onPress={() => {
                      // The press language every return control in this app uses: the
                      // haptic belongs with the control that was pressed.
                      haptics.tap();
                      onOpenAttachment(attachment.index);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={attachment.label}
                    accessibilityHint={
                      attachment.isVideo
                        ? 'Opens the video attachment full size'
                        : 'Opens the attachment full size, with pinch and double-tap to zoom'
                    }
                    hitSlop={HitSlop.around(4)}
                    style={({ pressed }) => [styles.tileTarget, pressed && styles.tilePressed]}
                  >
                    {image}
                  </Pressable>
                ) : (
                  <View accessible accessibilityLabel={attachment.label}>
                    {image}
                  </View>
                )}
                {removeControl}
              </View>
            );
          })}
        </ScrollView>
      ) : null}

      {askLine !== null ? (
        // The one line about what this case is short of or waiting on. Either it is the
        // requirement the case's own reason carries, stated against what the record actually
        // holds, or it is a request the seller has made that nothing on the record has answered
        // yet - and in that second case it quotes the seller's own words as theirs, the way this
        // component quotes the buyer's. Both are arithmetic on facts the server states, and
        // neither says anything about how the case ends: a seller deciding, and the buyer
        // following along, are both entitled to know what is outstanding before anyone rules on
        // it. Set in the same register as the category's own meaning: a fact about the record,
        // not a warning.
        <Text style={styles.reasonGuidance}>{askLine}</Text>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    section: {
      gap: Space.smPlus,
    },
    // The category is a name and one line of meaning, set deliberately below the
    // strength of the buyer's own words: what happened outranks how it was filed.
    reason: {
      gap: Space.xxs,
    },
    reasonLabel: {
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight + 2,
      fontFamily: FontFamily.medium,
      color: colors.textPrimary,
    },
    reasonGuidance: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight + 2,
      fontFamily: FontFamily.regular,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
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
    // A press says "this opens", it does not resize, re-round or re-space the
    // attachment. The whole tile reacts, and only its brightness changes.
    tileTarget: {
      borderRadius: Radius.lg,
    },
    tilePressed: {
      opacity: 0.86,
    },
    // The box the attachment and its removal control share. The frame is the tile's own
    // size and nothing more — it exists so the control can sit at the corner the removal
    // control sits at everywhere else in this app, and so the two controls stay two
    // controls. It draws nothing.
    tileFrame: {
      width: EVIDENCE_TILE,
      height: EVIDENCE_TILE,
    },
    tileRemove: {
      position: 'absolute',
      top: -Space.xs,
      right: -Space.xs,
      minWidth: Control.hit / 2,
      minHeight: Control.hit / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderRadius: Radius.full,
    },
  });
}
