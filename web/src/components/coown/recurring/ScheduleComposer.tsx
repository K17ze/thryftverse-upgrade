'use client';

/**
 * ScheduleComposer — the "new schedule" form on /co-own/recurring.
 * Market picker (searchable sheet) → units per run → optional GBP price
 * cap → frequency. Field errors stay inline (SellField grammar); the
 * mutation result toasts from the view. Validation mirrors the mobile
 * screen and the API contract: whole units ≥ 1, cap in GBP with ≤ 2dp.
 */

import { useEffect, useState, type FormEvent } from 'react';
import { AssetThumb } from '@/components/coown/AssetThumb';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { SellField, INPUT_CLASS } from '@/components/sell/SellField';
import type { CoOwnRecurringOrder } from '@/lib/api/services/coown';
import type { CoOwnAsset } from '@/lib/contracts/coown';
import { coOwnMarkGbp } from '@/lib/contracts/coown';
import { formatUnits, gbp } from '@/components/coown/format';
import { MarketPickerSheet } from './MarketPickerSheet';

export interface ScheduleInput {
  assetId: string;
  unitsPerExecution: number;
  frequency: CoOwnRecurringOrder['frequency'];
  maxPriceGbpMinor?: number;
}

const FREQUENCY_OPTIONS: { value: CoOwnRecurringOrder['frequency']; label: string }[] = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'monthly', label: 'Monthly' },
];

interface FieldErrors {
  asset?: string;
  units?: string;
  maxPrice?: string;
}

export function ScheduleComposer({
  assets,
  assetsLoading,
  busy,
  onSubmit,
}: {
  assets: CoOwnAsset[];
  assetsLoading: boolean;
  busy: boolean;
  /** Resolves when the schedule is accepted (the view toasts the result). */
  onSubmit: (input: ScheduleInput) => Promise<void>;
}) {
  const [assetId, setAssetId] = useState('');
  const [units, setUnits] = useState('1');
  const [maxPrice, setMaxPrice] = useState('');
  const [frequency, setFrequency] = useState<CoOwnRecurringOrder['frequency']>('weekly');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [pickerOpen, setPickerOpen] = useState(false);

  const selected = assets.find((a) => a.id === assetId) ?? null;

  // First asset preselected once the catalogue lands — same default the
  // mobile picker applies, so the form is submittable without a tap.
  useEffect(() => {
    setAssetId((current) => current || assets[0]?.id || '');
  }, [assets]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next: FieldErrors = {};
    if (!assetId) next.asset = 'Choose a market';

    const amount = Number(units);
    if (!Number.isSafeInteger(amount) || amount < 1) {
      next.units = 'Enter a whole number of units, 1 or more';
    }

    const cap = maxPrice.trim();
    if (cap) {
      const minor = Math.round(Number(cap) * 100);
      if (
        !/^\d+(?:\.\d{1,2})?$/.test(cap) ||
        !Number.isSafeInteger(minor) ||
        Number(cap) <= 0
      ) {
        next.maxPrice = 'Enter a price above £0 with up to 2 decimal places';
      }
    }

    setErrors(next);
    if (next.asset || next.units || next.maxPrice) return;

    void onSubmit({
      assetId,
      unitsPerExecution: amount,
      frequency,
      maxPriceGbpMinor: cap ? Math.round(Number(cap) * 100) : undefined,
    });
  };

  return (
    <section aria-labelledby="schedule-new-heading" className="mt-10 border-t border-border-subtle pt-8">
      <h2 id="schedule-new-heading" className="text-section-title font-semibold text-text-primary">
        New schedule
      </h2>
      <p className="mt-1.5 max-w-copy text-body text-text-secondary">
        Each run buys at the next date when the market and your available
        balance meet the order rules. Runs are capped by current Co-Own
        policy and your price limit.
      </p>

      <form onSubmit={submit} className="mt-6 grid gap-5" noValidate>
        <SellField id="schedule-market" label="Market" required error={errors.asset}>
          <button
            type="button"
            id="schedule-market"
            aria-haspopup="dialog"
            aria-expanded={pickerOpen}
            aria-describedby={errors.asset ? 'schedule-market-error' : undefined}
            onClick={() => setPickerOpen(true)}
            className="pressable flex h-11 w-full items-center gap-3 rounded-md border border-border bg-input px-3.5 text-left transition-colors hover:border-text-muted focus-visible:border-text-muted focus-visible:outline-none"
          >
            {selected ? (
              <>
                <AssetThumb src={selected.imageUrl} alt="" className="h-8 w-8 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="clamp-1 block text-body text-input-text">
                    {selected.title}
                  </span>
                  <span className="mt-0.5 block text-meta text-text-muted tnum">
                    {gbp(coOwnMarkGbp(selected))} per unit ·{' '}
                    {formatUnits(selected.availableUnits)} available
                  </span>
                </span>
              </>
            ) : (
              <span className="flex-1 text-body text-text-muted">Choose a market</span>
            )}
            <Icon name="chevronDown" size={16} className="shrink-0 text-text-muted" />
          </button>
        </SellField>

        <div className="grid gap-5 sm:grid-cols-2">
          <SellField
            id="schedule-units"
            label="Units per run"
            required
            error={errors.units}
            hint="Whole units each execution buys."
          >
            <input
              id="schedule-units"
              className={INPUT_CLASS}
              inputMode="numeric"
              autoComplete="off"
              value={units}
              onChange={(e) => {
                setUnits(e.target.value);
                setErrors((p) => ({ ...p, units: undefined }));
              }}
              aria-invalid={errors.units ? true : undefined}
              aria-describedby={errors.units ? 'schedule-units-error' : undefined}
            />
          </SellField>
          <SellField
            id="schedule-max-price"
            label="Max unit price"
            optional
            error={errors.maxPrice}
            hint="GBP — a run skips if the mark is above this."
          >
            <input
              id="schedule-max-price"
              className={INPUT_CLASS}
              inputMode="decimal"
              autoComplete="off"
              placeholder="No limit"
              value={maxPrice}
              onChange={(e) => {
                setMaxPrice(e.target.value);
                setErrors((p) => ({ ...p, maxPrice: undefined }));
              }}
              aria-invalid={errors.maxPrice ? true : undefined}
              aria-describedby={errors.maxPrice ? 'schedule-max-price-error' : undefined}
            />
          </SellField>
        </div>

        <fieldset>
          <legend className="text-caption font-medium text-text-secondary">Frequency</legend>
          <SegmentedControl
            className="mt-1.5"
            options={FREQUENCY_OPTIONS}
            value={frequency}
            onChange={setFrequency}
          />
        </fieldset>

        <div>
          <Button type="submit" disabled={busy || assetsLoading || !assetId} icon="repeat">
            {busy ? 'Scheduling…' : 'Schedule buy'}
          </Button>
        </div>
      </form>

      <MarketPickerSheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        assets={assets}
        selectedId={assetId}
        onSelect={(id) => {
          setAssetId(id);
          setErrors((p) => ({ ...p, asset: undefined }));
        }}
      />
    </section>
  );
}
