import { fetchJson } from '../http';

export const CHAT_THEMES = ['Default', 'Emerald', 'Midnight', 'Sunset', 'Lavender', 'Cobalt'] as const;
export type ChatTheme = (typeof CHAT_THEMES)[number];
export async function fetchChatTheme(conversationId: string, signal?: AbortSignal): Promise<ChatTheme> {
  const response = await fetchJson<{ ok: boolean; preferences?: { theme?: string } }>(`/chat/conversations/${encodeURIComponent(conversationId)}/preferences`, undefined, { signal });
  if (!response.ok || !CHAT_THEMES.includes(response.preferences?.theme as ChatTheme)) throw new Error('Chat theme could not be confirmed');
  return response.preferences!.theme as ChatTheme;
}
export async function saveChatTheme(conversationId: string, theme: ChatTheme): Promise<ChatTheme> {
  const response = await fetchJson<{ ok: boolean; preferences?: { theme?: string } }>(`/chat/conversations/${encodeURIComponent(conversationId)}/preferences`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme }) }, { maxRetries: 0 });
  if (!response.ok || !CHAT_THEMES.includes(response.preferences?.theme as ChatTheme)) throw new Error('Chat theme could not be confirmed');
  return response.preferences!.theme as ChatTheme;
}
