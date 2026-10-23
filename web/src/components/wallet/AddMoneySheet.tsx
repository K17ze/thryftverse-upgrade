'use client';

/**
 * AddMoneySheet — wallet top-up entry point.
 *
 * Fixture mode keeps the authored multi-rail demo (Open Banking / FPS,
 * Debit Card, Apple Pay, 1ZE Transfer — all illustrative; the
 * confirmation writes a demo-labelled session entry and the copy says
 * so). Live mode mounts AddMoneyLiveFlow — the real mint flow native
 * runs: debounced createIzeMintQuote preview → confirm on the same
 * intent → the provider's actual collection surface (hosted-checkout
 * redirect handoff + settlement poll, the native PaymentSheet handoff
 * state, or buy-1ze from the fiat pocket). See AddMoneyLiveFlow.
 */

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Sheet } from '@/components/ui/Sheet';
import { useTimeoutRef } from '@/lib/hooks/useTimeoutRef';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Spinner } from '@/components/ui/Spinner';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/Toast';
import { DATA_MODE } from '@/lib/api/client';
import { useSession } from '@/lib/session/SessionProvider';
import { formatPrice } from '@/lib/utils/format';
import { CURRENCIES } from '@/lib/constants/currencies';
import { AddMoneyLiveFlow } from './AddMoneyLiveFlow';
import type { WalletLedgerEntry } from './ledgerViewModel';
import type { WalletData } from './useWalletData';
import { walletKeys } from './walletKeys';
import { round2, sanitizeAmount } from './convertViewModel';

interface AddMoneySheetProps {
  open: boolean;
  onClose: () => void;
  currency: string;
  /** Position-read reconciliation state ('reconciled' | 'reconciling' |
   *  'break') — the live flow halts mint writes on 'break'. */
  izeReconciliation?: string | null;
}

type DepositMethod = 'bank_transfer' | 'card' | 'apple_pay' | 'ize_transfer';

const DEPOSIT_METHODS: {
  id: DepositMethod;
  name: string;
  subtitle: string;
  icon: AppIconName;
  feeText: string;
  speed: string;
  recommended?: boolean;
}[] = [
  {
    id: 'bank_transfer',
    name: 'Instant Bank Transfer (Open Banking)',
    subtitle: 'Direct from Barclays, Monzo, HSBC, Revolut',
    icon: 'send',
    feeText: 'Free',
    speed: 'Instant',
    recommended: true,
  },
  {
    id: 'card',
    name: 'Debit or Credit Card',
    // No saved card exists in the demo — describe the rail, not a fake PAN.
    subtitle: 'Visa or Mastercard',
    icon: 'card',
    feeText: '1.5% fee',
    speed: 'Instant',
  },
  {
    id: 'apple_pay',
    name: 'Apple Pay / Digital Wallet',
    subtitle: 'Touch ID or Face ID checkout',
    icon: 'phone',
    feeText: 'Free',
    speed: 'Instant',
  },
  {
    id: 'ize_transfer',
    name: '1ZE Token Credit Transfer',
    subtitle: 'Deposit via Co-Own settlement protocol',
    icon: 'sort',
    feeText: 'Free',
    speed: 'Instant',
  },
];

const PRESETS = [20, 50, 100, 250];

