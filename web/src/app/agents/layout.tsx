import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Agents',
  description: 'Install and manage AI assistants that work in your Thryftverse conversations.',
};

export default function AgentsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
