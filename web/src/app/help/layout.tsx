import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Help centre',
  description: 'Answers and support for buying and selling on ThryftVerse.',
};

export default function HelpLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
