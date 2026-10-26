import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { resolvePoolForRoute } from '@/lib/api/server';
import { PoolDetailView } from '@/components/pools/PoolDetailView';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const resolution = await resolvePoolForRoute(id);
  if (resolution.status !== 'resolved') return { title: 'Pool' };
  const pool = resolution.value;
  return {
    title: pool.name,
    description: `${pool.name} — a group-buy pool targeting ${pool.unitsTarget} units, ${pool.members.length}/${pool.memberCap} members.`,
  };
}

export default async function PoolDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const resolution = await resolvePoolForRoute(id);
  // 'unresolvable' renders the client view, which keeps its own miss
  // handling (fixture-mode session pools live in the client store).
  if (resolution.status === 'missing') notFound();
  return <PoolDetailView id={id} />;
}
