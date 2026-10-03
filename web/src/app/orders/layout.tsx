import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Orders',
  description: 'Your purchases and sales, tracked in one place.',
};

export default function OrdersLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
