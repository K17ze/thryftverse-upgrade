'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { useToast } from '@/components/ui/Toast';
import { useSession } from '@/lib/session/SessionProvider';
import { confirmSupportAction, fetchSupportAction, fetchSupportConversation, fetchSupportConversationActions, fetchSupportConversationMessages, rejectSupportAction, requestConversationHandoff, sendSupportConversationMessage } from '@/lib/api/services/support';
import type { SupportMessage } from '@/lib/contracts/support';

function SupportActionCard({ actionId, conversationId }: { actionId: string; conversationId: string }) {
  const qc = useQueryClient(); const { show } = useToast(); const { user } = useSession(); const [busy, setBusy] = useState(false);
  const actionKey = ['support', 'action', user?.id ?? 'guest', actionId] as const;
  const messagesKey = ['support', 'conversation-messages', user?.id ?? 'guest', conversationId] as const;
  const action = useQuery({ queryKey: actionKey, enabled: !!actionId && !!user?.id, queryFn: () => fetchSupportAction(actionId!) });
  const execute = async (accept: boolean) => { setBusy(true); try { if (accept) await confirmSupportAction(actionId); else await rejectSupportAction(actionId); await action.refetch(); await qc.invalidateQueries({ queryKey: messagesKey }); show(accept ? 'Your approval was recorded.' : 'The proposed action was declined.', 'success'); } catch { show('The support action result could not be confirmed. Refresh its status before trying again.', 'error'); } finally { setBusy(false); } };
  if (action.isLoading) return <p role="status" className="mt-2 text-caption">Loading action details…</p>;
  if (action.isError || !action.data?.action) return <p role="alert" className="mt-2 text-caption text-danger-text">Action details are unavailable.</p>;
  const proposal = action.data.action;
  return <section className="mt-3 rounded-md border border-border p-3" aria-label="Support action approval"><p className="text-caption font-medium text-text-primary">{proposal.consequenceSummary}</p><p className="mt-1 text-meta capitalize text-text-muted">{proposal.state.replaceAll('_', ' ')}</p>{proposal.state === 'proposed' ? <div className="mt-3 flex gap-2"><Button variant="primary" size="sm" disabled={busy} onClick={() => void execute(true)}>Approve action</Button><Button variant="outline" size="sm" disabled={busy} onClick={() => void execute(false)}>Decline</Button></div> : null}</section>;
}

