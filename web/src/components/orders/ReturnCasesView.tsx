'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/lib/session/SessionProvider';
import * as commerce from '@/lib/api/services/commerce';
import { DATA_MODE } from '@/lib/api/client';

export function ReturnCasesView() {
  const { user, isGuest } = useSession(); const [role, setRole] = useState<'buyer' | 'seller' | 'all'>('all'); const [offset, setOffset] = useState(0);
  const query = useQuery({ queryKey: ['return-cases', user?.id, role, offset], enabled: DATA_MODE === 'live' && !isGuest, queryFn: ({ signal }) => commerce.fetchMyReturnCases({ role: role === 'all' ? undefined : role, limit: 30, offset }, signal) });
  return <div className="mx-auto max-w-column px-4 pb-12 sm:px-6">
    <h1 className="text-screen-title text-text-primary">Returns</h1>
    <p className="mt-1 text-caption text-text-secondary">Your buyer requests and seller return cases, with direct links to each case.</p>
    {DATA_MODE !== 'live' ? <p className="mt-5 text-body text-text-secondary">Returns inventory is available when signed in to a live account.</p> : isGuest ? <p className="mt-5 text-body text-text-secondary">Sign in to view your returns.</p> : null}
    <div className="mt-5 flex gap-2" role="group" aria-label="Filter returns"><button className="min-h-11 px-3 underline" aria-pressed={role === 'all'} onClick={() => { setRole('all'); setOffset(0); }}>All</button><button className="min-h-11 px-3 underline" aria-pressed={role === 'buyer'} onClick={() => { setRole('buyer'); setOffset(0); }}>As buyer</button><button className="min-h-11 px-3 underline" aria-pressed={role === 'seller'} onClick={() => { setRole('seller'); setOffset(0); }}>As seller</button></div>
    {query.isLoading ? <p role="status" className="mt-4">Loading returns…</p> : null}{query.isError ? <div role="alert" className="mt-4">Returns could not be loaded. <button className="underline" onClick={() => void query.refetch()}>Try again</button></div> : null}
    <ul className="mt-2 divide-y divide-border-subtle">{(query.data?.items ?? []).map((item) => <li key={item.id} className="py-4"><Link href={`/returns/${encodeURIComponent(item.id)}`} className="block"><span className="flex items-start justify-between gap-3"><span className="font-medium text-text-primary">{item.listContext.itemTitle ?? `Order ${item.orderId}`}</span><span className="shrink-0 text-meta capitalize text-text-secondary">{item.status.replaceAll('_', ' ')}</span></span><span className="mt-1 block text-caption text-text-secondary">{item.reasonLabel} · {item.listContext.awaiting ? `Waiting on ${item.listContext.awaiting}` : 'No response pending'}</span></Link></li>)}</ul>
    {query.data?.items.length === 0 ? <p className="mt-5 text-body text-text-secondary">No return cases found.</p> : null}
    {query.data?.hasMore ? <button type="button" className="mt-4 min-h-11 text-body font-medium text-commerce-trust underline" onClick={() => setOffset(query.data?.nextOffset ?? offset + 30)}>Load more returns</button> : null}
  </div>;
}
