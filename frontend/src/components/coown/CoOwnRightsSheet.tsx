/**
 * CoOwnRightsSheet — modal with the 13-row rights table (§01 §4).
 *
 * Each row must have an answer or "To be confirmed" — never blank.
 * "To be confirmed" is acceptable only in prelaunch preview; a live
 * market instrument must never show "Rights TBC" (audit blocker 5).
 * Each row expands to a plain-language answer + "View document" link.
 *
 * See docs/coown/flagship-exchange-upgrade/04 §A8 + 01 §4.
 */
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
} from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { BottomSheet } from '../BottomSheet';
import { Control, Space, Radius, Stroke} from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useSafeOpenURL } from '../../hooks/useSafeOpenURL';
import { readerLocale } from '../../utils/readerLocale';
import { IconSize } from '../../theme/iconTokens';

export interface CoOwnRightsRow {
  /** Stable identity of the rights question this row answers. */
  id?: CoOwnRightsRowId;
  label: string;
  answer: string;
  documentUri?: string;
  /** True if this row is "To be confirmed" — only acceptable for prelaunch. */
  isTbc?: boolean;
  /** ISO date when the TBC right is expected to be confirmed. */
  tbcEtaDate?: string | null;
  /** Plain-language reason a right is TBC (e.g. "Pending regulatory approval"). */
  tbcReason?: string | null;
}

/**
 * Format a TBC ETA date as either a quarter ("Expected: Q1 2026") when the
 * date is the first day of a quarter, or a precise date ("Expected: 15 Mar 2026").
 * Returns null for invalid input.
 */
function formatTbcEta(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  const month = d.getMonth(); // 0-indexed
  const day = d.getDate();
  // Quarter boundary: 1 Jan / 1 Apr / 1 Jul / 1 Oct
  const isQuarterStart = day === 1 && (month === 0 || month === 3 || month === 6 || month === 9);
  if (isQuarterStart) {
    const quarter = Math.floor(month / 3) + 1;
    return `Expected: Q${quarter} ${d.getFullYear()}`;
  }
  const formatted = d.toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
  return `Expected: ${formatted}`;
}

export interface CoOwnRightsSheetProps {
  visible: boolean;
  onClose: () => void;
  rights: CoOwnRightsRow[];
  disclosureVersion: string;
}

/**
 * The 13 canonical rights questions (§01 §4).
 *
 * A question is identified by a stable id, never by its English label. The
 * label is read from the `diligence.rightsLabels.<id>` catalogue — the same 13
 * strings in every reader language — and the structured answer is reached
 * through the id too. Previously both were keyed on the English prose, so a
 * reworded label detached a row from the data that answers it, and any surface
 * that skipped the lookup table rendered English rows to every reader.
 */
export type CoOwnRightsRowId =
  | 'titleHolder'
  | 'yourInterest'
  | 'votingRights'
  | 'distributions'
  | 'operatingCosts'
  | 'reserve'
  | 'borrowing'
  | 'dilution'
  | 'transferEligibility'
  | 'useAccess'
  | 'exitProceeds'
  | 'costsExceedReserves'
  | 'insolvencyPriority';

export const COOWN_RIGHTS_ROW_IDS: readonly CoOwnRightsRowId[] = [
  'titleHolder',
  'yourInterest',
  'votingRights',
  'distributions',
  'operatingCosts',
  'reserve',
  'borrowing',
  'dilution',
  'transferEligibility',
  'useAccess',
  'exitProceeds',
  'costsExceedReserves',
  'insolvencyPriority',
];

export const coOwnRightsLabelKey = (id: CoOwnRightsRowId) => `diligence.rightsLabels.${id}`;

/** Which question an asset's rights record answers. A question not listed here
 *  has no structured source yet and reads as unconfirmed until one exists. */
const RIGHTS_ANSWER_FIELDS: Partial<Record<CoOwnRightsRowId, keyof CoOwnRightsAnswers>> = {
  distributions: 'economicRights',
  votingRights: 'votingRights',
  operatingCosts: 'feeRights',
  exitProceeds: 'exitRights',
};

export interface CoOwnRightsAnswers {
  economicRights?: string | null;
  votingRights?: string | null;
  exitRights?: string | null;
  feeRights?: string | null;
}

/**
 * Builds the 13-row table in one place, for every surface that shows it.
 * The asset detail Overview and the due-diligence surface previously built it
 * twice, each with its own English-keyed lookup, and they had already diverged:
 * one translated the labels and one did not.
 */
export function buildCoOwnRightsRows(input: {
  answers: CoOwnRightsAnswers | null | undefined;
  tbcReason?: string | null;
  tbcEtaDate?: string | null;
  documentUri?: string;
  translate: (key: string, options?: Record<string, unknown>) => string;
}): CoOwnRightsRow[] {
  return COOWN_RIGHTS_ROW_IDS.map((id) => {
    const field = RIGHTS_ANSWER_FIELDS[id];
    const answer = field ? input.answers?.[field] ?? null : null;
    const label = input.translate(coOwnRightsLabelKey(id));
    const document = input.documentUri ? { documentUri: input.documentUri } : {};
    if (answer) return { id, label, answer, isTbc: false, ...document };
    return {
      id,
      label,
      answer: input.tbcReason ?? input.translate('diligence.rights.tbc'),
      isTbc: true,
      tbcReason: input.tbcReason ?? null,
      tbcEtaDate: input.tbcEtaDate ?? null,
      ...document,
    };
  });
}

