'use client';

/**
 * MessageReactionsSheet — who reacted to a message, the group-chat half
 * of the reaction chips (web port of native MessageReactionsSheet,
 * commit 776c819c).
 *
 * In a 1:1 thread the reactor is always the counterparty, so a names
 * sheet would be ceremony; this surface exists only where "who" is
 * informative — the caller gates the trigger on the thread being a
 * group. The reactor set is `userIds` on each reaction (the server's row
 * set, kept current by the realtime handler — userIds is the source of
 * truth, not a derived count); the names resolve from the conversation's
 * own member map via reactorRosterFor — never a fetch, so there is no
 * loading state to invent. An unnameable reactor gets the family's
 * honest identity word and is still enumerated, so the count never
 * claims more people than are named. No user ids are rendered.
 */

import { Sheet } from '@/components/ui/Sheet';
import type { Conversation, MessageReaction } from '@/lib/contracts/domain';
import {
  reactorRosterFor,
  reactorRowAriaLabel,
} from './bubble/reactionRoster';

interface MessageReactionsSheetProps {
  open: boolean;
  onClose: () => void;
  /** The message's reactions — userIds are the reactor set named here. */
  reactions: MessageReaction[];
  /** The conversation whose member map resolves the names. */
  conversation: Conversation;
  viewerId?: string | null;
}

export function MessageReactionsSheet({
  open,
  onClose,
  reactions,
  conversation,
  viewerId,
}: MessageReactionsSheetProps) {
  const rows = reactorRosterFor(reactions, {
    viewerId,
    profiles: conversation.participantProfiles,
  });

  return (
    <Sheet open={open} onClose={onClose} title="Reactions" maxWidth={480}>
      {/* The host opens this only while the resolved message carries
          reactions — a message that loses them closes the sheet instead
          of rendering an empty one. */}
      <ul className="divide-y divide-border-subtle px-5 py-1">
        {rows.map((row) => (
          <li key={row.emoji} aria-label={reactorRowAriaLabel(row)} className="py-3">
            <div className="flex items-center gap-2">
              <span className="text-body" aria-hidden>
                {row.emoji}
              </span>
              {row.count > 1 ? (
                <span className="tnum text-meta text-text-muted">{row.count}</span>
              ) : null}
            </div>
            <p className="mt-1 text-body text-text-secondary">
              {row.names.join(', ')}
            </p>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}