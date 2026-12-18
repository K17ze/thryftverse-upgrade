/**
 * reactionRoster — the who-reacted name resolution (web port of the
 * native MessageReactionsSheet's row mapping, commit 776c819c).
 *
 * Pure module: the sheet (tsx) renders these rows, and the parity suite
 * exercises the mapping behaviorally. Three honesty rules, the native's:
 *
 *  - Names come from the conversation's OWN record (participant
 *    profiles) — never a fetch, so there is no loading state to invent.
 *  - A reactor the record cannot name gets the family's honest identity
 *    word ('Member' — the same fallback senderLabelFor uses), never a
 *    fabricated one, and is still enumerated: the count is the reactor
 *    set's length, so the sheet never claims more people than it names.
 *  - No user ids appear in any output — the roster is names only.
 */

import type { ConversationParticipant, MessageReaction } from '@/lib/contracts/domain';

export interface ReactionRosterRow {
  emoji: string;
  /** The number of enumerated names — the displayed count. Never the
   *  wire's `count` when the two could disagree: an unnameable reactor
   *  still counts as a person, a phantom count does not. */
  count: number;
  names: string[];
}

/** The reader is never a stranger in their own reaction list — "You"
 *  first (the family's self word), then the record's name, then the
 *  honest identity word for a person it cannot name. */
const SELF_WORD = 'You';
const UNNAMEABLE_WORD = 'Member';

export function reactorRosterFor(
  reactions: readonly MessageReaction[] | null | undefined,
  options: {
    viewerId?: string | null;
    /** sender-id → profile — the conversation's own member map. */
    profiles?: readonly ConversationParticipant[] | null;
  },
): ReactionRosterRow[] {
  if (!reactions?.length) return [];
  const { viewerId, profiles } = options;
  return reactions.map((reaction) => {
    const names = (reaction.userIds ?? []).map((userId) => {
      if (viewerId != null && userId === viewerId) return SELF_WORD;
      const profile = profiles?.find((p) => p.id === userId);
      const name = profile?.displayName ?? profile?.username;
      return name && name.trim() ? name : UNNAMEABLE_WORD;
    });
    return {
      emoji: reaction.emoji,
      // The enumerated set is the truth: the row never claims more
      // people than the names it lists.
      count: names.length,
      names,
    };
  });
}

/** The row's screen-reader sentence — "{{names}} reacted with
 *  {{emoji}}" (the native's reactorsA11y grammar). */
export function reactorRowAriaLabel(row: ReactionRosterRow): string {
  return `${row.names.join(', ')} reacted with ${row.emoji}`;
}