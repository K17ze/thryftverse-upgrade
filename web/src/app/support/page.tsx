import type { Metadata } from 'next';
import { SupportHub } from '@/components/support/SupportHub';

export const metadata: Metadata = {
  title: 'Support',
};

export default function SupportPage() {
  return (
    <div className="mx-auto w-full max-w-column pb-16 lg:max-w-shell">
      <SupportHub />
    </div>
  );
}
