'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CHAT_THEMES, fetchChatTheme, saveChatTheme, type ChatTheme } from '@/lib/api/services/chatPreferences';
import { DATA_MODE } from '@/lib/api/client';
import { useToast } from '@/components/ui/Toast';
import { useSession } from '@/lib/session/SessionProvider';

const colors: Record<ChatTheme, string> = { Default: 'var(--color-background)', Emerald: '#eef8f2', Midnight: '#eef2f8', Sunset: '#fff3ec', Lavender: '#f5f0fb', Cobalt: '#edf4ff' };
export function useChatTheme(conversationId: string) {
  const qc = useQueryClient(); const toast = useToast(); const { user } = useSession();
  const queryKey = ['chat-preferences', user?.id ?? 'guest', conversationId] as const;
  const query = useQuery({ queryKey, enabled: DATA_MODE === 'live' && !!user?.id, queryFn: ({ signal }) => fetchChatTheme(conversationId, signal), staleTime: 30_000 });
  const mutation = useMutation({ mutationFn: (theme: ChatTheme) => saveChatTheme(conversationId, theme), onSuccess: (theme) => { qc.setQueryData(queryKey, theme); toast.show('Chat theme saved', 'success'); }, onError: () => toast.show('Chat theme could not be saved', 'error') });
  return { theme: query.data ?? 'Default', background: colors[query.data ?? 'Default'], change: (theme: ChatTheme) => mutation.mutate(theme), busy: mutation.isPending, error: query.isError };
}

export function ChatThemePicker({ conversationId }: { conversationId: string }) {
  const { theme, change, busy, error } = useChatTheme(conversationId);
  return <section className="border-b border-border-subtle px-4 py-4" aria-label="Conversation theme">
    <label htmlFor="chat-theme" className="block text-body font-medium text-text-primary">Chat theme</label>
    <p className="mt-1 text-caption text-text-secondary">Saved to your account and shared across your devices.</p>
    <select id="chat-theme" value={theme} disabled={busy || error} onChange={(e) => change(e.target.value as ChatTheme)} className="mt-3 min-h-11 w-full rounded-md border border-border bg-surface px-3 text-body text-text-primary">
      {CHAT_THEMES.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
    </select>
    {error ? <p role="status" className="mt-2 text-caption text-text-muted">Theme preferences are unavailable. Try again later.</p> : null}
  </section>;
}
