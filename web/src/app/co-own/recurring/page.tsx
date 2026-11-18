import type { Metadata } from 'next';
import { RecurringOrdersView } from '@/components/coown/recurring/RecurringOrdersView';

export const metadata: Metadata = {
  title: 'Co-Own Recurring Orders',
  description:
    'Schedule recurring buys across Co-Own markets — each run executes at its next date under current market rules.',
};

export default function CoOwnRecurringPage() {
  return <RecurringOrdersView />;
}