export function AddMoneySheet({ open, onClose, currency, izeReconciliation = null }: AddMoneySheetProps) {
  const { show } = useToast();
  const queryClient = useQueryClient();
  const { user } = useSession();
  const isLive = DATA_MODE === 'live';

  const [amountStr, setAmountStr] = useState('50');
  const [method, setMethod] = useState<DepositMethod>('bank_transfer');
  const [step, setStep] = useState<'input' | 'processing' | 'success'>('input');
  // Handler-created timer — tracked so it can't fire after unmount.
  const { scheduleTimeout } = useTimeoutRef();

  const numericAmount = Number(amountStr) || 0;
  // The deposit field prefixes the wallet's own currency symbol — never a
  // hardcoded £; unknown codes fall back to the ISO code itself.
  const currencySymbol =
    (CURRENCIES as Record<string, { symbol?: string }>)[
      currency.trim().toUpperCase()
    ]?.symbol ?? currency;
  const selectedMethod = DEPOSIT_METHODS.find((m) => m.id === method)!;
  const feeAmount = method === 'card' ? round2(numericAmount * 0.015) : 0;
  const totalCharge = round2(numericAmount + feeAmount);

  const resetAndClose = () => {
    setStep('input');
    onClose();
  };

  const handleDeposit = () => {
    if (numericAmount <= 0) return;
    setStep('processing');

    scheduleTimeout(() => {
      const entry: WalletLedgerEntry = {
        id: `tu-${Date.now().toString(36)}`,
        kind: 'topup',
        amount: round2(numericAmount),
        status: 'completed',
        date: new Date().toISOString(),
        // Demo-labelled in the ledger too — the row must never read as a
        // real deposit receipt.
        description: `Top-up — demo (${selectedMethod.name})`,
        balance: null,
      };

      queryClient.setQueryData<WalletData>(walletKeys.all(user?.id), (old) =>
        old
          ? {
              ...old,
              available: round2(old.available + numericAmount),
              session: [entry, ...old.session],
            }
          : old,
      );

      setStep('success');
      show(`${formatPrice(numericAmount, currency)} added to your demo balance`, 'success');
    }, 700);
  };

  return (
    <Sheet open={open} onClose={resetAndClose} title="Add money to wallet" maxWidth={520}>
      {isLive ? (
        <AddMoneyLiveFlow
          open={open}
          onClose={resetAndClose}
          currency={currency}
          izeReconciliation={izeReconciliation}
        />
      ) : (
      <div className="px-5 py-5">
        {step === 'input' && (
          <div>
            {/* Amount input */}
            <div>
              <label htmlFor="deposit-amount" className="text-label text-text-muted">
                Deposit amount
              </label>
              <div className="relative mt-2 flex items-center">
                <span className="pointer-events-none absolute left-4 text-screen-title font-semibold text-text-secondary">
                  {currencySymbol}
                </span>
                <input
                  id="deposit-amount"
                  value={amountStr}
                  onChange={(e) => setAmountStr(sanitizeAmount(e.target.value))}
                  inputMode="decimal"
                  className="tnum h-16 w-full rounded-md border border-border bg-input pl-10 pr-4 text-screen-title font-bold text-text-primary focus:border-brand"
                  placeholder="0.00"
                />
              </div>

              {/* Preset chips */}
              <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Quick amounts">
                {PRESETS.map((p) => (
                  <Chip
                    key={p}
                    selected={numericAmount === p}
                    onClick={() => setAmountStr(String(p))}
                    aria-label={`Deposit ${formatPrice(p, currency)}`}
                  >
                    <span className="tnum">+{formatPrice(p, currency)}</span>
                  </Chip>
                ))}
              </div>
            </div>

            {/* Payment method selection */}
            <div className="mt-6">
              <p className="text-label text-text-muted">
                Funding method
              </p>
              <div className="mt-2 divide-y divide-border-subtle border-y border-border-subtle">
                {DEPOSIT_METHODS.map((m) => {
                  const selected = method === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMethod(m.id)}
                      className={`pressable flex w-full items-center justify-between gap-3 py-3 text-left transition-colors ${
                        selected ? 'bg-surface-alt/40' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Icon name={m.icon} size={18} className="shrink-0 text-text-secondary" />
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-body font-medium text-text-primary">
                              {m.name}
                            </span>
                            {m.recommended ? (
                              <span className="text-meta text-text-muted">
                                Instant &amp; free
                              </span>
                            ) : null}
                          </div>
                          <p className="text-meta text-text-muted">{m.subtitle}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="tnum text-caption font-medium text-text-secondary">
                          {m.feeText}
                        </span>
                        <div
                          className={`mt-1 h-4 w-4 rounded-full border ${
                            selected
                              ? 'border-brand bg-brand'
                              : 'border-border'
                          } ml-auto flex items-center justify-center`}
                        >
                          {selected ? (
                            <span className="h-1.5 w-1.5 rounded-full bg-text-inverse" />
                          ) : null}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cost breakdown */}
            <div className="mt-5 border-t border-border-subtle pt-4">
              <div className="flex justify-between text-caption text-text-secondary">
                <span>Deposit credit</span>
                <span className="tnum text-text-primary">
                  {formatPrice(numericAmount, currency)}
                </span>
              </div>
              {feeAmount > 0 ? (
                <div className="mt-1 flex justify-between text-caption text-text-secondary">
                  <span>Payment processing fee (1.5%)</span>
                  <span className="tnum text-text-primary">
                    {formatPrice(feeAmount, currency)}
                  </span>
                </div>
              ) : null}
              <div className="mt-2 flex justify-between border-t border-border-subtle pt-2 text-body font-semibold text-text-primary">
                <span>Total charged</span>
                <span className="tnum font-bold">
                  {formatPrice(totalCharge, currency)}
                </span>
              </div>
            </div>

            {/* Demo disclosure — no payment rail exists, so nothing here
                can be mistaken for a real deposit. */}
            <p className="mt-4 flex items-start gap-1.5 text-caption text-text-muted">
              <Icon name="info" size={14} className="mt-0.5 shrink-0" />
              Demo balance — no money moves. Top-ups need a payment connection this
              build doesn&apos;t have; rails and fees shown are illustrative.
            </p>

            <Button
              variant="primary"
              size="lg"
              fullWidth
              className="tnum mt-6"
              onClick={handleDeposit}
              disabled={numericAmount <= 0}
            >
              Add {formatPrice(totalCharge, currency)}
            </Button>
          </div>
        )}

        {step === 'processing' && (
          <div className="py-12 text-center" role="status">
            <h3 className="flex items-center justify-center gap-2.5 text-section-title font-semibold text-text-primary">
              <Spinner size={24} className="shrink-0" />
              Simulating {selectedMethod.name}…
            </h3>
            <p className="mt-2 text-body text-text-secondary">
              Preview deposit of {formatPrice(totalCharge, currency)} — no payment is
              collected and no funds move.
            </p>
          </div>
        )}

        {step === 'success' && (
          <div className="py-6 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-success-subtle text-success-text">
              <Icon name="check" size={32} />
            </div>
            <h3 className="mt-4 text-section-title font-semibold text-text-primary">
              Demo deposit recorded
            </h3>
            <p className="mt-2 text-screen-title font-bold text-text-primary tnum">
              +{formatPrice(numericAmount, currency)}
            </p>
            <p className="mt-2 text-body text-text-secondary">
              No money moved — the credit exists only in this preview wallet.
            </p>
            <div className="mt-6 border-t border-border-subtle pt-4">
              <Button variant="primary" size="lg" fullWidth onClick={resetAndClose}>
                Done
              </Button>
            </div>
          </div>
        )}
      </div>
      )}
    </Sheet>
  );
}
