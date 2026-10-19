import {
  resolveCategoryAttributeSchema,
  type AttributeValueConstraint,
  type ListingAttributes,
} from '../../services/categoryAttributes';
import type { CommerceSpecRowItem } from '../commerce/detail/CommerceSpecTable';

const FIELD_LABELS: Record<string, string> = {
  batteryHealthPct: 'Battery health (%)',
  boxIncluded: 'Box included',
  dustBagIncluded: 'Dust bag included',
  mileageKm: 'Mileage (km)',
  volumeRemainingPct: 'Volume remaining (%)',
};

function labelFor(key: string): string {
  return FIELD_LABELS[key] ?? key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/ ([A-Z])/g, (_, letter: string) => ` ${letter.toLowerCase()}`)
    .replace(/^./, (letter) => letter.toUpperCase());
}

function displayValue(value: unknown, constraint?: AttributeValueConstraint): string | null {
  if (constraint?.type === 'boolean') return typeof value === 'boolean' ? (value ? 'Yes' : 'No') : null;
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
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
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

  const schema = resolveCategoryAttributeSchema(category, subcategory);
  const declaredKeys = [...schema.requiredAttributes, ...schema.optionalAttributes];
  return declaredKeys
    .filter((key) => Object.hasOwn(attributes, key) && !alreadyShownKeys.has(key))
    .flatMap((key) => {
      const value = displayValue(attributes[key], schema.attributeValueConstraints[key]);
      return value === null ? [] : [{ key, label: labelFor(key), value }];
    });
}
