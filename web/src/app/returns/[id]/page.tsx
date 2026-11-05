import type { Metadata } from 'next';
import { ReturnCaseDetailView } from '@/components/orders/ReturnCaseDetailView';
export const metadata: Metadata = { title: 'Return case' };
export default async function ReturnCasePage({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <ReturnCaseDetailView caseId={id} />; }
