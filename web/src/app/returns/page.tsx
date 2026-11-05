import type { Metadata } from 'next';
import { ReturnCasesView } from '@/components/orders/ReturnCasesView';
export const metadata: Metadata = { title: 'Returns' };
export default function ReturnsPage() { return <ReturnCasesView />; }
