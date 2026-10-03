import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Live shopping',
  description: 'Live shopping streams hosted by ThryftVerse sellers.',
};

export default function LiveLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
