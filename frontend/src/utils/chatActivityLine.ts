/**
 * The one reading of what a conversation is doing right now.
 *
 * A chat header is allowed to state one thing under the title: who is composing at this
 * moment, how many people are in the room, or what the system last saw of the other person.
 * domain/chatHeaderSignal.ts already models that as a typed claim, and
 * components/chat/ChatTopBar.tsx already refuses to fill the line in when nothing is passed.
 * What was missing is the wording. Three surfaces composed the claim themselves:
 *
 *   text: 'typing…'                                  hooks/chat/useChatHeaderData.ts:200
 *   `${count} members`                               hooks/chat/useChatHeaderData.ts:204
 *   `${a} is typing…` / `${a} and ${b} are…` /      screens/GroupChatScreen.tsx:336-338
 *   `${n} people are typing…`
 *   `${memberCount} members`                         screens/GroupChatScreen.tsx:773
 *   'typing...' inside the row's spoken label        components/chat/InboxConversationRow.tsx:199
 *
 * (The `screens/GroupChatScreen.tsx` rows above were the group thread's own surface. That surface
 * was retired on 2026-11-27 and a group thread is opened on `screens/ChatScreen.tsx`, which reads
 * this owner through `hooks/chat/useChatHeaderData.ts`. The line numbers are kept as the record of
 * what was there when this owner was written.)
 *
 * Five hand-built English sentences for three claims the catalogue already holds in thirteen
 * languages (`messaging:conversation.typing`, `.typingIndicator`, `.onlineNow`, and the member
 * count as the plural family `groups:members.totalCount` - authored, parameterised, present in
 * en/es/fr/de/ar/hi/zh/pt/ja/ru/tr/ko/id). A sentence assembled by string concatenation cannot
 * be translated at all: the word order, the verb number and the article live in the sentence,
 * not in the fragments. So for twelve of the thirteen languages this line was English no matter
 * what the reader had chosen.
 *
 * The reference agrees with putting the wording in the resources. Verified against
 * eBay's shipped chat binary (`.flagship/oct13-rea/com.ebay.mobile/base.apk`, evidence
 * `ev_26a6bb67f86c5f92c4939394e11097a7bf27998067dac50110dd109dba80a19d`):
 * `com.ebay.mobile.memberchat.shared.data.Signal` is a two-component data class -
 * `getLabel(): java.lang.String` and `getType(): SignalType` - and `SignalType` has exactly
 * one value, `REPEAT_BUYER`. A signal there is one authored label plus a tag saying what kind
 * of claim it is; the label is composed upstream out of the app's own string resources
 * (10,650 names, one value each, language selected by the resource configuration -
 * `.flagship/w200/arsc-shape.txt`), never stitched together where it is drawn. Same shape as
 * `utils/sellerStanding.ts`, which owns which review facts imply which catalogue sentence for
 * the `standing` kind. This owns the other three.
 *
 * Two deliberate limits, both stated rather than hidden:
 *
 * - **Typing names one participant, or none.** `{{name}} is typing…` is a sentence every
 *   language has. Naming two people is a *different* sentence in most of them (Arabic has a
 *   dual verb form; Japanese marks each name), and a three-or-more form is a count sentence,
 *   which is exactly what src/__tests__/pluralFormCompleteness.test.ts exists to police.
 *   Rather than invent plural data in thirteen grammars, a group with two or more typers says
 *   "Typing…" in the reader's language. That is what iMessage and WhatsApp show for a room;
 *   what it no longer does is name people the header cannot reliably name.
 * - **An unresolved name is not a name.** GroupChatScreen filled an unresolvable participant
 *   with the literal `'Someone'`. §11: presence and identity are not to be fabricated. When the
 *   app cannot resolve a display name, it says that someone is typing, not who.
 *
 * Counts are handed to the catalogue as numbers, never pre-formatted strings, so i18next picks
 * the form the reader's grammar asks for - the same rule `utils/sellerStanding.ts:38-42` states.
 * Fail-closed throughout (§11): a claim the record does not support returns null, and a null
 * signal draws nothing.
 */

import type { ChatHeaderSignal } from '../domain/chatHeaderSignal';
import { formatRelativeTime } from './dateFormat';

/** The surface's translate function. Keys are addressed across namespaces, as elsewhere. */
export type ChatActivityTranslate = (key: string, options?: Record<string, unknown>) => string;

export type ChatActivityFacts =
  | {
      /** Someone in this conversation is composing now. `names` holds only display names the
       *  caller has actually resolved; an empty list means the app knows typing is happening
       *  but cannot say by whom. */
      kind: 'typing';
      names?: readonly string[] | undefined;
    }
  | {
      /** A group conversation and how many people are in it. */
      kind: 'members';
      count: number | null | undefined;
    }
  | {
      /** A DM peer: online now, or last seen at this instant, or nothing the backend says. */
      kind: 'presence';
      isOnline: boolean | null | undefined;
      lastSeenAt?: string | number | Date | null | undefined;
    };

const resolvedNames = (names: readonly string[] | undefined): string[] =>
  (names ?? [])
    .map((name) => (typeof name === 'string' ? name.trim() : ''))
    .filter((name) => name.length > 0);

/**
 * The conversation's live line, worded by the catalogue in the language the reader is reading,
 * or null when the system cannot truthfully state any of the three claims - in which case the
 * header draws nothing, which is what ChatTopBar already asks for.
 */
export function describeChatActivityLine(
  t: ChatActivityTranslate,
  facts: ChatActivityFacts | null | undefined,
): ChatHeaderSignal | null {
  if (!facts) return null;

  if (facts.kind === 'typing') {
    const names = resolvedNames(facts.names);
    // One name the system resolved: name them. Two or more, or none: the unnamed indicator,
    // which is a sentence every catalogue already carries.
    if (names.length === 1) {
      return { kind: 'typing', text: t('messaging:conversation.typing', { name: names[0] }) };
    }
    return { kind: 'typing', text: t('messaging:conversation.typingIndicator') };
  }

  if (facts.kind === 'members') {
    const count = typeof facts.count === 'number' && Number.isFinite(facts.count) ? Math.floor(facts.count) : 0;
    // A room with no members in it is not a conversation, it is an incomplete read - and
    // "0 members" under a group title is a number the record does not support (§11).
    if (count <= 0) return null;
    // Not `messaging:conversation.memberCount` - that one is a single string,
    // `{{count}} members`, which says "1 members" in English and says عضو واحد badly in
    // Arabic. `groups:members.totalCount` is the plural family the group members screen
    // already renders from (screens/GroupMembersScreen.tsx:91), authored per grammar:
    // _one/_other for en/es/fr/de/pt/hi/tr, _one/_two/_few/_many/_other for ar,
    // _one/_few/_many/_other for ru, and a single _other for zh/ja/ko/id, which is what
    // those grammars ask for (src/__tests__/pluralFormCompleteness.test.ts). The count is
    // passed as a number so the reader's grammar picks the form, not this file.
    return { kind: 'members', text: t('groups:members.totalCount', { count }) };
  }

  if (facts.kind === 'presence') {
    if (facts.isOnline === true) {
      return { kind: 'presence', text: t('messaging:conversation.onlineNow') };
    }
    const lastSeenAt = facts.lastSeenAt;
    if (lastSeenAt == null) return null;
    // The relative phrase itself comes from Intl.RelativeTimeFormat in the reader's locale
    // (utils/dateFormat.ts); the catalogue owns the words around it, in the order that
    // language puts them.
    return {
      kind: 'presence',
      text: t('messaging:conversation.lastActive', { time: formatRelativeTime(lastSeenAt) }),
    };
  }

  return null;
}
