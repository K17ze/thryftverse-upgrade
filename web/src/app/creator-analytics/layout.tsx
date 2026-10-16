import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Creator analytics',
  description: 'Performance analytics for your content, audience and earnings on Thryftverse.',
};

export default function CreatorAnalyticsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
