/**
 * ReturnCaseHistory — the account a return case keeps of itself, on the surface
 * where that case is being acted on.
 *
 * A return is decided by people acting on it, and this application already keeps a
 * complete account of those acts. Every transition is recorded with who made it,
 * from which state to which, what they said about it, and what the record carried
 * with it: a figure, a remedy, the tracking reference a correction replaced, the
 * condition an inspection found. Both case reads serve it with the case
 * (`GET /return-cases/:id` and `GET /orders/:orderId/return-case` both return
 * `events`), and both surfaces that open a case threw it away.
 *
 * What that cost both parties is concrete. A buyer who was refused could not see
 * the reason the seller gave for refusing, although the seller was asked for one.
 * A seller who declined a return could not see what the buyer had said when they
 * asked. A buyer who corrected a tracking number — an act that exists precisely so
 * the other side is not left watching for a parcel under the wrong reference — left
 * no trace either party could read. And a settled case, which the sheet already
 * says needs nothing further from the reader, said nothing about how it got there.
 *
 * The wording belongs to describeReturnCaseAccount (frontend/src/utils/returnCase.ts),
 * next to the grammar that prices a case, names a case and states its parcel: this
 * component renders what that function returns and decides nothing about the case.
 * An empty account renders nothing, because a record this client cannot read is not
 * a record to describe.
 *
 * Newest first, like every other ledger in this app: a reader who opens a case in
 * the middle of a dispute is asking what has just happened to it. The most recent
 * act carries the weight and the rest recede from it — hierarchy from type and
 * position, not from boxes: the sheet is already the containment, so the record is
 * separated from the controls by a hairline and spacing, and rows are separated
 * from each other by hairlines, the same grammar the returns ledger and the Seller
 * Hub queue use for the same object.
 */

import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { FontFamily, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { describeReturnCaseAccount } from '../../utils/returnCase';
import type { ReturnCaseEvent } from '../../services/returnsApi';

export interface ReturnCaseHistoryProps {
  /** The case's own record, exactly as its read carried it. */
  events: readonly ReturnCaseEvent[];
  /** Which side of the case the reader is on. It decides only whether a line says
   *  "You", and that decision belongs to the record's wording, not to this file. */
  viewerRole: 'buyer' | 'seller';
  /** The surface's own currency formatter. */
  formatPrice: (amountGbp: number) => string;
}

export function ReturnCaseHistory({
  events,
  viewerRole,
  formatPrice,
}: ReturnCaseHistoryProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const lines = useMemo(
    () => describeReturnCaseAccount(events, { viewerRole, formatAmount: formatPrice }),
    [events, viewerRole, formatPrice],
  );

  // Nothing readable came back, so nothing is rendered. A section that announces a
  // record it cannot show is a claim about a record.
  if (lines.length === 0) return null;

  const last = lines.length - 1;

  return (
    <View style={styles.section}>
      <View
        style={styles.rule}
        importantForAccessibility="no"
        accessibilityElementsHidden={true}
      />
      <Text style={styles.heading}>What has happened</Text>
      {lines.map((line, index) => (
        <View
          key={line.id}
          accessible={true}
          accessibilityLabel={line.spoken}
          style={[styles.row, index === last && styles.rowLast]}
        >
          <View style={styles.lineRow}>
            <Text
              style={index === 0 ? styles.actedNow : styles.actedBefore}
              numberOfLines={3}
            >
              {line.text}
            </Text>
            {line.at !== null ? (
              <Text style={styles.time} numberOfLines={1}>
                {line.at}
              </Text>
            ) : null}
          </View>
          {line.detail !== null ? (
            // What the record holds beside the act: the words someone gave for
            // their decision, the condition an inspection found, the reference a
            // correction replaced. Quoted, and truncated with an ellipsis when it
            // runs past this surface — the sentence is not the reader's only way
            // into the case, and the controls stay above it.
            <Text style={styles.detail} numberOfLines={4}>
              {line.detail}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    section: {
      gap: Space.xs,
    },
    // A hairline, not a container: the sheet is already the containment, and a
    // second surface around the record would be a card inside a card.
    rule: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.borderSubtle,
      marginTop: Space.sm,
    },
    heading: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.semibold,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
    },
    row: {
      gap: Space.xxs,
      paddingVertical: Space.xs,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    rowLast: {
      borderBottomWidth: 0,
      paddingBottom: 0,
    },
    lineRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: Space.sm,
    },
    // The act the reader is standing in, stated at full weight; everything before
    // it recedes. Position and weight carry the order, so the rows do not need
    // numbering, dots or a timeline rail to be read as a sequence.
    actedNow: {
      flex: 1,
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.medium,
      color: colors.textPrimary,
    },
    actedBefore: {
      flex: 1,
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary,
    },
    time: {
      flexShrink: 0,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      letterSpacing: TypographyV2.meta.letterSpacing,
      fontVariant: ['tabular-nums'],
      color: colors.textMuted,
      textAlign: 'right',
    },
    detail: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight + 2,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary,
    },
  });
}
