import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Wallet',
  description: 'Your ThryftVerse balance, transaction history and payouts.',
};

export default function WalletLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
