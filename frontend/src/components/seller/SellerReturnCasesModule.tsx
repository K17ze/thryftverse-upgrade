/**
 * SellerReturnCasesModule — the cases behind a seller's return obligation.
 *
 * The task row in SellerOrdersModule says how many return requests are waiting.
 * This names them: the piece the seller sold, the state the case is in, what it
 * is worth, and how much time is left to answer. Those four facts are what a
 * seller triages a claim by; nothing else in the row does work.
 *
 * Composition follows the hub canvas exactly as the task rows above it do —
 * flat surface, hairline separators, the item image is the only visual
 * containment, tabular figures on money and deadlines, one forward glyph as
 * the action affordance. No card chrome, no badges, no second heading: the
 * section title names the object, the rows carry the substance.
 *
 * The count a seller sees on the task row comes from SQL; this list is capped
 * at the ten deepest-stalled cases by the server, ordered by the order the
 * windows close in. So the top row is always the one to answer first. No
 * truncation line restates a number the task row already states.
 *
 * One line above the rows says how many of these windows closed during a
 * declared absence. Pausing new orders does not pause a claim a buyer has
 * already opened against something already sold, and the hub already says as
 * much for dispatch deadlines; a seller who published a return date would
 * otherwise come back to lapsed cases with no account of why. The figure is
 * counted by the server, which is the only place holding both the absence the
 * seller declared and the windows on these cases; this component renders what it
 * is handed. No absence, or a case source the hub could not read, renders
 * nothing. The line cannot appear on an empty queue: a closed window is itself
 * a waiting case.
 *
 * Nothing here computes a response window. `stepInEligibleAt` is the returns
 * module's own value (routes/returns.ts:191-199) carried through untouched,
 * read via getStepInState exactly as OrderDetailScreen reads it — the hub and
 * the order page cannot disagree about a deadline. A row opens the order the
 * case was raised against, because that is where the seller's answer is given:
 * respond, confirm receipt, record inspection, propose a remedy.
 *
 * `cases === null` renders nothing. Null means the hub could not read this
 * source, and the hub renders nothing for a thing it cannot evidence — the
 * matching task row is absent for the same reason, so the surface stays
 * coherent instead of inventing an error box.
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { CachedImage } from '../CachedImage';
import { IconSize } from '../../theme/iconTokens';
import { formatDeadlineDateTime } from '../../utils/dateFormat';
import {
  getStepInState,
  RETURN_CASE_STATUS_LABELS,
} from '../../utils/returnCase';
import type { SellerHubOpenReturnCase } from '../../services/sellerHubApi';

const THUMB_SIZE = 52;

export interface SellerReturnCasesModuleProps {
  /** Null when the hub could not read return_cases; [] when there are none. */
  cases: SellerHubOpenReturnCase[] | null;
  /**
   * How many of these cases' reply windows closed inside a declared absence.
   * Derived by the server from the absence interval and the case windows
   * (routes/sellerHub.ts). Null when there is no evidenced absence or the case
   * source could not be read - both render nothing, as does zero: a seller who
   * is away with nothing passed them has nothing to be told.
   */
  windowsClosedWhileAway: number | null;
  formatMoney: (amountGbp: number) => string;
  onOpenOrder: (orderId: string) => void;
}

type WindowLine = { text: string; emphasis: 'waiting' | 'lapsed' } | null;

/**
 * The seller's remaining time, derived only from the server's window value.
 * No line is shown when the server gives no window: an absent deadline is not
 * a deadline of some default length.
 */
function describeWindow(
  item: SellerHubOpenReturnCase,
  now: Date,
): WindowLine {
  const { state, eligibleAt } = getStepInState(
    { status: item.status, stepInEligibleAt: item.stepInEligibleAt },
    now,
  );
  if (state === 'pending' && eligibleAt) {
    return { text: `Answer by ${formatDeadlineDateTime(eligibleAt)}`, emphasis: 'waiting' };
  }
  if (state === 'eligible') {
    // The window has closed: the buyer can ask the platform to decide the case
    // without the seller. That is the consequence of staying silent, and it is
    // stated instead of a deadline that has already passed.
    return { text: 'Buyer can escalate', emphasis: 'lapsed' };
  }
  return null;
}

