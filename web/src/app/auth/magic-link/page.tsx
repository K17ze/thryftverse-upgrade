import type { Metadata } from 'next';
import { MagicLinkView } from '@/components/auth/MagicLinkView';

export const metadata: Metadata = {
  title: 'Sign in with your link',
};

export default function MagicLinkPage() {
  return <MagicLinkView />;
}
