import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Appeal',
  description: 'Appeal a moderation decision on your ThryftVerse account.',
};

export default function AppealLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
