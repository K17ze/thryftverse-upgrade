'use client';

import Link from 'next/link';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { SettingsRow } from './SettingsRow';
import { useDisplayCurrency } from '@/lib/currency';
import type { User } from '@/lib/contracts/domain';
import type { WalletData } from '@/components/wallet/useWalletData';

interface SettingsIdentityRowProps {
  user: User | null;
  isGuest: boolean;
  wallet?: WalletData;
  walletError?: boolean;
  walletPending?: boolean;
  onSignIn: () => void;
}

/**
 * Identity & liquidity overview at settings top:
 * Mirrors the native mobile header with avatar, profile link, and live balance.
 * Guests get a sign-in prompt instead of a fake profile.
 */
export function SettingsIdentityRow({
  user,
  isGuest,
  wallet,
  walletError = false,
  walletPending = false,
  onSignIn,
}: SettingsIdentityRowProps) {
  // Display-currency pref — converts the balance post-hydration when a
  // real rate exists; the wallet's own currency renders otherwise.
  const { formatPrice } = useDisplayCurrency();
  if (isGuest || !user) {
    return (
      <div className="mb-8 border-y border-border-subtle">
        <SettingsRow
          icon="profile"
          label="Sign in to Thryftverse"
          subtitle="Sync your wardrobe, bag and orders"
          onClick={onSignIn}
        />
      </div>
    );
  }
  // A failed balances read rejects the wallet query (the error-channel
  // contract) — walletError carries it; the retained last-good data still
  // reads as unavailable here until a refresh succeeds.
  const balanceUnavailable = walletError ||
    Boolean(wallet && !Number.isFinite(wallet.available)) || (!wallet && !walletPending);
  const balanceValue = balanceUnavailable ? 'Unavailable'
    : wallet ? formatPrice(wallet.available, wallet.currency)
      : walletPending ? 'Checking…' : 'Unavailable';

  return (
    <div className="mb-8">
      <Link
        href="/profile"
        className="pressable flex min-h-16 w-full items-center gap-3 border-y border-border-subtle px-4 py-3 sm:px-5"
      >
        <Avatar src={user.avatar} name={user.username} size={44} />
        <span className="min-w-0 flex-1">
          <span className="clamp-1 block text-body font-semibold text-text-primary">
            {user.username}
          </span>
          <span className="clamp-1 mt-0.5 block text-caption text-text-muted">
            View profile
          </span>
        </span>
        <Icon name="forward" size={16} className="shrink-0 text-text-muted" />
      </Link>
      <SettingsRow
        icon="wallet"
        label="Thryft balance"
        subtitle={balanceUnavailable ? 'Open wallet to retry' : 'Available to spend'}
        value={balanceValue}
        href="/wallet"
      />
      <p className="sr-only" role="status">Thryft balance: {balanceValue}.</p>
    </div>
  );
}
