import React from 'react';
import { View, Text, StyleSheet, TextInput } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, FontFamily, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/** The one ceiling: the server column's char_length CHECK, the route's zod
 *  schema and this counter are the same 280 — the write can never exceed
 *  what the UI promised (migration 431). */
export const DELIVERY_NOTE_MAX_LENGTH = 280;

interface Props {
  value: string;
  onChange: (value: string) => void;
}

/**
 * CheckoutDeliveryNoteSection — the buyer's optional instruction to the
 * seller (TikTok Shop delivery-instruction grammar, OBSERVED via REA:
 * ecommerce/base/address/dto/DeliveryInstruction + DeliveryInstructionOption).
 *
 * Truthful copy rules (AGENTS.md §11): the note is a request, never a
 * promise — the label says what it is, the placeholder shows what belongs
 * in it, and nothing implies the seller is obliged to act on it. The note
 * rides the created order (orders.delivery_note) and both parties read it
 * back on the order detail; it is fixed at creation, like the coupon.
 *
 * Composition: one quiet labelled field in the sibling sections' grammar —
 * hairline border, one radius, no card, no icon chrome. The counter appears
 * only once the buyer has typed (Depop's remainingCharacterCount pattern:
 * the budget is real, but it is not chrome while the field is empty).
 */
function CheckoutDeliveryNoteSectionBase({ value, onChange }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.row}>
      <View style={styles.labelRow}>
        <Text style={[styles.label, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {t('checkout.deliveryNote.label')}
        </Text>
        <Text style={[styles.optionalTag, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {t('checkout.deliveryNote.optional')}
        </Text>
      </View>
      <TextInput
        style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
        value={value}
        onChangeText={onChange}
        placeholder={t('checkout.deliveryNote.placeholder')}
        placeholderTextColor={colors.textMuted}
        multiline
        maxLength={DELIVERY_NOTE_MAX_LENGTH}
        accessibilityLabel={t('checkout.deliveryNote.a11y')}
      />
      {value.length > 0 ? (
        <Text style={[styles.counter, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {`${value.length}/${DELIVERY_NOTE_MAX_LENGTH}`}
        </Text>
      ) : null}
    </View>
  );
}

export const CheckoutDeliveryNoteSection = React.memo(CheckoutDeliveryNoteSectionBase);
CheckoutDeliveryNoteSection.displayName = 'CheckoutDeliveryNoteSection';

const createStyles = (_colors: ThemeColors) => StyleSheet.create({
  row: {
    marginTop: Space.sm,
    gap: Space.xs,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.xs,
  },
  label: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
  },
  optionalTag: {
    fontSize: TypographyV2.meta.size,
  },
  input: {
    minHeight: Control.row * 2,
    borderWidth: Stroke.standard,
    borderRadius: Radius.md,
    paddingHorizontal: Space.smMd,
    paddingVertical: Space.sm,
    textAlignVertical: 'top',
    fontSize: TypographyV2.meta.size,
  },
  counter: {
    fontSize: TypographyV2.caption.size,
    alignSelf: 'flex-end',
    fontVariant: ['tabular-nums'],
  },
});