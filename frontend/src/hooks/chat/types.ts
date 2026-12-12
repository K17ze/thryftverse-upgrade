/**
 * Shared chat controller types and helpers.
 *
 * The canonical `Message` model lives in `domain/conversation.ts` and is the
 * single source of truth for the chat message shape across the app. This
 * module re-exports it so the controller hooks (useConversationMessages,
 * useConversationComposer, etc.) can share the same Message type without
 * circular imports, and provides chat-specific helper functions.
 */

import type { Message } from '../../domain/conversation';
import {
  formatDaySeparator,
  formatTime,
  parseServerDate,
} from '../../utils/dateFormat';

// Re-export the canonical Message as the chat Message type. All consumers
// that import `Message` from `hooks/chat` or `hooks/chat/types` get the
// domain model with `sender: 'me' | 'other' | 'system'` and the canonical
// `type` enum.
export type { Message };
export type { Message as ChatMessage };

/**
 * Map a legacy sender value ('me' | 'them' | 'system') to the canonical
 * sender value ('me' | 'other' | 'system'). Used by any adapter that still
 * receives 'them' from an external source.
 */
export function mapSenderToCanonical(
  sender: 'me' | 'them' | 'system',
): 'me' | 'other' | 'system' {
  return sender === 'them' ? 'other' : sender;
}

export const INITIAL_MESSAGES: Message[] = [];

// Context-aware default quick replies shown when user hasn't configured custom ones
export const DEFAULT_SELLER_QUICK_REPLIES = [
  "Thanks for your interest!",
  "Yes, it's still available.",
  "I can ship within 2 business days.",
  "Any questions about the item?",
];

export const DEFAULT_BUYER_QUICK_REPLIES = [
  "Is this still available?",
  "Can I make an offer?",
  "What's your best price?",
  "Could you share more photos?",
];

export function parseMessageDate(dateStr: string): Date | null {
  const legacyMatch = dateStr.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/,
  );
  const d = legacyMatch
    ? new Date(
        Number(legacyMatch[3]),
        Number(legacyMatch[2]) - 1,
        Number(legacyMatch[1]),
        Number(legacyMatch[4] ?? 12),
        Number(legacyMatch[5] ?? 0),
      )
    : new Date(dateStr);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * The label above one day's messages in a thread, or null when the message has
 * no readable instant — in which case the thread renders no heading rather than
 * a wrong one.
 *
 * The wording belongs to the date authority (`formatDaySeparator`), which
 * answers in the language the reader is using. It used to be written here:
 * hardcoded `"Today"` / `"Yesterday"`, and `toLocaleDateString(undefined, …)`
 * for everything else, which asks the *runtime's* locale and not the reader's —
 * on a Hindi or Korean phone that thread still read English.
 *
 * `parseMessageDate` is kept for the legacy `M/D/YYYY` shape older cached
 * messages carry; anything the backend sends is handled by `parseServerDate`
 * inside the authority first.
 */
export function formatDateSeparator(dateStr: string): string | null {
  const d = parseServerDate(dateStr) ?? parseMessageDate(dateStr);
  if (!d) return null;
  const label = formatDaySeparator(d);
  return label || null;
}

/**
 * A message's own time — `14:30` — or undefined when the value carries no clock.
 *
 * The date-only guard exists because some cached rows carry a bare day, and a
 * time invented from midnight is not that message's time. Formatting belongs to
 * `formatTime`: a fixed 24-hour clock in the reader's locale, instead of
 * `toLocaleTimeString(undefined, …)`, which followed whatever locale the runtime
 * happened to have.
 */
export function formatMessageTime(dateStr?: string): string | undefined {
  if (!dateStr) return undefined;
  const hasExplicitTime = /T\d{2}:\d{2}|\b\d{1,2}:\d{2}\b/.test(dateStr);
  if (!hasExplicitTime) return undefined;
  const d = parseServerDate(dateStr) ?? parseMessageDate(dateStr);
  if (!d) return undefined;
  const time = formatTime(d);
  return time || undefined;
}
