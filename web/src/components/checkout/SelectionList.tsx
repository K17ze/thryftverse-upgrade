'use client';

/**
 * Checkout selection lists — address and payment pickers sharing one
 * selectable-row grammar: radio affordance left, content, check on select.
 * Flat rows with hairlines — not a stack of cards. "Add new" hands off to
 * the real management routes (/settings/addresses, /settings/payments) the
 * same way eBay's checkout hands off to account settings — one place owns
 * address/card entry.
 *
 * Review-state grammar (Baymard: completed sections must summarise, not
 * force back-navigation): once a section has a selection it collapses to
 * a pressable summary of the ENTERED VALUES with an inline "Edit" — the
 * picker expands in place and collapses via "Done", keeping the pick.
 */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { Address, PaymentMethod } from '@/lib/contracts/domain';
import { Badge } from '@/components/ui/Badge';
import { Icon, type AppIconName } from '@/components/ui/Icon';

/**
 * Radio-group keyboard grammar — roving tabindex (only the selected, or
 * the first enabled, radio is tabbable) and arrows/Home/End that move
 * focus AND selection, matching the ARIA radio-group pattern. Disabled
 * (expired) rows are skipped.
 */
function onRadioGroupKeyDown(event: React.KeyboardEvent<HTMLElement>) {
  const radios = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'),
  ).filter((r) => r.getAttribute('aria-disabled') !== 'true');
  const current = radios.indexOf(document.activeElement as HTMLElement);
  if (current < 0) return;
  let next = -1;
  if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
    next = (current + 1) % radios.length;
  } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
    next = (current - 1 + radios.length) % radios.length;
  } else if (event.key === 'Home') {
    next = 0;
  } else if (event.key === 'End') {
    next = radios.length - 1;
  }
  if (next < 0 || next === current) return;
  event.preventDefault();
  const target = radios[next];
  target?.focus();
  target?.click();
}