export function SupportConversationThread({ conversationId }: { conversationId: string }) {
  const router = useRouter(); const qc = useQueryClient(); const { show } = useToast(); const { user } = useSession();
  const [draft, setDraft] = useState(''); const [busy, setBusy] = useState(false);
  const [additionalMessages, setAdditionalMessages] = useState<SupportMessage[]>([]); const [nextCursor, setNextCursor] = useState<string | null>(null); const [moreAvailable, setMoreAvailable] = useState(false); const [loadingMore, setLoadingMore] = useState(false);
  const conversationKey = ['support', 'conversation', user?.id ?? 'guest', conversationId] as const;
  const messagesKey = ['support', 'conversation-messages', user?.id ?? 'guest', conversationId] as const;
  const actionsKey = ['support', 'conversation-actions', user?.id ?? 'guest', conversationId] as const;
  const conversation = useQuery({ queryKey: conversationKey, enabled: !!user?.id, queryFn: ({ signal }) => fetchSupportConversation(conversationId, signal) });
  const messages = useQuery({ queryKey: messagesKey, enabled: !!user?.id, queryFn: ({ signal }) => fetchSupportConversationMessages(conversationId, 50, undefined, signal) });
  const actions = useQuery({ queryKey: actionsKey, enabled: !!user?.id, queryFn: ({ signal }) => fetchSupportConversationActions(conversationId, signal) });
  useEffect(() => { if (messages.data && additionalMessages.length === 0) { setNextCursor(messages.data.nextCursor); setMoreAvailable(!!messages.data.nextCursor); } }, [messages.data, additionalMessages.length]);
  const send = async () => { const body = draft.trim(); if (!body || busy) return; setBusy(true); try { await sendSupportConversationMessage(conversationId, body); setDraft(''); await Promise.all([qc.invalidateQueries({ queryKey: messagesKey }), qc.invalidateQueries({ queryKey: conversationKey })]); } catch { show('Message was not sent. Your text is still here so you can retry.', 'error'); } finally { setBusy(false); } };
  const handoff = async () => { setBusy(true); try { const result = await requestConversationHandoff(conversationId); await qc.invalidateQueries({ queryKey: conversationKey }); show(`Specialist request ${result.handoff.id} was queued.`, 'success'); } catch { show('A specialist request could not be confirmed. Try again.', 'error'); } finally { setBusy(false); } };
  const loadMore = async () => { const cursor = nextCursor ?? messages.data?.nextCursor; if (!cursor || loadingMore) return; setLoadingMore(true); try { const page = await fetchSupportConversationMessages(conversationId, 50, cursor); setAdditionalMessages((items) => [...items, ...page.messages]); setNextCursor(page.nextCursor); setMoreAvailable(!!page.nextCursor); } catch { show('More conversation history could not be loaded.', 'error'); } finally { setLoadingMore(false); } };
  if (conversation.isLoading || messages.isLoading) return <div role="status" className="p-6 text-body text-text-secondary">Loading conversation…</div>;
  if (conversation.isError || messages.isError || !conversation.data?.conversation || !messages.data) return <div className="p-6"><p role="alert">This conversation could not be loaded.</p><Button variant="outline" size="md" onClick={() => { void conversation.refetch(); void messages.refetch(); }}>Try again</Button></div>;
  const c = conversation.data.conversation;
  return <div className="mx-auto flex h-full max-w-column flex-col">
    <header className="flex items-center gap-2 border-b border-border-subtle px-2 py-2"><IconButton name="back" aria-label="Back to support" onClick={() => router.push('/support')} /><div className="min-w-0 flex-1"><h1 className="truncate text-body font-semibold text-text-primary">{c.title ?? 'Support conversation'}</h1><p className="text-caption capitalize text-text-secondary">{c.ownershipState.replaceAll('_', ' ')}</p></div>{c.ownershipState === 'ai_active' ? <Button variant="outline" size="sm" disabled={busy} onClick={() => void handoff()}>Request a person</Button> : null}</header>
    {actions.data?.length ? <section aria-label="Action approvals" className="space-y-2 border-b border-border-subtle p-4"><h2 className="text-body font-semibold">Actions needing your decision</h2>{actions.data.map((action) => <SupportActionCard key={action.id} actionId={action.id} conversationId={conversationId} />)}</section> : null}
    <ol aria-label="Conversation messages" className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">{moreAvailable ? <li className="list-none text-center"><button type="button" className="min-h-11 text-caption underline" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? 'Loading…' : 'Load more messages'}</button></li> : null}{[...messages.data.messages, ...additionalMessages].map((m) => <li key={m.id} className={`max-w-[85%] rounded-lg border border-border-subtle p-3 ${m.authorRole === 'customer' ? 'ml-auto bg-surface-alt' : 'bg-surface'}`}><p className="text-caption text-text-muted">{m.authorRole.replaceAll('_', ' ')}</p><p className="mt-1 whitespace-pre-wrap text-body text-text-primary">{m.body}</p><time className="mt-2 block text-meta text-text-muted" dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleString('en-GB')}</time></li>)}</ol>
    <form className="border-t border-border-subtle p-3" onSubmit={(e) => { e.preventDefault(); void send(); }}><label htmlFor="support-reply" className="sr-only">Reply to support</label><textarea id="support-reply" rows={3} maxLength={5000} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Write a message…" className="w-full rounded-md border border-border bg-surface p-3 text-body text-text-primary" /><div className="mt-2 flex justify-end"><Button variant="primary" size="md" disabled={!draft.trim() || busy}>{busy ? 'Sending…' : 'Send message'}</Button></div></form>
  </div>;
}
