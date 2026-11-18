/**
 * effectI18n — render-time resolution for creator-effect chrome copy.
 *
 * Effect names, descriptions and capability labels are domain catalog data
 * (`packages/domain/creatorEffectRegistry.ts`, shared with web/). They are
 * chrome copy — displayed in the effect browser sheet, grid thumbnails and
 * accessibility labels — but never persisted into document payloads (the
 * payload stores the effect id). The registry keeps English `name`/
 * `description` as data + fallback; these helpers resolve the localized
 * string at render time via `creator.effects.item.<id>.*` keys, mirroring
 * the sticker cluster's `stickerDisplayName` pattern.
 */
import type { EffectDefinition } from '../../../../../packages/domain/creatorEffectRegistry';

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** Localized display name for a registry effect (falls back to catalog English). */
export function effectDisplayName(
  t: Translate,
  effect: Pick<EffectDefinition, 'id' | 'name'>,
): string {
  return t(`effects.item.${effect.id}.name`, { defaultValue: effect.name });
}

/** Localized description line for a registry effect. */
export function effectDisplayDescription(
  t: Translate,
  effect: Pick<EffectDefinition, 'id' | 'description'>,
): string {
  return t(`effects.item.${effect.id}.desc`, { defaultValue: effect.description });
}

/**
 * i18n key for an effect's honest capability label — the same truth table
 * `getEffectCapabilityLabel` encodes ('Filter' / 'Manual' / 'AI-assisted' /
 * 'Generative' / 'Unavailable'), resolved at render so ML availability
 * stays a runtime signal, not baked copy.
 */
export function effectCapabilityLabelKey(
  effect: Pick<EffectDefinition, 'capabilityClass'>,
  mlAvailable: boolean,
): string {
  switch (effect.capabilityClass) {
    case 'filter':
      return 'effects.cap.filter';
    case 'manual':
      return 'effects.cap.manual';
    case 'ml':
      return mlAvailable ? 'effects.cap.ml' : 'effects.cap.unavailable';
    case 'generative':
      return mlAvailable ? 'effects.cap.generative' : 'effects.cap.unavailable';
  }
}
