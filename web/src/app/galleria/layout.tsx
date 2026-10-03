import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Galleria',
  description: 'Editorial stories and curated collections from the ThryftVerse Galleria.',
};

export default function GalleriaLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
