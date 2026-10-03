'use client';

/**
 * ShopSection — the mobile EditProfileScreen's "Shop" block: storefront
 * announcement + the three policy fields. Renders skeletons while the
 * owner's storefront resolves and an honest error + Retry when the read
 * fails — fields never enable off a failed fetch, so existing copy can
 * never be blanked by accident.
 */

import { Skeleton } from '@/components/ui/Skeleton';
import { INPUT_CLASS, SellField } from '@/components/sell/SellField';
import type { StorefrontFieldValues, StorefrontStatus } from './useStorefrontFields';

interface ShopSectionProps {
  status: StorefrontStatus;
  fields: StorefrontFieldValues;
  disabled?: boolean;
  onChange: (key: keyof StorefrontFieldValues, value: string) => void;
  onRetry: () => void;
}

const POLICY_FIELDS: Array<{
  key: keyof StorefrontFieldValues;
  id: string;
  label: string;
  placeholder: string;
}> = [
  {
    key: 'announcement',
    id: 'pf-shop-announcement',
    label: 'Shop announcement',
    placeholder: 'A note shown at the top of your shop…',
  },
  {
    key: 'shipping',
    id: 'pf-shop-shipping',
    label: 'Shipping policy',
    placeholder: 'e.g. Dispatches within 2 days, tracked shipping',
  },
  {
    key: 'returns',
    id: 'pf-shop-returns',
    label: 'Returns policy',
    placeholder: 'e.g. Returns accepted within 14 days',
  },
  {
    key: 'additional',
    id: 'pf-shop-additional',
    label: 'Additional policies',
    placeholder: 'Anything else buyers should know…',
  },
];

export function ShopSection({ status, fields, disabled, onChange, onRetry }: ShopSectionProps) {
  return (
    <section aria-label="Shop">
      <h2 className="text-label uppercase tracking-[0.08em] text-text-muted">Shop</h2>
      {status === 'error' ? (
        <div className="mt-3 flex min-h-11 items-center justify-between gap-4">
          <p className="text-caption text-text-muted">Couldn&rsquo;t load your shop details.</p>
          <button
            type="button"
            onClick={onRetry}
            className="pressable -mx-1 inline-flex min-h-11 items-center rounded px-1 text-body font-semibold text-brand"
          >
            Retry
          </button>
        </div>
      ) : status === 'loaded' ? (
        <div className="mt-4 grid gap-5">
          {POLICY_FIELDS.map((f) => (
            <SellField key={f.key} label={f.label} id={f.id}>
              <textarea
                id={f.id}
                className={`${INPUT_CLASS} h-auto resize-none py-2.5`}
                rows={3}
                maxLength={500}
                value={fields[f.key]}
                disabled={disabled}
                onChange={(e) => onChange(f.key, e.target.value)}
                placeholder={f.placeholder}
              />
            </SellField>
          ))}
        </div>
      ) : (
        // Loading — two field silhouettes, same grammar as mobile's
        // skeletonField pair.
        <div className="mt-4 space-y-5" aria-hidden>
          <Skeleton className="h-24 w-full rounded-md" />
          <Skeleton className="h-24 w-full rounded-md" />
        </div>
      )}
    </section>
  );
}
