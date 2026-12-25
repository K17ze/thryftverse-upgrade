'use client';

/**
 * PostageSection — per-listing delivery choices: how fast it ships and who
 * pays. Web port of the mobile sell flow's shipping sheet — the values land
 * on the Listing contract's shippingMethod/shippingPayer, so the PDP's
 * shipping strip renders them verbatim ("Free delivery" / method label).
 * Costs stay honest: nothing is quoted here, checkout prices it.
 */

import { RadioMark, SwitchMark } from '@/components/ui/CheckMark';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import {
  SHIPPING_METHOD_OPTIONS,
  SHIPPING_PAYER_OPTIONS,
  sanitizePriceInput,
  type SellDraft,
} from './constants';
import { SellSection } from './SellSection';

interface PostageSectionProps {
  draft: SellDraft;
  update: (patch: Partial<SellDraft>) => void;
}

interface OptionRowProps {
  label: string;
  hint: string;
  icon: AppIconName;
  selected: boolean;
  onSelect: () => void;
}

/** Same radio-card grammar as the condition picker — leading glyph, one
 *  border, one check. Icons mirror the mobile shipping sheet's options. */
function OptionRow({ label, hint, icon, selected, onSelect }: OptionRowProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`pressable flex items-start justify-between gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors ${
        selected
          ? 'border-text-primary bg-surface-alt'
          : 'border-border hover:border-text-muted'
      }`}
    >
      <span className="flex items-start gap-3">
        <Icon
          name={icon}
          size={20}
          className={`mt-0.5 shrink-0 ${selected ? 'text-text-primary' : 'text-text-muted'}`}
        />
        <span>
          <span className="block text-body font-medium text-text-primary">{label}</span>
          <span className="mt-0.5 block text-caption text-text-muted">{hint}</span>
        </span>
      </span>
      <RadioMark checked={selected} className="mt-0.5" />
    </button>
  );
}

export function PostageSection({ draft, update }: PostageSectionProps) {
  return (
    <SellSection
      id="sell-postage"
      step={4}
      title="Postage"
      subtitle="What buyers pick at checkout. Skip it and postage stays flexible."
    >
      <div className="flex flex-col gap-6">
        <div>
          <span className="mb-1.5 block text-caption font-medium text-text-secondary">
            Delivery speed
          </span>
          <div role="radiogroup" aria-label="Delivery speed" className="grid gap-2 sm:grid-cols-2">
            {SHIPPING_METHOD_OPTIONS.map((opt) => (
              <OptionRow
                key={opt.value}
                label={opt.label}
                hint={opt.hint}
                icon={opt.icon}
                selected={draft.shippingMethod === opt.value}
                onSelect={() => update({ shippingMethod: opt.value })}
              />
            ))}
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-caption font-medium text-text-secondary">
            Who pays postage
          </span>
          <div role="radiogroup" aria-label="Who pays postage" className="grid gap-2 sm:grid-cols-2">
            {SHIPPING_PAYER_OPTIONS.map((opt) => (
              <OptionRow
                key={opt.value}
                label={opt.label}
                hint={opt.hint}
                icon={opt.icon}
                selected={draft.shippingPayer === opt.value}
                onSelect={() => update({ shippingPayer: opt.value })}
              />
            ))}
          </div>
        </div>

        {/* Local pickup (mobile sell-sheet parity — eBay secure-local-pickup
            grammar). The declaration persists through the structured
            shipping contract, which this composer can only build honestly
            for a seller-pays listing (a buyer-pays contract requires a
            stated transit estimate the schema will not accept empty) — so
            the toggle appears exactly when the words would stick, never as
            a control whose declaration would silently drop. */}
        {draft.shippingPayer === 'seller' ? (
          <button
            type="button"
            role="switch"
            aria-checked={draft.localPickup}
            onClick={() => update({ localPickup: !draft.localPickup })}
            className="pressable flex items-start justify-between gap-3 rounded-lg border border-border px-3.5 py-3 text-left transition-colors hover:border-text-muted"
          >
            <span>
              <span className="block text-body font-medium text-text-primary">Local pickup</span>
              <span className="mt-0.5 block text-caption text-text-muted">
                Buyers can collect this item in person
              </span>
            </span>
            <SwitchMark checked={draft.localPickup} className="mt-0.5" />
          </button>
        ) : null}

        {/* Declared postage (migration 424) — the eBay/Vinted compare-time
            figure. Optional: undeclared stays flexible (posture-only tiles).
            The figure is seller-stated; the checkout quote stays authoritative
            and the tile/preview say so rather than implying a guarantee. */}
        <div>
          <label
            htmlFor="sell-shipping-cost"
            className="mb-1.5 block text-caption font-medium text-text-secondary"
          >
            Declared postage (optional)
          </label>
          <div className="flex max-w-45 items-center rounded-md border border-border bg-input px-3 py-2 focus-within:border-text-muted focus-within:ring-2 focus-within:ring-brand">
            <span className="text-body text-text-muted">£</span>
            <input
              id="sell-shipping-cost"
              value={draft.shippingCostText}
              onChange={(e) =>
                update({ shippingCostText: sanitizePriceInput(e.target.value) })
              }
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              aria-describedby="sell-shipping-cost-hint"
              className="tnum ml-1.5 w-full bg-transparent text-body text-input-text placeholder:text-text-muted focus:outline-none"
            />
          </div>
          <p id="sell-shipping-cost-hint" className="mt-1.5 text-caption text-text-muted">
            Optional — states what you charge for postage ("£X postage" on your
            tile; 0 = you cover it). Leave empty to keep postage flexible.
          </p>
        </div>

        <p className="flex items-start gap-2 text-caption text-text-muted">
          <Icon name="info" size={14} className="mt-px shrink-0" />
          Exact postage is priced at checkout by parcel size and destination.
          A declared figure states what you charge — the checkout quote remains
          authoritative.
        </p>
      </div>
    </SellSection>
  );
}
