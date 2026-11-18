/**
 * ReturnReasonChoice — the one place this app asks a buyer why they are returning.
 *
 * A return request used to have no such question. The screen that opens a return sent
 * the literal string 'return' as the case's reason for every case it opened
 * (src/screens/OrderSupportScreen.tsx), while the merchant dashboard had been offering
 * a category picker to its buyers for the same act
 * (web/src/lib/data/fixtures-commerce.ts RETURN_REASONS, sent as
 * `reason: input.reasonId` in web/src/lib/hooks/queries.ts). Two clients, one record,
 * and only one of them asked. `return_cases.reason` is NOT NULL and was free text up
 * to 200 characters, so the column that exists to say what a case is about held a
 * word that says nothing: a case opened because an item arrived damaged and a case
 * opened because a size was wrong were indistinguishable in the record, to the seller
 * deciding them and to the surfaces that read them back.
 *
 * The vocabulary is the server's now — RETURN_REQUEST_REASONS in backend
 * src/routes/returns.ts, validated by z.enum before the order row is locked, with a refine
 * that makes the catch-all carry a description, and 380_return_request_reason_taxonomy.sql
 * moving what the column used to hold. The server owns the code; the wording is this
 * component's and the dashboard's, and this app keeps that wording in
 * services/returnsApi.ts RETURN_REQUEST_OPTIONS — the same convention as the withdrawal
 * picker in components/orders/ReturnCaseActions.tsx uses for RETURN_WITHDRAWAL_OPTIONS:
 * the client cannot import the server module, so this is the one place a surface may
 * restate it, and the server re-checks every write.
 *
 * The reference treats this as selection data a surface is given, not a list a screen
 * invents. `com.ebay.mobile.aftersales.rtn.wiremodel.ReturnReasonSelectionModule`
 * carries a single domain field,
 * `reasonsSelection: com.ebay.mobile.aftersales.common.wiremodel.SelectionComponent`
 * (verified against the shipped base.apk: evidence_id
 * ev_329a6fdfb40d355902374c3b5d28dc832c75dc0b3b7a8ec9d338ea74d56280f0,
 * `getReasonsSelection(): SelectionComponent`), composed into the request by
 * `aftersales.rtn.transformer.composable.ReturnReasonSelectionModuleTransformer`, and
 * the evidence module beside it keys its guidance off the reason that was chosen
 * (`PhotoModule.photoInstructionReturnReasons`, `photoRequiredReturnReasons`,
 * ev_105b4798c0680bd2fe23bad782d6824b68cb560be405dfa607c80b5a11b1b379). Choosing is
 * the act; the buyer's own account stays a separate field, exactly as
 * ReturnCloseRequestParams keeps `comments` apart from `close_reason`.
 *
 * The shape is the one this product already uses for a required choice: a radiogroup
 * whose accessibility label is the question, one option per row, selection shown by a
 * mark and not by colour alone (§13), 44pt rows on a flat canvas with hairline
 * separators. The meaning of a category is shown once, for the option that was
 * chosen, instead of repeating six explanations nobody has asked for yet.
 */
import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, FontFamily, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { haptics } from '../../utils/haptics';
import {
  RETURN_REQUEST_OPTIONS,
  type ReturnRequestReason,
} from '../../services/returnsApi';

export interface ReturnReasonChoiceProps {
  /** The question the list answers, shown as the section heading and used as the
   *  radiogroup's accessible name. One string, announced once: the heading text is
   *  hidden from the accessibility tree so a reader is not told the same thing twice
   *  (§18). Wording belongs to the surface asking it. */
  question: string;
  /** Null while nothing is chosen: an unanswered question is not an answer, and no
   *  option is pre-selected so the choice is never made by default (§11). */
  selected: ReturnRequestReason | null;
  onSelect: (reason: ReturnRequestReason) => void;
}

export function ReturnReasonChoice({
  question,
  selected,
  onSelect,
}: ReturnReasonChoiceProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const chosen = RETURN_REQUEST_OPTIONS.find((option) => option.code === selected) ?? null;

  return (
    <View>
      <Text accessibilityElementsHidden style={styles.heading}>
        {question}
      </Text>
      <View style={styles.group} accessibilityRole="radiogroup" accessibilityLabel={question}>
        {RETURN_REQUEST_OPTIONS.map((option) => {
          const isSelected = option.code === selected;
          return (
            <Pressable
              key={option.code}
              onPress={() => {
                // The press language every return control in this app uses: a choice
                // confirms itself with a tick, and the haptic belongs with it.
                haptics.tap();
                onSelect(option.code);
              }}
              accessibilityRole="button"
              accessibilityLabel={option.label}
              accessibilityState={{ selected: isSelected }}
              style={({ pressed }) => [
                styles.row,
                styles.rowSeparator,
                isSelected && styles.rowSelected,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.rowText}>
                <Text
                  accessibilityElementsHidden
                  style={[styles.label, isSelected ? styles.labelSelected : null]}
                >
                  {option.label}
                </Text>
              </View>
              {isSelected ? (
                // A selection mark at the metadata glyph band, not a 20pt icon and not
                // a colour on its own (§13).
                <AppIcon name="checkmark-circle" size="sm" color="brand" decorative />
              ) : null}
            </Pressable>
          );
        })}
      </View>
      {chosen !== null ? (
        // What the chosen category means, said once, after the choice rather than
        // before it. A reader who has already picked is the one who needs it.
        <Text style={styles.chosen}>{chosen.label} — {chosen.guidance}</Text>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // The heading treatment every returns section in this app already uses
    // (components/returns/ReturnCaseHistory.tsx): the type scale carries the section,
    // not a rule or a filled band.
    heading: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.semibold,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
    },
    group: {
      marginTop: Space.xs,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Space.sm,
      minHeight: Control.row,
      paddingVertical: Space.sm,
    },
    rowSeparator: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    // Selection is a mark and a weight, never a colour on its own (§13).
    rowSelected: {
      backgroundColor: colors.surfaceAlt,
    },
    rowText: {
      flex: 1,
    },
    label: {
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight + 2,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary,
    },
    labelSelected: {
      fontFamily: FontFamily.medium,
      color: colors.textPrimary,
    },
    pressed: {
      opacity: 0.86,
    },
    chosen: {
      paddingTop: Space.sm,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight + 2,
      fontFamily: FontFamily.regular,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
    },
  });
}
