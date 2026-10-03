import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Offers',
  description: 'Review, accept, counter or decline offers on your items.',
};

export default function OffersLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