function SelectableRow({
  selected,
  onSelect,
  label,
  disabled,
  tabIndex,
  children,
}: {
  selected: boolean;
  onSelect: () => void;
  label: string;
  disabled?: boolean;
  tabIndex: number;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-disabled={disabled || undefined}
      aria-label={label}
      tabIndex={disabled ? -1 : tabIndex}
      onClick={disabled ? undefined : onSelect}
      className={`flex w-full items-center gap-3.5 rounded-lg px-3 py-3 text-left transition-colors ${
        disabled
          ? 'cursor-not-allowed opacity-50'
          : selected
            ? 'bg-surface-alt/70 ring-1 ring-border-subtle'
            : 'pressable hover:bg-surface-alt/30'
      }`}
    >
      <span
        aria-hidden
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
          selected ? 'border-brand bg-brand' : 'border-border'
        }`}
      >
        {selected ? <Icon name="check" size={12} className="text-text-inverse" /> : null}
      </span>
      {children}
    </button>
  );
}

/** The 40px option-glyph chip shared by selection rows and their
 *  collapsed summaries. */
function OptionChip({ icon }: { icon: AppIconName }) {
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-surface-alt text-text-secondary">
      <Icon name={icon} size={18} />
    </span>
  );
}

/**
 * Collapsed-section grammar (mobile CheckoutSelectionRow parity): a
 * completed section shows its ENTERED VALUES as one pressable summary
 * row whose action is "Edit" — expanding the picker in place, never
 * navigating backward through the flow (Baymard review-state rule).
 */
function SelectionSummary({
  label,
  onEdit,
  ref,
  children,
}: {
  /** Accessible name — the section's entered values, read to AT. */
  label: string;
  onEdit: () => void;
  ref?: React.Ref<HTMLButtonElement>;
  children: React.ReactNode;
}) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onEdit}
      aria-label={`${label} — edit`}
      aria-expanded={false}
      className="pressable mt-1 flex w-full items-center gap-3.5 rounded-lg px-3 py-3 text-left hover:bg-surface-alt/60"
    >
      {children}
      <span className="flex shrink-0 items-center gap-1 text-caption font-semibold text-text-secondary">
        Edit
        <Icon name="forward" size={14} className="text-text-muted" />
      </span>
    </button>
  );
}

/**
 * Focus follows the in-place expand/collapse so keyboard users aren't
 * dropped to the page top when a picker swaps with its summary. Driven
 * by the user's `editing` toggle only — a seeded selection collapsing on
 * load must never steal focus.
 */
function useEditFocus(
  editing: boolean,
  summaryRef: React.RefObject<HTMLButtonElement | null>,
  listRef: React.RefObject<HTMLDivElement | null>,
) {
  const prev = useRef(editing);
  useEffect(() => {
    if (prev.current === editing) return;
    prev.current = editing;
    if (editing) {
      listRef.current
        ?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')
        ?.focus();
    } else {
      summaryRef.current?.focus();
    }
  }, [editing, summaryRef, listRef]);
}

function SectionHeader({
  title,
  addHref,
  onAdd,
  showAdd = true,
  onDone,
}: {
  title: string;
  addHref: string;
  /** When provided, "Add new" opens the in-flow sheet instead of leaving
   *  checkout for the management route (mobile-parity: AddCard/
   *  AddressForm sheets open inside the flow). */
  onAdd?: () => void;
  /** Collapsed summaries hide "Add new" — adding is one Edit away inside
   *  the expanded picker, so the review state stays a clean summary. */
  showAdd?: boolean;
  /** Expanded-with-selection renders "Done": collapse back to the
   *  entered-values summary while keeping the current pick. */
  onDone?: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-section-title font-semibold text-text-primary">{title}</h2>
      <div className="flex items-center gap-1">
        {onDone ? (
          <button
            type="button"
            onClick={onDone}
            aria-expanded="true"
            className="pressable rounded-md px-2 py-1 text-caption font-semibold text-text-secondary hover:text-text-primary"
          >
            Done
          </button>
        ) : null}
        {showAdd ? (
          onAdd ? (
            <button
              type="button"
              onClick={onAdd}
              className="pressable flex items-center gap-1 rounded-md px-2 py-1 text-caption font-semibold text-text-secondary hover:text-text-primary"
            >
              <Icon name="plus" size={14} />
              Add new
            </button>
          ) : (
            <Link
              href={addHref}
              className="pressable flex items-center gap-1 rounded-md px-2 py-1 text-caption font-semibold text-text-secondary hover:text-text-primary"
            >
              <Icon name="plus" size={14} />
              Add new
            </Link>
          )
        ) : null}
      </div>
    </div>
  );
}

/** Address row body — shared verbatim between the radio rows and the
 *  collapsed summary so a section's summary IS the entered value. */
function AddressRowBody({ a }: { a: Address }) {
  return (
    <>
      <OptionChip icon="location" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-body font-medium text-text-primary">
          {a.name}
          {a.isDefault ? <Badge variant="neutral">Default</Badge> : null}
        </span>
        <span className="clamp-1 text-caption text-text-secondary">
          {a.street}, {a.city} {a.postcode}
        </span>
      </span>
    </>
  );
}

export function AddressPicker({
  addresses,
  selectedId,
  onSelect,
  onAdd,
}: {
  addresses: Address[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAdd?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const summaryRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEditFocus(editing, summaryRef, listRef);

  const selected = addresses.find((a) => a.id === selectedId) ?? null;
  // Completed sections collapse to an entered-values summary; an
  // unselected section stays expanded — there is nothing to summarise.
  const collapsed = !!selected && !editing;

  return (
    <section>
      <SectionHeader
        title="Delivery address"
        addHref="/settings/addresses"
        onAdd={onAdd}
        showAdd={!collapsed}
        onDone={!collapsed && selected ? () => setEditing(false) : undefined}
      />
      {collapsed && selected ? (
        <SelectionSummary
          ref={summaryRef}
          label={`Delivery address: ${selected.name}, ${selected.street}, ${selected.city} ${selected.postcode}`}
          onEdit={() => setEditing(true)}
        >
          <AddressRowBody a={selected} />
        </SelectionSummary>
      ) : (
        <div
          ref={listRef}
          className="mt-1 divide-y divide-border-subtle"
          role="radiogroup"
          aria-label="Delivery address"
          onKeyDown={onRadioGroupKeyDown}
        >
          {addresses.map((a) => (
            <SelectableRow
              key={a.id}
              selected={a.id === selectedId}
              onSelect={() => onSelect(a.id)}
              label={`${a.name}, ${a.street}, ${a.city} ${a.postcode}`}
              tabIndex={a.id === (selectedId ?? addresses[0]?.id) ? 0 : -1}
            >
              <AddressRowBody a={a} />
            </SelectableRow>
          ))}
        </div>
      )}
      {addresses.length === 0 ? (
        <p className="py-3 text-caption text-text-muted">
          No saved addresses yet — add one to continue.
        </p>
      ) : null}
    </section>
  );
}

function cardBrandLabel(pm: PaymentMethod): string {
  if (pm.type === 'bank_account') return pm.bankName ?? 'Bank account';
  const brand = pm.brand ? pm.brand[0].toUpperCase() + pm.brand.slice(1) : 'Card';
  return `${brand} •••• ${pm.last4}`;
}

/**
 * Card expired? `expiry` is the contract's "MM/YY" string — a card is
 * valid through the END of its expiry month, so the boundary is the
 * first day of the following month. Unparseable/missing expiry never
 * reads as expired — absence isn't failure. Shared with the checkout
 * page's seeding so a dead card can neither be picked nor auto-selected.
 */
export function paymentMethodExpired(pm: PaymentMethod, now = new Date()): boolean {
  if (pm.type !== 'card' || !pm.expiry) return false;
  const m = /^(\d{2})\/(\d{2})$/.exec(pm.expiry.trim());
  if (!m) return false;
  const month = Number(m[1]);
  const year = 2000 + Number(m[2]);
  if (month < 1 || month > 12) return false;
  return new Date(year, month, 1) <= now;
}

/** 1ZE wallet tender descriptor — a funding switch, not a stored method. */
interface WalletTenderOption {
  /** Settled 1ZE pocket balance. */
  available: number;
  /** 1ZE the order needs (GBP total at the wallet's GBP rate). */
  needed: number;
  selected: boolean;
  onSelect: () => void;
}

/** Saved-method row body — shared verbatim between the radio rows and
 *  the collapsed summary so a section's summary IS the entered value. */
function PaymentRowBody({ pm }: { pm: PaymentMethod }) {
  const expired = paymentMethodExpired(pm);
  return (
    <>
      <OptionChip icon={pm.type === 'card' ? 'card' : 'wallet'} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-body font-medium text-text-primary">
          {cardBrandLabel(pm)}
          {expired ? (
            <Badge variant="warning">Expired</Badge>
          ) : pm.isDefault ? (
            <Badge variant="neutral">Default</Badge>
          ) : null}
        </span>
        <span className="tnum text-caption text-text-secondary">
          {expired
            ? `Expired ${pm.expiry} — add a new card below`
            : pm.expiry
              ? `Expires ${pm.expiry}`
              : null}
        </span>
      </span>
    </>
  );
}

/** 1ZE wallet row body — "N 1ZE · M 1ZE needed" (mobile
 *  CheckoutOnezeOption grammar), shared by the radio row and summary. */
function WalletRowBody({ option }: { option: WalletTenderOption }) {
  return (
    <>
      <OptionChip icon="wallet" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-body font-medium text-text-primary">
          1ZE Wallet
        </span>
        <span className="tnum text-caption text-text-secondary">
          {Math.ceil(option.available).toLocaleString()} 1ZE ·{' '}
          {Math.ceil(option.needed).toLocaleString()} 1ZE needed
        </span>
        {option.selected && option.available < option.needed ? (
          <span className="block text-caption text-warning-text">
            Not enough 1ZE — convert GBP in your wallet to cover this order
          </span>
        ) : null}
      </span>
    </>
  );
}

export function PaymentPicker({
  methods,
  selectedId,
  onSelect,
  onAdd,
  walletOption,
  cardTenderReason,
}: {
  methods: PaymentMethod[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAdd?: () => void;
  /** 1ZE wallet tender — rendered as a peer radio inside the group
   *  (mobile CheckoutOnezeOption grammar: "N 1ZE · M 1ZE needed").
   *  Selecting it is a funding switch, not a stored method: the page
   *  passes selectedId=null while the wallet holds selection. */
  walletOption?: WalletTenderOption;
  /** When set, every saved-card row renders disabled with this quiet
   *  reason line — live mode uses it because card payment intents can
   *  only be confirmed on the native surface (the confirm route is
   *  admin-gated and the web has no Stripe.js rail). */
  cardTenderReason?: string;
}) {
  const [editing, setEditing] = useState(false);
  const summaryRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEditFocus(editing, summaryRef, listRef);

  const cardsDisabled = !!cardTenderReason;
  const selectedMethod = methods.find((m) => m.id === selectedId) ?? null;
  // The tabbable radio is the selected one when it's chargeable, else the
  // first chargeable row — an expired or disabled selection can never
  // hold the group's single tab stop.
  const selectedChargeable = methods.some(
    (m) => m.id === selectedId && !paymentMethodExpired(m) && !cardsDisabled,
  );
  // Only a CHARGEABLE pick completes the section — an expired card or an
  // underfunded wallet stays expanded where its badge/warning is
  // actionable, so the collapsed rail stays review-true (Baymard).
  const walletComplete =
    !!walletOption?.selected && walletOption.available >= walletOption.needed;
  const collapsed = (selectedChargeable || walletComplete) && !editing;
  const rovingId = walletOption?.selected
    ? null
    : selectedChargeable
      ? selectedId
      : (methods.find((m) => !paymentMethodExpired(m) && !cardsDisabled)?.id ?? null);
  const summaryLabel = walletOption?.selected
    ? `Payment method: 1ZE Wallet — ${Math.ceil(walletOption.available).toLocaleString()} 1ZE available, ${Math.ceil(walletOption.needed).toLocaleString()} 1ZE needed`
    : `Payment method: ${selectedMethod ? cardBrandLabel(selectedMethod) : 'none'}`;
  return (
    // Payment encapsulation (Baymard: perceived security is visual) —
    // the tender region gets the page's ONLY filled+bordered panel.
    <section className="rounded-lg border border-border bg-surface p-4">
      <SectionHeader
        title="Payment method"
        addHref="/settings/payments"
        onAdd={onAdd}
        showAdd={!collapsed}
        // Done is only offered when leaving edit mode can actually
        // collapse — an underfunded wallet or expired pick must keep the
        // section expanded (and its focus target rendered), not drop
        // focus to <body> on a no-op Done.
        onDone={
          !collapsed && (selectedChargeable || walletComplete)
            ? () => setEditing(false)
            : undefined
        }
      />
      {collapsed ? (
        <SelectionSummary
          ref={summaryRef}
          label={summaryLabel}
          onEdit={() => setEditing(true)}
        >
          {walletOption?.selected ? (
            <WalletRowBody option={walletOption} />
          ) : selectedMethod ? (
            <PaymentRowBody pm={selectedMethod} />
          ) : null}
        </SelectionSummary>
      ) : (
        <div
          ref={listRef}
          className="mt-1 divide-y divide-border-subtle"
          role="radiogroup"
          aria-label="Payment method"
          onKeyDown={onRadioGroupKeyDown}
        >
          {methods.map((pm) => {
            const expired = paymentMethodExpired(pm);
            const unavailable = expired || cardsDisabled;
            return (
              <SelectableRow
                key={pm.id}
                selected={pm.id === selectedId}
                onSelect={() => onSelect(pm.id)}
                label={`${cardBrandLabel(pm)}${expired ? ' (expired)' : ''}${cardsDisabled && cardTenderReason ? ` — ${cardTenderReason}` : ''}`}
                disabled={unavailable}
                tabIndex={!unavailable && pm.id === rovingId ? 0 : -1}
              >
                <PaymentRowBody pm={pm} />
              </SelectableRow>
            );
          })}
          {walletOption ? (
            <SelectableRow
              selected={walletOption.selected}
              onSelect={walletOption.onSelect}
              label={`1ZE Wallet — ${Math.ceil(walletOption.available).toLocaleString()} 1ZE available, ${Math.ceil(walletOption.needed).toLocaleString()} 1ZE needed`}
              tabIndex={walletOption.selected || rovingId === null ? 0 : -1}
            >
              <WalletRowBody option={walletOption} />
            </SelectableRow>
          ) : null}
        </div>
      )}
      {methods.length > 0 && cardTenderReason ? (
        <p className="mt-1.5 flex items-center gap-1.5 px-3 text-caption text-text-muted">
          <Icon name="info" size={13} className="shrink-0" />
          {cardTenderReason}
        </p>
      ) : null}
      {methods.length === 0 && !walletOption ? (
        <p className="py-3 text-caption text-text-muted">
          No saved cards yet — add one to pay.
        </p>
      ) : null}
      {/* Honest reassurance — card capture only ever keeps last4 (the
          live build tokenises the rest at the payment provider). */}
      <p className="mt-2.5 flex items-center gap-1.5 px-3 text-meta text-text-muted">
        <Icon name="lock" size={13} className="shrink-0" />
        Secure payment — we never store full card details
      </p>
    </section>
  );
}