/**
 * Status text for a case. An unknown status token is rendered verbatim rather
 * than dressed up as a known state — the same rule the order page and the
 * Resolution Centre follow, and the reason a seller can trust either surface.
 */
function statusLine(item: SellerHubOpenReturnCase): string {
  return RETURN_CASE_STATUS_LABELS[item.status] ?? item.status.replace(/_/g, ' ');
}

export const SellerReturnCasesModule: React.FC<SellerReturnCasesModuleProps> = ({
  cases,
  windowsClosedWhileAway,
  formatMoney,
  onOpenOrder,
}) => {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  if (!cases || cases.length === 0) return null;

  // One clock per render pass, not one per row: the rows are compared against
  // the same instant, so two rows cannot disagree about whether a window closed.
  const now = new Date();

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>Return cases</Text>
      </View>
      {windowsClosedWhileAway !== null && windowsClosedWhileAway > 0 ? (
        // Outside the header block on purpose: the shared header rhythm of every
        // hub section is untouched, and this line sits closer to the title it
        // qualifies than to the rows it explains.
        <Text style={styles.headerNote}>
          {`${windowsClosedWhileAway} reply window${windowsClosedWhileAway === 1 ? '' : 's'} closed during your absence`}
        </Text>
      ) : null}

      <View style={styles.list}>
        {cases.map((item) => {
          const window = describeWindow(item, now);
          const lapsed = window?.emphasis === 'lapsed';
          // A null requested amount means the buyer asked for the paid total —
          // which is what orderTotalGbp is. The figure shown is therefore the
          // amount actually claimable, the same basis the task row prices.
          const claimableGbp = item.requestedAmountGbp ?? item.orderTotalGbp;
          const claimText = formatMoney(claimableGbp);
          const status = statusLine(item);

          return (
            <AnimatedPressable
              key={item.returnCaseId}
              style={styles.row}
              onPress={() => onOpenOrder(item.orderId)}
              activeOpacity={0.7}
              scaleValue={0.985}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={
                `${item.title}. ${status}. ${claimText} claimable.` +
                (window ? ` ${window.text}.` : '')
              }
            >
              <View style={styles.thumbWrap}>
                {item.imageUrl ? (
                  <CachedImage
                    uri={item.imageUrl}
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
                  {item.title}
                </Text>
                <Text style={styles.status} numberOfLines={1}>
                  {status}
                </Text>
              </View>

              <View style={styles.facts}>
                <Text style={styles.amount}>{claimText}</Text>
                {window ? (
                  <Text
                    style={[
                      styles.window,
                      { color: lapsed ? colors.dangerText : colors.textMuted },
                    ]}
                    numberOfLines={1}
                  >
                    {window.text}
                  </Text>
                ) : null}
              </View>

              <AppIcon concept="forward" size={IconSize.xs} color="textMuted" accessible={false} />
            </AnimatedPressable>
          );
        })}
      </View>
    </View>
  );
};

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      marginTop: Space.lg,
    },

    // Same header grammar as every other hub section.
    headerRow: {
      paddingHorizontal: Space.md,
      marginBottom: Space.xxs,
    },
    sectionTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      fontFamily: FontFamily.bold,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary,
    },
    // The one line a section is allowed beneath its title: the same type step
    // the rows use for their deadlines, in muted colour, explaining why several
    // of the rows below already read "Buyer can escalate".
    headerNote: {
      marginTop: Space.xxs,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
    },

    // ── Flat rows, hairline separated ──
    list: {
      paddingHorizontal: Space.md,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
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
      fontFamily: FontFamily.regular,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
    },
    facts: {
      alignItems: 'flex-end',
      gap: Space.xxs,
    },
    amount: {
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.semibold,
      fontVariant: ['tabular-nums'],
      color: colors.textPrimary,
    },
    window: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.semibold,
      fontVariant: ['tabular-nums'],
    },
  });
}
