import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Bag',
  description: 'Review the items in your bag and per-seller bundle savings before checkout.',
};

export default function BagLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
