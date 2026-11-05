import type { Metadata } from 'next';
import { SupportConversationThread } from '@/components/support/SupportConversationThread';

export const metadata: Metadata = { title: 'Support conversation' };

export default async function SupportConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <main className="h-[calc(100dvh-4rem)] min-h-[32rem]"><SupportConversationThread conversationId={id} /></main>;
}
