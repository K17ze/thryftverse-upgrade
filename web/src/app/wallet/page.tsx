'use client';

import { WalletView } from '@/components/wallet/WalletView';

export default function WalletPage() {
  return (
    <div className="mx-auto w-full max-w-page pb-16 lg:max-w-shell">
      <h1 className="sr-only">Wallet</h1>
      <WalletView />
    </div>
  );
}
