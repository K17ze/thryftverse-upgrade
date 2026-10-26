import type { Metadata } from 'next';
import { PoolHubView } from '@/components/pools/PoolHubView';

export const metadata: Metadata = {
  title: 'Pools',
  description:
    'Group-buy pools for shared ownership targets. Pool funds with other members to buy units of one Co-Own asset.',
};

export default function PoolHubPage() {
  return <PoolHubView />;
}
