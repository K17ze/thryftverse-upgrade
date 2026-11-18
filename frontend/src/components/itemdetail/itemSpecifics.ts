import {
  resolveCategoryAttributeSchema,
  type AttributeValueConstraint,
  type ListingAttributes,
} from '../../services/categoryAttributes';
import type { CommerceSpecRowItem } from '../commerce/detail/CommerceSpecTable';
import { namespaceT } from '../../i18n/i18n';

/**
 * Field labels resolve through the maintained `listing` catalogue
 * (`detail.specifics.*`) rather than module-level English constants, so a
 * language change re-renders the spec table in the reader's language. The
 * translator is bound inside `projectItemSpecifics` on every call — never
 * captured at module scope, which would freeze the language at import time.
 */
const FIELD_LABEL_KEYS: Record<string, string> = {
  batteryHealthPct: 'detail.specifics.batteryHealthPct',
  boxIncluded: 'detail.specifics.boxIncluded',
  dustBagIncluded: 'detail.specifics.dustBagIncluded',
  mileageKm: 'detail.specifics.mileageKm',
  volumeRemainingPct: 'detail.specifics.volumeRemainingPct',
};

function labelFor(key: string, t: (k: string) => string): string {
  const labelKey = FIELD_LABEL_KEYS[key];
  if (labelKey) return t(labelKey);
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/ ([A-Z])/g, (_, letter: string) => ` ${letter.toLowerCase()}`)
    .replace(/^./, (letter) => letter.toUpperCase());
}

function displayValue(
  value: unknown,
  constraint: AttributeValueConstraint | undefined,
  t: (k: string) => string,
): string | null {
  if (constraint?.type === 'boolean') {
    return typeof value === 'boolean' ? t(value ? 'detail.specifics.yes' : 'detail.specifics.no') : null;
  }
  if (constraint?.type === 'number') {
    return typeof value === 'number'
      && Number.isFinite(value)
      && (constraint.min === undefined || value >= constraint.min)
      && (constraint.max === undefined || value <= constraint.max)
      ? String(value)
      : null;
  }
  if (constraint?.type === 'string') {
    return typeof value === 'string' && value.trim().length > 0 && value.length <= constraint.maxLength
      ? value.trim()
      : null;
  }
  if (constraint?.type === 'enum') {
    return typeof value === 'string' && constraint.values.includes(value)
      ? value.replace(/[-_]/g, ' ').replace(/^./, (letter) => letter.toUpperCase())
      : null;
  }
  if (typeof value === 'boolean') return t(value ? 'detail.specifics.yes' : 'detail.specifics.no');
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/** Projects only category-declared, authored values into buyer-readable facts. */
export function projectItemSpecifics(
  category: string | null | undefined,
  subcategory: string | null | undefined,
  attributes: ListingAttributes | null | undefined,
  alreadyShownKeys: ReadonlySet<string> = new Set(),
): CommerceSpecRowItem[] {
  if (!attributes) return [];

  const t = namespaceT('listing');
  const schema = resolveCategoryAttributeSchema(category, subcategory);
  const declaredKeys = [...schema.requiredAttributes, ...schema.optionalAttributes];
  return declaredKeys
    .filter((key) => Object.hasOwn(attributes, key) && !alreadyShownKeys.has(key))
    .flatMap((key) => {
      const value = displayValue(attributes[key], schema.attributeValueConstraints[key], t);
      return value === null ? [] : [{ key, label: labelFor(key, t), value }];
    });
}
