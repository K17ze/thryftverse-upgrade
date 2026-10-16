import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Poster',
  description: 'Stories and highlights posted by Thryftverse members.',
};

export default function PosterLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
