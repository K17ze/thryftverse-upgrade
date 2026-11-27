import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { sellFormStyles as styles, useSellFormThemedStyles } from './sellFormStyles';

/**
 * Shared field chrome for the sell form — the hairline separator, the
 * label/status row (filled check | optional | required) and the flat
 * pressable picker row used by the details, pricing, enhance and template
 * sections. Mirrors components/listing/EditListingFieldChrome.tsx so the
 * create and edit surfaces keep identical geometry and colour overlays.
 *
 * Note on iconography: a "filled" status renders `checkmark-circle`, not
 * the `verified` glyph — verified connotes authentication (E3 audit:
 * semantic icon misuse on non-verified rows).
 */

export function SellHairline() {
  const themed = useSellFormThemedStyles();
  return <View style={[styles.hairline, themed.hairline]} />;
}

export type SellFieldStatus = 'filled' | 'optional' | 'required' | 'none';

export function SellFieldLabel({ label, status }: { label: string; status: SellFieldStatus }) {
  const themed = useSellFormThemedStyles();
  // The label arrives as a prop because each caller owns its own field names; the
  // required/optional status is the listing's own vocabulary, so it is read here
  // rather than restated by every section.
  const { t } = useAppTranslation('listing');
  return (
    <View style={styles.fieldLabelRow}>
      <Text style={[styles.fieldLabel, themed.fieldLabel]}>{label}</Text>
      {status === 'filled' ? (
        <AppIcon name="checkmark-circle" size={IconSize.micro} color="successText" opticalCenter accessible={false} />
      ) : status === 'optional' ? (
        <Text style={[styles.fieldRequiredHint, themed.fieldRequiredHint]}>{t('create.optional')}</Text>
      ) : status === 'required' ? (
        <Text style={[styles.fieldRequiredHint, themed.fieldRequiredHint]}>{t('create.required')}</Text>
      ) : null}
    </View>
  );
}

interface SellPickerRowProps {
  /** Label + value pair. `value` falsy renders `placeholder` muted. */
  label: string;
  value: string | null | undefined;
  placeholder: string;
  status: SellFieldStatus;
  onPress: () => void;
  accessibilityLabel: string;
  /** Trailing glyph — defaults to the forward chevron. */
  icon?: string;
}

/** Flat disclosure row that opens a picker sheet — the sell form's
 *  category/brand/size/condition/format grammar. */
export function SellPickerRow({
  label,
  value,
  placeholder,
  status,
  onPress,
  accessibilityLabel,
  icon = 'forward',
}: SellPickerRowProps) {
  const themed = useSellFormThemedStyles();
  return (
    <AnimatedPressable
      style={styles.pickerRow}
      scaleValue={0.98}
      hapticFeedback="light"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <View style={styles.pickerRowInner}>
        <SellFieldLabel label={label} status={status} />
        <Text style={[styles.pickerValue, themed.pickerValue, !value && styles.pickerPlaceholder, !value && themed.pickerPlaceholder]}>
          {value || placeholder}
        </Text>
      </View>
      <AppIcon name={icon} size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
    </AnimatedPressable>
  );
}

interface SellDisclosureRowProps {
  label: string;
  /** Secondary hint line rendered under the label while collapsed. */
  hint?: string;
  expanded: boolean;
  onToggle: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  /** Error copy pinned to the header so a collapsed section's error is
   *  still visible without expanding (F1's enhanceError contract). */
  error?: string | null;
}

/** Collapsible section header — the enhance/templates disclosure grammar
 *  (chevron + expanded a11y state). */
export function SellDisclosureRow({
  label,
  hint,
  expanded,
  onToggle,
  accessibilityLabel,
  accessibilityHint,
  error,
}: SellDisclosureRowProps) {
  const themed = useSellFormThemedStyles();
  return (
    <>
      <AnimatedPressable
        style={styles.pickerRow}
        scaleValue={0.98}
        hapticFeedback="light"
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ expanded }}
      >
        <View style={styles.pickerRowInner}>
          <Text style={[styles.fieldLabel, themed.fieldLabel]}>{label}</Text>
          {!expanded && hint ? (
            <Text style={[styles.fieldHelper, themed.fieldHelper, { marginTop: 0 }]}>
              {hint}
            </Text>
          ) : null}
        </View>
        <AppIcon
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={IconSize.sm}
          color="textMuted"
          opticalCenter
          accessible={false}
        />
      </AnimatedPressable>
      {error ? (
        <Text
          style={[styles.fieldError, themed.fieldError, { marginTop: 0 }]}
          accessibilityLiveRegion="polite"
        >
          {error}
        </Text>
      ) : null}
    </>
  );
}

