import type { Metadata } from 'next';
import { PoolHistoryView } from '@/components/pools/PoolHistoryView';

export const metadata: Metadata = {
  title: 'Pool activity',
  description:
    'Order and execution history across the pools you belong to — contributions, pooled buys and updates.',
};

export default function PoolHistoryPage() {
  return <PoolHistoryView />;
}