function RightsRowItem({
  row,
  colors,
}: {
  row: CoOwnRightsRow;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  const [expanded, setExpanded] = useState(false);
  const safeOpenURL = useSafeOpenURL();

  return (
    <View style={[styles.rowItem, { borderColor: colors.border }]}>
      <Pressable
        onPress={() => setExpanded(!expanded)}
        style={styles.rowHeader}
        accessibilityRole="button"
        accessibilityLabel={`${row.label}: ${row.answer}`}
        accessibilityHint="Tap to expand"
      >
        <Text
          style={[
            styles.rowLabel,
            { color: colors.textPrimary },
            row.isTbc && { color: colors.warningText },
          ]}
          numberOfLines={expanded ? undefined : 1}
        >
          {row.label}
        </Text>
        <View style={styles.rowRight}>
          {row.isTbc && (
            <View style={[styles.tbcBadge, { backgroundColor: colors.warningSubtle }]}>
              <Text style={[styles.tbcBadgeText, { color: colors.warningText }]}>TBC</Text>
            </View>
          )}
          <AppIcon
            concept={expanded ? 'chevron-up' : 'chevron-down'}
            size="xs"
            color="textMuted"
            decorative
          />
        </View>
      </Pressable>

      {expanded && (
        <View style={styles.rowExpanded}>
          <Text style={[styles.rowAnswer, { color: colors.textSecondary }]}>
            {row.answer}
          </Text>
          {row.isTbc && (row.tbcReason || formatTbcEta(row.tbcEtaDate)) && (
            <View style={[styles.tbcDetail, { borderColor: colors.warningSubtle, backgroundColor: colors.warningSubtle }]}>
              {row.tbcReason && (
                <Text style={[styles.tbcReasonText, { color: colors.warningText }]}>
                  {row.tbcReason}
                </Text>
              )}
              {formatTbcEta(row.tbcEtaDate) && (
                <Text style={[styles.tbcEtaText, { color: colors.warningText }]}>
                  {formatTbcEta(row.tbcEtaDate)}
                </Text>
              )}
            </View>
          )}
          {row.documentUri && (
            <Pressable
              onPress={() => safeOpenURL(row.documentUri!, row.label)}
              style={[styles.docLink, { borderColor: colors.border }]}
              accessibilityRole="link"
              accessibilityLabel="View document"
            >
              <AppIcon name="document" size={IconSize.xs} color="textSecondary" decorative />
              <Text style={[styles.docLinkText, { color: colors.textSecondary }]}>
                View document
              </Text>
              <AppIcon name="open-outline" size="micro" color="textMuted" decorative />
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

export function CoOwnRightsSheet({
  visible,
  onClose,
  rights,
  disclosureVersion,
}: CoOwnRightsSheetProps) {
  const { colors } = useAppTheme();
  const tbcCount = rights.filter((r) => r.isTbc).length;
  const hasTbc = tbcCount > 0;

  return (
    // The shared sheet host owns the scrim, grabber, safe-area padding, the
    // back press and dismissal. This component describes the rights table.
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.85} scrollable={false}>
      <View style={styles.content}>
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <View style={styles.headerLeft}>
            <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
              Rights & risks
            </Text>
            <View style={[styles.versionBadge, { backgroundColor: colors.surfaceAlt }]}>
              <Text style={[styles.versionBadgeText, { color: colors.textMuted }]}>
                {disclosureVersion}
              </Text>
            </View>
          </View>
          <Pressable
            onPress={onClose}
            style={[styles.closeBtn, { borderColor: colors.border }]}
            accessibilityRole="button"
            accessibilityLabel="Close"
          
            hitSlop={Control.glyphHitSlop}>
            <AppIcon concept="close" size="compact" color="textPrimary" decorative />
          </Pressable>
        </View>

        {/* TBC warning banner */}
        {hasTbc && (
          <View style={[styles.tbcBanner, { backgroundColor: colors.warningSubtle }]}>
            <AppIcon concept="error" size="sm" color="warningText" decorative />
            <Text style={[styles.tbcBannerText, { color: colors.warningText }]}>
              {tbcCount} {tbcCount === 1 ? 'row' : 'rows'} to be confirmed — not yet tradable
            </Text>
          </View>
        )}

        {/* Rights list */}
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={{ paddingBottom: Space.lg }}
        >
          {rights.map((row, i) => (
            <RightsRowItem key={row.id ?? i} row={row} colors={colors} />
          ))}
        </ScrollView>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  // Claims the sheet body's remaining height so the table scrolls inside the
  // sheet rather than pushing past it. The host paints the surface and draws the
  // grab handle, so neither is repeated here.
  content: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  headerTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
  },
  versionBadge: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
  },
  versionBadgeText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tbcBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    marginHorizontal: Space.md,
    marginTop: Space.sm,
    borderRadius: Radius.md,
  },
  tbcBannerText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    flex: 1,
  },
  scroll: {
    flex: 1,
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
  },
  rowItem: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: Space.sm,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    minHeight: Control.row,
  },
  rowLabel: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  tbcBadge: {
    paddingHorizontal: Space.xsSm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.sm,
  },
  tbcBadgeText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  rowExpanded: {
    marginTop: Space.sm,
    gap: Space.sm,
  },
  tbcDetail: {
    gap: Space.xxs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xsSm,
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tbcReasonText: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing,
  },
  tbcEtaText: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  rowAnswer: {
    fontSize: TypographyV2.bodyCopy.size,
    lineHeight: TypographyV2.bodyCopy.lineHeight,
    fontFamily: TypographyV2.bodyCopy.fontFamily,
    letterSpacing: TypographyV2.bodyCopy.letterSpacing,
  },
  docLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xsSm,
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    alignSelf: 'flex-start',
  },
  docLinkText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
});

export default CoOwnRightsSheet;
