/**
 * What a message author is called.
 *
 * Four places in the chat surfaces name a message author, and each one spelled the same claim
 * differently: `components/chat/hydrateConversationMessages.ts` said `"System"` for a row the
 * server authored and reached the flat English table for anyone it could not name;
 * `components/chat/ChatMessageItem.tsx` and `components/chat/ChatComposer.tsx` reached the same
 * flat table for the name in a reply preview; `screens/GroupChatScreen.tsx` (the group thread's own
 * surface, retired on 2026-11-27) said `'Member'`; and
 * `hooks/chat/useConversationMessages.ts` fell back to lowercase `"you"`. In twelve of the
 * thirteen languages this app ships, every one of those words was English, sitting inside
 * screens the reader had already chosen a language for.
 *
 * A message author is one claim with one answer per reader: a name the app actually has, or the
 * reader's own word for themself, or their word for the system, or their word for a person the
 * app cannot name. The names come from the record - participant profiles, bot display names, the
 * reader's own account. The identity words come from the catalogue, in `messaging:common`, which
 * every chat surface already binds. Nothing here invents a person: when no name was resolved the
 * line says the app cannot name them, in the reader's language, rather than "Someone" or a role
 * that the record does not support.
 *
 * Reference evidence, from the shipped binaries already extracted in this workspace:
 * `.flagship/oct13-rea/com.ebay.mobile/strings-dump.tsv` holds `member_chat_sender` ("Sender,")
 * and `member_chat_sender_accessibility` ("Sender, %1$s") at lines 9569-9570 - the author of a
 * message is a named entry in the app's string catalogue with the name inserted as a parameter,
 * not a sentence assembled where the row is drawn; `.flagship/oct13-rea/com.depop/strings-dump.tsv`
 * holds the same shape for the state words around it (`message_list_message_deleted` ->
 * "Message deleted" at line 5347, `message_list_swipe_to_read` -> "Read" at 5349).
 *
 * Two limits worth naming:
 * - A name is only ever as good as the lookup that produced it. An empty string is not a name,
 *   and a caller that has no map gets the identity word, not a guess.
 * - `senderLabel` values that were resolved upstream (a username, a bot display name) win over
 *   any identity word. This module names the gaps a record has; it does not overwrite the names
 *   a record has.
 */

/**
 * The resolver asks for a word and gets a word - no interpolation, so it takes the shape every
 * caller here already has: `useAppTranslation('messaging')` in a component, `namespaceT('messaging')`
 * in a hook or a pure module.
 */
export type ChatSenderTranslate = (key: string) => string;

export type ChatSenderFacts = {
  /** The id the record carries for the author. */
  senderId?: string | null;
  /** The reader's own id, when the caller knows it. */
  currentUserId?: string | null;
  /** A label already resolved upstream - a username or a bot display name. */
  knownLabel?: string | null;
  /** Ids this caller can resolve to display names: participant profiles, bot names. */
  names?: ReadonlyMap<string, string> | undefined;
  /** The message model's own answer to who authored the row - resolved by whoever wrote it. */
  sender?: "me" | "other" | "system" | null;
  /** The record says this row was authored by the system, not by a person. */
  isSystem?: boolean | null;
};

/** The ids this app's own records use for the reader and for a system-authored row. */
const SELF_IDS = new Set(["me", "self"]);
const SYSTEM_IDS = new Set(["system", "bot-system"]);

function resolvedName(value: string | null | undefined): string | null {
  const name = value?.trim();
  return name ? name : null;
}

/**
 * The name a message author is shown under. Never empty, never invented: a resolved name when
 * the record has one, otherwise the reader's word for who is speaking.
 */
export function describeChatSenderName(
  t: ChatSenderTranslate,
  facts: ChatSenderFacts | null | undefined,
): string {
  const upstream = resolvedName(facts?.knownLabel);
  if (upstream) return upstream;

  const senderId = facts?.senderId?.trim();

  const fromLookup = senderId ? resolvedName(facts?.names?.get(senderId)) : null;
  if (fromLookup) return fromLookup;

  const currentUserId = facts?.currentUserId?.trim();
  const isSelf =
    facts?.sender === "me" ||
    Boolean(
      senderId &&
        (SELF_IDS.has(senderId) || (currentUserId ? senderId === currentUserId : false)),
    );
  if (isSelf) {
    // The reader is never a stranger in their own conversation. `groups:members.you` and
    // `messaging:sharedMedia.you` already intend this wording for the member list and the shared
    // media grid; both are English-only today, which is one of the gaps this pass closes for the
    // message list by holding the same claim in `messaging:common.you`, in all thirteen.
    return t('messaging:common.you');
  }

  if (
    facts?.sender === "system" ||
    facts?.isSystem === true ||
    (senderId ? SYSTEM_IDS.has(senderId) : false)
  ) {
    // A row the system authored is not a person the app failed to name. The message model already
    // says which kind of row it is (domain/conversation.ts); this only supplies the reader's word
    // for it.
    return t('messaging:common.systemSender');
  }

  // The honest wording for a person the record cannot name. `messaging:common.thryftUser` is the
  // one identity string this app already holds in all thirteen languages.
  return t('messaging:common.thryftUser');
}
