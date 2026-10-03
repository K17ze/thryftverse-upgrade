import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Pulse',
  description: 'A short-form feed of live auctions, fresh drops and price cuts.',
};

export default function PulseLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
