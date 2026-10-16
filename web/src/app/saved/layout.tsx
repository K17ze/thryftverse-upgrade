import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Saved',
  description: 'Your favourite items, boards and saved searches on Thryftverse.',
};

export default function SavedLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
