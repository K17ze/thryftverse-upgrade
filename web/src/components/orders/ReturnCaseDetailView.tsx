'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useSession } from '@/lib/session/SessionProvider';
import { useOrderActions } from '@/lib/hooks/queries';
import type { ReturnCaseTransition } from '@/lib/data/fixtures-commerce';
import * as commerce from '@/lib/api/services/commerce';
import { ReturnCaseCard } from './ReturnCaseCard';

function ReturnCaseActionsPanel({ caseId, orderId, isBuyer, returnCase }: { caseId: string; orderId: string; isBuyer: boolean; returnCase: NonNullable<Awaited<ReturnType<typeof commerce.fetchReturnCaseById>>> }) {
  const actions = useOrderActions(orderId); const qc = useQueryClient(); const { show } = useToast();
  const act = async (action: ReturnCaseTransition) => { try { await actions.returnCaseAction(action, caseId); await qc.invalidateQueries({ queryKey: ['return-case-by-id', caseId] }); show('Return case updated from the server.', 'success'); } catch { show('The return action was not confirmed. Refresh the case status.', 'error'); } };
  const stepIn = async () => { try { await actions.stepIn(caseId); await qc.invalidateQueries({ queryKey: ['return-case-by-id', caseId] }); show('Step-in request confirmed.', 'success'); } catch { show('Step-in could not be confirmed. Check eligibility and try again.', 'error'); } };
  return <ReturnCaseCard returnCase={returnCase} isBuyer={isBuyer} onAction={(action) => void act(action)} onStepIn={() => void stepIn()} />;
}

export function ReturnCaseDetailView({ caseId }: { caseId: string }) {
  const router = useRouter(); const { user, isGuest } = useSession();
  const returnQuery = useQuery({ queryKey: ['return-case-by-id', caseId], enabled: !isGuest, queryFn: ({ signal }) => commerce.fetchReturnCaseById(caseId, signal) });
  const orderQuery = useQuery({ queryKey: ['return-case-order', returnQuery.data?.orderId], enabled: !!returnQuery.data?.orderId, queryFn: ({ signal }) => commerce.fetchOrderById(returnQuery.data!.orderId, signal) });
  if (returnQuery.isLoading || orderQuery.isLoading) return <p role="status" className="p-5">Loading return case…</p>;
  if (isGuest) return <p className="p-5">Sign in to view this return case.</p>;
  if (returnQuery.isError || !returnQuery.data || orderQuery.isError || !orderQuery.data) return <div className="p-5"><p role="alert">Return case could not be loaded.</p><Button variant="outline" size="md" onClick={() => { void returnQuery.refetch(); void orderQuery.refetch(); }}>Try again</Button></div>;
  const order = orderQuery.data;
  const isBuyer = order.buyerId === user?.id;
  const isSeller = order.sellerId === user?.id;
  if (!isBuyer && !isSeller) return <p role="alert" className="p-5">You do not have access to this return case.</p>;
  return <main className="mx-auto max-w-column px-4 pb-12 sm:px-6"><header className="mb-5 flex items-center gap-3"><button type="button" className="min-h-11 underline" onClick={() => router.push('/returns')}>Returns</button><h1 className="text-screen-title">Return case</h1></header><ReturnCaseActionsPanel caseId={caseId} orderId={order.id} isBuyer={isBuyer} returnCase={returnQuery.data} /></main>;
}
