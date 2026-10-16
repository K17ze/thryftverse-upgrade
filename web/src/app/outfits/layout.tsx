import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Outfits',
  description: 'Build outfits from Thryftverse items and browse your saved looks.',
};

export default function OutfitsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
