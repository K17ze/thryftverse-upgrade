import type { Metadata } from 'next';
import { CreatePoolView } from '@/components/pools/CreatePoolView';

export const metadata: Metadata = {
  title: 'Start a pool',
  description:
    'Open a group-buy pool: pick a Co-Own asset, set the member cap and contribution rules, invite members to fund the buy.',
};

export default function CreatePoolPage() {
  return <CreatePoolView />;
}
