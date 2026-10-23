/**
 * ReturnCaseShipmentFacts — what a return case records about its parcel, stated
 * the same way on every surface that acts on the return.
 *
 * A returned item is a parcel before it is a refund. `return_carrier` and
 * `return_tracking_number` are recorded by POST /return-cases/:id/reverse-shipment
 * — which a buyer, a seller or an operator may post — and every read of a case
 * carries them. Until now the only surface that said anything about them was the
 * order page's return card, which phrased them in its own words inside itself.
 * So the surfaces that act on a parcel could not name one: a seller whose queue
 * asks them to confirm an item arrived had no way to see the tracking the buyer
 * recorded without leaving the queue, and a buyer checking whether their return is
 * moving could not see what they sent.
 *
 * The wording belongs to describeReturnCaseShipment
 * (frontend/src/utils/returnCase.ts), beside the grammar that prices a case and
 * the grammar that names it; this component renders what that function returns and
 * decides nothing about the case itself. Nothing recorded returns null and nothing
 * is rendered — an empty line about a parcel is still a claim about a parcel — and
 * the reference is never cut short, because a tracking number that is truncated is
 * not usable for the only thing it is read out for.
 *
 * `tone` changes only the voice the line takes, so a dense ledger or queue row and
 * the order page's case card read the fact in their own type. No wording differs.
 * The label is the one part of a return's parcel that is an action rather than a
 * fact: it renders only when the host can open it, because naming a thing the
 * reader cannot reach is a tease, not information.
 */

import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, FontFamily, HitSlop, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { describeReturnCaseShipment } from '../../utils/returnCase';
import { haptics } from '../../utils/haptics';
import type { ReturnCase } from '../../services/returnsApi';

export interface ReturnCaseShipmentFactsProps {
  /** The case's own parcel facts, exactly as the server carries them. */
  caseFacts: Pick<
    ReturnCase,
    'status' | 'returnCarrier' | 'returnTrackingNumber' | 'returnLabelUrl'
  >;
  /** 'row' is the ledger and queue voice; 'case' is the order page's. */
  tone?: 'row' | 'case';
  /** Supplied only by a surface that can open the case's label. */
  onOpenLabel?: (url: string) => void;
}

export function ReturnCaseShipmentFacts({
  caseFacts,
  tone = 'row',
  onOpenLabel,
}: ReturnCaseShipmentFactsProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const line = describeReturnCaseShipment(caseFacts);
  const labelUrl = caseFacts.returnLabelUrl?.trim() ?? '';
  const openLabel = onOpenLabel;
  if (line === null && !(openLabel !== undefined && labelUrl !== '')) return null;

  return (
    <View style={styles.container}>
      {line !== null ? (
        <Text style={tone === 'case' ? styles.caseLine : styles.rowLine}>
          {line.text}
        </Text>
      ) : null}
      {openLabel !== undefined && labelUrl !== '' ? (
        <Pressable
          onPress={() => {
            // The press language every return control in this app uses: the
            // haptic belongs with the control that was pressed, not with the
            // screen that receives the callback.
            haptics.tap();
            openLabel(labelUrl);
          }}
          accessibilityRole="link"
          accessibilityLabel="Open the return shipping label"
          accessibilityHint="Opens the label the buyer was given for this return"
          hitSlop={HitSlop.around(10)}
          style={({ pressed }) => [styles.labelRow, pressed && styles.labelPressed]}
        >
          <Ionicons name="pricetag-outline" size={16} color={colors.brand} aria-hidden={true} />
          <Text style={styles.labelText}>Return shipping label</Text>
          <Ionicons name="open-outline" size={14} color={colors.textMuted} aria-hidden={true} />
        </Pressable>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      gap: Space.xxs,
    },
    rowLine: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary,
      // A tracking reference is a reference even where no carrier name is
      // recorded, so its digits keep the alignment a reader compares against.
      fontVariant: ['tabular-nums'],
    },
    caseLine: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight + 3,
      fontFamily: FontFamily.regular,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary,
      fontVariant: ['tabular-nums'],
    },
    labelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs + 2,
      paddingVertical: Space.xs,
      minHeight: Control.row,
    },
    labelPressed: {
      opacity: 0.6,
    },
    labelText: {
      flex: 1,
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.semibold,
      color: colors.brand,
    },
  });
}
