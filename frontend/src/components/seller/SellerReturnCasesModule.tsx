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
 * the order page cannot disagree about a deadline.
 *
 * A row opens the order the case was raised against, and it also carries the one
 * move this case legally allows the seller, named by `sellerReturnAction` — the
 * client mirror of the server's role gates, the same gate the case's own action
 * surface renders its controls from. A queue that says "Answer by Thursday" and
 * then only navigates is a queue that makes the seller go and find the control;
 * answering the queue from the queue is what a seller triaging six claims needs.
 * The answer is given by the host, which mounts the order page's action surface,
 * so nothing here decides what a transition costs or how it is worded.
 *
 * A case whose next move belongs to the buyer (an offer waiting on them), to
 * Thryft (an appeal), or to the refund already on its way offers no control at
 * all, and the row says what the case is instead. Offering a control in those
 * states would tell a seller they are holding something up when they are not.
 *
 * `cases === null` renders nothing. Null means the hub could not read this
 * source, and the hub renders nothing for a thing it cannot evidence — the
 * matching task row is absent for the same reason, so the surface stays
 * coherent instead of inventing an error box.
 */

import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily, Control, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { haptics } from '../../utils/haptics';
import { AppIcon } from '../common/AppIcon';
import { CachedImage } from '../CachedImage';
import { IconSize } from '../../theme/iconTokens';
import { formatDeadlineDateTime } from '../../utils/dateFormat';
import {
  getStepInState,
  RETURN_CASE_CLAIM_WORDS,
  RETURN_CASE_STATUS_LABELS,
  resolveReturnCaseClaim,
  sellerReturnAction,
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
  /**
   * Opens the actions this case legally allows the seller, on this case. Optional
   * by design: a host that cannot answer a return renders the row as navigation,
   * which is exactly what it was. The control is never offered when there is
   * nothing behind it.
   */
  onActOnCase?: (item: SellerHubOpenReturnCase) => void;
}

type WindowLine = { text: string; emphasis: 'waiting' | 'lapsed' } | null;

/**
 * The seller's remaining time, derived only from the server's window value.
 * No line is shown when the server gives no window: an absent deadline is not
 * a deadline of some default length.
 *
 * `canAnswer` says whether this case permits the seller a move at all. "Answer by
 * Thursday" is a sentence about something the reader can do, so it is only said
 * when there is something to do; a case whose next step is the platform executing
 * a refund it has already agreed has a window and no obligation on the seller, and
 * the row states the case instead. The lapsed line stays in both cases: "Buyer can
 * escalate" is a fact about the other party's right, not a task this reader owes.
 */
function describeWindow(
  item: SellerHubOpenReturnCase,
  now: Date,
  canAnswer: boolean,
): WindowLine {
  const { state, eligibleAt } = getStepInState(
    { status: item.status, stepInEligibleAt: item.stepInEligibleAt },
    now,
  );
  if (state === 'pending' && eligibleAt && canAnswer) {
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
  onActOnCase,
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
          // Whether this case permits the seller a move at all. Two things follow
          // from that one answer: whether the row states a deadline the seller owes,
          // and whether it offers a control. Asked of the same gate the case's own
          // action surface uses, so a row cannot promise a step the case refuses.
          const canAnswer = sellerReturnAction(item.status) !== null;
          const window = describeWindow(item, now, canAnswer);
          const lapsed = window?.emphasis === 'lapsed';
          // Priced by the same function the buyer's ledger prices this case with.
          // What the row states is the figure the case actually carries: what was
          // asked for while nothing has been offered; the figure the seller offered
          // and the buyer has not answered; the figure both sides agreed and the
          // platform is now executing. Quoting the original request at a claim the
          // seller has already answered is how two surfaces end up naming different
          // numbers for the same case. A replacement or a repair carries no figure,
          // and this row shows none rather than a number that means nothing.
          const claim = resolveReturnCaseClaim(item, item.orderTotalGbp);
          const claimText = claim === null ? null : formatMoney(claim.amountGbp);
          const claimWord = claim === null
            ? null
            : RETURN_CASE_CLAIM_WORDS[claim.basis];
          const status = statusLine(item);
          // The control only where the move exists and the host can take it. Without
          // a host that can act the row is navigation, as it has always been.
          const legalAction = canAnswer && onActOnCase ? sellerReturnAction(item.status) : null;

          return (
            <AnimatedPressable
              key={item.returnCaseId}
              style={styles.row}
              onPress={() => onOpenOrder(item.orderId)}
              activeOpacity={0.7}
              scaleValue={0.985}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={[
                item.title,
                status,
                // The word, not just the figure. £25 the buyer asked for, £25 the
                // seller offered, £25 both sides agreed, and £25 already paid are
                // four different facts about the same number, and a screen reader
                // is not shown the colour or the column that distinguishes them.
                claimText && claimWord ? `${claimText} ${claimWord}` : null,
                window?.text,
              ].filter(Boolean).join('. ')}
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
                {legalAction ? (
                  <Pressable
                    onPress={() => {
                      // The haptic belongs with the control that was pressed, not
                      // with the screen receiving the callback: the buyer's ledger
                      // mounts the same kind of control, and the two must answer a
                      // press the same way.
                      haptics.tap();
                      onActOnCase?.(item);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${legalAction.label} on this return`}
                    accessibilityHint="Opens the actions available on this return"
                    hitSlop={HitSlop.around(12)}
                    style={({ pressed }) => [
                      styles.actionControl,
                      pressed && styles.actionControlPressed,
                    ]}
                  >
                    <Text style={styles.actionText} numberOfLines={1}>
                      {legalAction.label}
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              <View style={styles.facts}>
                {claimText ? (
                  <Text style={styles.amount} numberOfLines={1}>
                    {claimText}
                  </Text>
                ) : null}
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
    // The row's own action. The emphasis is the weight and the accent colour, not
    // a box or a bigger type step: the row's rhythm is untouched, and the hit area
    // comes from hit slop rather than from visible padding (§4, §13).
    actionControl: {
      alignSelf: 'flex-start',
      paddingVertical: Space.xxs,
    },
    actionControlPressed: {
      opacity: 0.6,
    },
    actionText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.semibold,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.brand,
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
