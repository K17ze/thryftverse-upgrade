import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Inbox',
  description: 'Messages between you, other members and ThryftVerse.',
};

export default function InboxLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
