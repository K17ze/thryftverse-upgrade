import { fetchJson } from '../lib/apiClient';
import {
  CHAT_CANVAS_THEMES,
  CHAT_THEME_CANVAS_COLORS,
} from '../constants/colors';

// The choices a conversation can carry. The selectable set and its colours come
// from constants/colors.ts, so the wire contract and the palette cannot drift
// apart; 'Default' means "no canvas tint, use the app surface".
export const CHAT_THEMES = ['Default', ...CHAT_CANVAS_THEMES] as const;
export type ChatTheme = (typeof CHAT_THEMES)[number];
export type ChatPreferences = { theme: ChatTheme };

function readPreferences(response: { ok: boolean; preferences?: ChatPreferences }): ChatPreferences {
  if (!response.ok || !response.preferences || !CHAT_THEMES.includes(response.preferences.theme)) {
    throw new Error('Chat preferences could not be confirmed.');
  }
  return response.preferences;
}

export async function fetchChatPreferences(conversationId: string, signal?: AbortSignal) {
  return readPreferences(await fetchJson<{ ok: boolean; preferences: ChatPreferences }>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/preferences`, { signal },
  ));
}

export async function saveChatTheme(conversationId: string, theme: ChatTheme) {
  return readPreferences(await fetchJson<{ ok: boolean; preferences: ChatPreferences }>(
    `/chat/conversations/${encodeURIComponent(conversationId)}/preferences`,
    { method: 'PUT', body: JSON.stringify({ theme }) },
    { maxRetries: 0 },
  ));
}

export function chatThemeBackground(theme: ChatTheme | undefined, isDark: boolean, fallback: string) {
  return !theme || theme === 'Default' ? fallback : CHAT_THEME_CANVAS_COLORS[theme][isDark ? 'dark' : 'light'];
}
