/**
 * useMentionComposer — the owner of @mention suggestions in a group composer.
 *
 * A group thread has more than one reader, so naming the person a message is
 * addressed to is the difference between a message someone acts on and one
 * twelve people have to work out. The candidate list comes from the
 * conversation's own participant profiles — never from a global search — so a
 * stranger cannot be named into a thread they are not in, and the names are
 * resolved through the same resolver the message rows use, in the language the
 * reader chose.
 *
 * The suggestion state is *derived* from the draft and the caret rather than
 * stored: sending a message clears the draft through the setter, which no
 * change handler observes, and an imperative flag would leave the picker open
 * over an empty composer. Derivation cannot go stale.
 */
import { useCallback, useMemo, useState } from 'react';

import {
  type MentionCandidate,
} from '../../components/chat/MentionSuggestionPicker';
import type { Conversation } from '../../domain/conversation';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { describeChatSenderName } from '../../utils/chatSenderName';
import { extractMentionAtCursor } from '../../utils/mentionParser';

export interface UseMentionComposerResult {
  /** Non-null while the caret sits inside a partial @handle. */
  mentionQuery: string | null;
  mentionCandidates: MentionCandidate[];
  /** Member count the picker uses to say when a thread is too small for @all. */
  memberCount: number;
  /** Feed the composer's onChangeText here. */
  handleTextChange: (text: string) => void;
  /** Feed the composer's onSelectionChange here. */
  handleSelectionChange: (start: number, end: number) => void;
  /** Replace the partial token the reader is typing with the chosen handle. */
  handleMentionSelect: (candidate: MentionCandidate | { id: 'all'; displayName: string }) => void;
}

export function useMentionComposer({
  conversation,
  currentUserId,
  value,
  onChangeValue,
  canMentionAll,
  enabled,
  onInsert,
}: {
  conversation: Conversation | undefined;
  currentUserId: string | undefined;
  value: string;
  onChangeValue: (text: string) => void;
  canMentionAll: boolean;
  /** False for a direct message: one reader, nothing to name. */
  enabled: boolean;
  /** Feedback for a chosen name — the picker is a deliberate selection. */
  onInsert?: () => void;
}): UseMentionComposerResult {
  const { t } = useAppTranslation('messaging');
  const [caret, setCaret] = useState(0);

  const mentionCandidates = useMemo<MentionCandidate[]>(() => {
    if (!enabled) return [];
    return (conversation?.participantProfiles ?? [])
      .filter((profile) => profile.id !== currentUserId)
      .map((profile) => ({
        id: profile.id,
        // A member with neither a display name nor a username is named by the
        // shared resolver, in the reader's language, exactly as their messages
        // are named in the thread above.
        displayName: describeChatSenderName(t, {
          senderId: profile.id,
          knownLabel: profile.displayName ?? profile.username ?? null,
        }),
        username: profile.username,
        role: conversation?.memberRoles?.[profile.id],
      }));
  }, [conversation?.memberRoles, conversation?.participantProfiles, currentUserId, enabled, t]);

  const mentionQuery = enabled ? extractMentionAtCursor(value, caret) : null;

  const handleTextChange = useCallback((text: string) => {
    // The caret itself arrives through onSelectionChange; the draft is the
    // half the composer owns.
    onChangeValue(text);
  }, [onChangeValue]);

  const handleSelectionChange = useCallback((start: number, end: number) => {
    // Setting the same number twice is a no-op in React, so caret movement that
    // changes nothing costs nothing.
    setCaret((previous) => (previous === end ? previous : end));
  }, []);

  const handleMentionSelect = useCallback(
    (candidate: MentionCandidate | { id: 'all'; displayName: string }) => {
      const handle =
        candidate.id === 'all'
          ? 'all'
          : (candidate as MentionCandidate).username ?? candidate.displayName;
      const at = value.slice(0, caret).lastIndexOf('@');
      if (at === -1) return;
      const inserted = `@${handle} `;
      onChangeValue(`${value.slice(0, at)}${inserted}${value.slice(caret)}`);
      // Park the caret past the completed handle. The token is followed by a
      // space, so the derivation closes the picker on its own.
      setCaret(at + inserted.length);
      onInsert?.();
    },
    [caret, onInsert, onChangeValue, value],
  );

  return {
    mentionQuery,
    mentionCandidates,
    memberCount: conversation?.participantIds?.length ?? 0,
    handleTextChange,
    handleSelectionChange,
    handleMentionSelect,
  };
}
