import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Invite',
  description: 'You have been invited to join ThryftVerse.',
};

export default function InviteCodeLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
