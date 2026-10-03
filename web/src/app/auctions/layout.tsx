import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Auctions',
  description: 'Live, upcoming and settled auctions for pre-loved fashion on ThryftVerse.',
};

export default function AuctionsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
