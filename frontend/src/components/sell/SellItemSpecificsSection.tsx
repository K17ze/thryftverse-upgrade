import React, { useState } from 'react';
import { View, Text, TextInput, type LayoutChangeEvent } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type {
  AttributeValueConstraint,
  CategoryAttributeSchema,
  ListingAttributes,
  ListingAttributeValue,
} from '../../services/categoryAttributes';
import { SellDisclosureRow, SellFieldLabel, SellHairline, SellPickerRow } from './SellFieldChrome';
import type { SellSheetPickerRequest } from './sellSectionTargets';
import { sellFormStyles as styles, useSellFormThemedStyles } from './sellFormStyles';

/**
 * Display label for a registry attribute key — 'boxIncluded' →
 * 'Box included'. Attribute keys are data (the registry owns the wire
 * spelling), so labels are derived deterministically rather than carried
 * as i18n per key.
 */
export function formatSpecificLabel(key: string): string {
  const spaced = key
    .replace(/[-_]/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Display form for a stored specific — enum spellings ('light-wear',
 * 'fully-functional') humanize; numbers/booleans stringify. The raw value
 * is what persists; this is presentation only.
 */
export function formatSpecificValue(value: ListingAttributeValue): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return String(value);
  const spaced = value.replace(/[-_]/g, ' ').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

interface SellItemSpecificsSectionProps {
  /** Resolved schema for the picked category/subcategory — the section
   *  renders nothing when it declares no attributes. */
  schema: CategoryAttributeSchema;
  /** Authored map — a key absent from the map means "not answered". */
  attributes: ListingAttributes;
  /** Publish-blocking error from buildPublishErrors (`errors.attributes`). */
  error?: string;
  onChangeAttribute: (key: string, value: ListingAttributeValue | undefined) => void;
  /** Sections can't host their own sheet (absolute positioning confines
   *  it to the section's bounds) — picker requests bubble to the screen. */
  onOpenSheet: (request: SellSheetPickerRequest) => void;
  onSectionLayout?: (e: LayoutChangeEvent) => void;
  /**
   * Vocabulary options for the registry's vocabulary-backed string keys
   * (colour/material — migration 419/413 rows), keyed by attribute key.
   * The screen resolves them from the taxonomy once and passes them down;
   * absent/empty = the row keeps its plain free-text input (the degraded
   * path never blocks a seller). The vocabulary STEERS the picker — a
   * value outside it stays storable (lenient by contract).
   */
  vocabularyOptions?: Record<string, readonly string[]>;
}

/**
 * ITEM SPECIFICS — eBay's Essential/Optional grammar (R3§2). Required
 * attributes lead under a "Required" group header with the buyer-demand
 * hint; optional attributes collapse behind "Optional specifics". Row
 * type follows the registry constraint: enum and boolean open the shared
 * bottom-sheet picker (a "Not specified" choice clears optional rows),
 * number and string render inline inputs capped by the constraint.
 * Single-value only — the registry's AttributeValueConstraint carries no
 * multi-value shape, so nothing here fabricates one.
 */
export function SellItemSpecificsSection({
  schema,
  attributes,
  error,
  onChangeAttribute,
  onOpenSheet,
  onSectionLayout,
  vocabularyOptions,
}: SellItemSpecificsSectionProps) {
  const { colors } = useAppTheme();
  const themed = useSellFormThemedStyles();
  const { t: tSell } = useAppTranslation('sell');
  const [optionalOpen, setOptionalOpen] = useState(false);

  const declaredCount =
    schema.requiredAttributes.length + schema.optionalAttributes.length;
  if (declaredCount === 0) return null;

  const renderRow = (key: string, required: boolean) => {
    const constraint: AttributeValueConstraint | undefined =
      schema.attributeValueConstraints[key];
    const current = attributes[key];
    const filled = current !== undefined;
    const status = filled ? 'filled' : required ? 'required' : 'optional';
    const label = formatSpecificLabel(key);

    // ── Picker-backed rows: enum + boolean ──
    if (constraint?.type === 'enum' || constraint?.type === 'boolean') {
      const rawOptions: readonly (string | boolean)[] =
        constraint.type === 'enum' ? constraint.values : [true, false];
      // label → raw value; enum labels are unique within a constraint.
      const labelOf = (v: string | boolean) =>
        typeof v === 'boolean' ? (v ? tSell('specifics.yes') : tSell('specifics.no')) : formatSpecificValue(v);
      const options = rawOptions.map(labelOf);
      if (!required) options.unshift(tSell('specifics.notSpecified'));
      // A number can never sit in an enum/boolean row — the constraint
      // type declares the value's shape, the cast just satisfies the
      // union (raw schema data would fail registry validation anyway).
      const display = filled ? labelOf(current as string | boolean) : '';
      return (
        <View key={key} testID={`sell-attr-${key}`}>
          <SellPickerRow
            label={label}
            value={display}
            placeholder={tSell('specifics.notSpecified')}
            status={status}
            onPress={() =>
              onOpenSheet({
                title: label,
                options,
                selectedValue: display || undefined,
                onSelect: (picked) => {
                  if (picked === tSell('specifics.notSpecified')) {
                    onChangeAttribute(key, undefined);
                    return;
                  }
                  const raw = rawOptions[options.indexOf(picked) - (required ? 0 : 1)];
                  if (raw !== undefined) onChangeAttribute(key, raw as ListingAttributeValue);
                },
              })
            }
            accessibilityLabel={`${tSell('specifics.selectValue', { name: label })}`}
          />
        </View>
      );
    }

    // ── Vocabulary-backed string rows: picker over the taxonomy options ──
    // (colour/material, migration 419/413). The sheet is searchable — the
    // option lists are long — and carries the same "Not specified" escape
    // as the enum rows. A value the vocabulary doesn't contain still
    // displays and stays storable (lenient by contract); the vocabulary
    // steers, it never rejects.
    const vocabulary =
      constraint?.type === 'string' && constraint.vocabulary
        ? vocabularyOptions?.[key]
        : undefined;
    if (constraint?.type === 'string' && constraint.vocabulary && vocabulary && vocabulary.length > 0) {
      const options = [...vocabulary];
      if (!required) options.unshift(tSell('specifics.notSpecified'));
      const display = filled ? String(current) : '';
      return (
        <View key={key} testID={`sell-attr-${key}`}>
          <SellPickerRow
            label={label}
            value={display}
            placeholder={tSell('specifics.notSpecified')}
            status={status}
            onPress={() =>
              onOpenSheet({
                title: label,
                options,
                selectedValue: display || undefined,
                searchable: true,
                onSelect: (picked) => {
                  if (picked === tSell('specifics.notSpecified')) {
                    onChangeAttribute(key, undefined);
                    return;
                  }
                  onChangeAttribute(key, picked);
                },
              })
            }
            accessibilityLabel={`${tSell('specifics.selectValue', { name: label })}`}
          />
        </View>
      );
    }

    // ── Inline inputs: number + string ──
    const isNumber = constraint?.type === 'number';
    const maxLength =
      constraint?.type === 'string' ? constraint.maxLength : undefined;
    return (
      <View key={key} testID={`sell-attr-${key}`} style={styles.fieldGroup}>
        <SellFieldLabel label={label} status={status} />
        <TextInput
          style={[styles.priceInput, themed.priceInput]}
          value={filled ? String(current) : ''}
          placeholder={tSell('specifics.notSpecified')}
          placeholderTextColor={colors.textMuted}
          keyboardType={isNumber ? 'number-pad' : 'default'}
          maxLength={maxLength ?? (isNumber ? 10 : 120)}
          accessibilityLabel={label}
          onChangeText={(v) => {
            const trimmed = v.trim();
            if (trimmed === '') {
              onChangeAttribute(key, undefined);
              return;
            }
            if (isNumber) {
              const n = Number(trimmed);
              if (Number.isFinite(n)) onChangeAttribute(key, n);
              return;
            }
            onChangeAttribute(key, trimmed);
          }}
        />
      </View>
    );
  };

  return (
    <View style={styles.sectionGroup} onLayout={onSectionLayout} testID="sell-specifics-section">
      <Text style={[styles.sectionHeading, themed.sectionHeading]}>{tSell('specifics.title')}</Text>

      {error ? (
        <Text style={[styles.fieldError, themed.fieldError]} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}

      {schema.requiredAttributes.length > 0 ? (
        <>
          {/* "Buyers need these specifics" — eBay's demand framing for the
              required group: specifics power search facets, so missing
              them makes the item unfound, not merely undocumented. */}
          <SellFieldLabel label={tSell('specifics.requiredGroup')} status="required" />
          <Text style={[styles.fieldHelper, themed.fieldHelper]}>{tSell('specifics.requiredHint')}</Text>
          {schema.requiredAttributes.map((key) => renderRow(key, true))}
          <SellHairline />
        </>
      ) : null}

      {schema.optionalAttributes.length > 0 ? (
        <>
          <SellDisclosureRow
            label={tSell('specifics.optionalGroup')}
            hint={tSell('specifics.optionalHint')}
            expanded={optionalOpen}
            onToggle={() => setOptionalOpen((open) => !open)}
            accessibilityLabel={tSell('specifics.optionalGroup')}
            accessibilityHint={optionalOpen ? tSell('specifics.showLess') : tSell('specifics.showMore')}
          />
          {optionalOpen ? (
            <>
              <SellHairline />
              {schema.optionalAttributes.map((key) => renderRow(key, false))}
            </>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
