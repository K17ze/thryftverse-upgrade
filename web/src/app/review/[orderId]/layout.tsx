import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Write a review',
  description: 'Rate and review your completed order.',
};

export default function ReviewLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
