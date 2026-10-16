import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Moodboards',
  description: 'Create moodboards and browse boards curated by the Thryftverse community.',
};

export default function MoodboardsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
