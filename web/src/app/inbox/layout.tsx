import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Inbox',
  description: 'Messages between you, other members and Thryftverse.',
};

export default function InboxLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
