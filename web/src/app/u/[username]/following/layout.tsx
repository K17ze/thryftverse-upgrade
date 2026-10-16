import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Following',
  description: 'Members this Thryftverse profile follows.',
};

export default function FollowingLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
