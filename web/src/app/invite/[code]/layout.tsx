import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Invite',
  description: 'You have been invited to join Thryftverse.',
};

export default function InviteCodeLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
