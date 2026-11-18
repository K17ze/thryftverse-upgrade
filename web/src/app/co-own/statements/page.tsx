import type { Metadata } from 'next';
import { StatementsView } from '@/components/coown/statements/StatementsView';

export const metadata: Metadata = {
  title: 'Co-Own Statements',
  description:
    'Annual GBP activity statements for your Co-Own holdings — purchases, sales, distributions and realised P&L per UK tax year.',
};

export default function CoOwnStatementsPage() {
  return <StatementsView />;
}
