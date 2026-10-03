import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Collections',
  description: 'Your closet, saved boards and member-curated collections on ThryftVerse.',
};

export default function CollectionsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
