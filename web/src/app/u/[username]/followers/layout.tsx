import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Followers',
  description: 'Members who follow this Thryftverse profile.',
};

export default function FollowersLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
