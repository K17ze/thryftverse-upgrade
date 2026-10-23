'use client';

/**
 * SuggestedRepliesBar — port of the mobile SuggestedRepliesBar: a
 * horizontal row of pill-shaped agent-suggested replies above the
 * composer input. Tapping a pill fills the composer — it never sends.
 * A trailing close dismisses the bar for the conversation session
 * (native ChatScreen grammar); it reappears on the next conversation.
 * Renders nothing when there are no suggestions.
 */

import { Icon, type AppIconName } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import type {
  SuggestedReply,
  SuggestedReplyType,
} from '@/lib/api/services/conversationAgents';

const ICON_BY_TYPE: Record<SuggestedReplyType, AppIconName> = {
  question: 'help',
  answer: 'chat',
  offer: 'offer',
  info: 'info',
};

interface SuggestedRepliesBarProps {
  suggestions: SuggestedReply[];
  onSelect: (reply: SuggestedReply) => void;
  onDismiss: () => void;
  /** Name of the deployed agent suggesting — rides the group label. */
  agentName?: string;
}

export function SuggestedRepliesBar({
  suggestions,
  onSelect,
  onDismiss,
  agentName,
}: SuggestedRepliesBarProps) {
  if (suggestions.length === 0) return null;

  return (
    <div className="flex items-center gap-1 px-3 pb-1.5 pt-1 md:px-4">
      <div
        role="group"
        aria-label={
          agentName
            ? `Suggested replies from ${agentName}`
            : 'Suggested replies'
        }
        className="flex min-w-0 flex-1 gap-2 overflow-x-auto py-0.5"
      >
        {suggestions.map((reply, index) => (
          <button
            key={`${reply.text}-${index}`}
            type="button"
            onClick={() => onSelect(reply)}
            aria-label={`Use suggested reply: ${reply.text} — fills the composer, nothing sends until you send it`}
            className="pressable flex min-h-6 shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1"
          >
            <Icon
              name={ICON_BY_TYPE[reply.type] ?? 'chat'}
              size={12}
              className="shrink-0 text-text-muted"
            />
            <span className="max-w-[220px] truncate text-meta text-text-primary">
              {reply.text}
            </span>
          </button>
        ))}
      </div>
      <IconButton
        name="close"
        size={14}
        aria-label="Dismiss suggested replies"
        className="-my-1 shrink-0"
        onClick={onDismiss}
      />
    </div>
  );
}
