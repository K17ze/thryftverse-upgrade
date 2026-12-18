'use client';

import type { Message } from '@/lib/contracts/domain';

interface MessageReactionChipsProps {
  message: Message;
  mine: boolean;
  menuable?: boolean;
  onToggleReaction?: (message: Message, emoji: string) => void;
  /** Group threads only: long-press / right-click on the chips opens the
   *  who-reacted names sheet. The press itself stays the reaction toggle
   *  (existing behavior); in a 1:1 thread no handler is passed and the
   *  chips keep their plain behavior, byte-for-byte. */
  onReactionDetails?: () => void;
}

export function MessageReactionChips({
  message: m,
  mine,
  menuable,
  onToggleReaction,
  onReactionDetails,
}: MessageReactionChipsProps) {
  const reactions = m.reactions ?? [];
  if (reactions.length === 0) return null;

  return (
    <div
      className={`absolute -bottom-2.5 z-[1] flex gap-1 ${
        mine ? 'right-2' : 'left-2'
      }`}
      aria-label={`${reactions.length} reaction${
        reactions.length === 1 ? '' : 's'
      }`}
      // The web's long-press grammar: contextmenu fires on right-click
      // (desktop) and touch long-press (mobile) — the same affordance the
      // row's actions menu uses. Stopped so the chip's own meaning wins
      // over the bubble-level menu; group-only (the caller gates).
      onContextMenu={
        onReactionDetails
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              onReactionDetails();
            }
          : undefined
      }
    >
      {reactions.slice(0, 3).map((r, i) => {
        const count = r.count ?? r.userIds.length;
        const chipCls = `flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 leading-none ${
          r.reactedByMe
            ? 'border-brand bg-brand-subtle'
            : 'border-border-subtle bg-surface-elevated'
        }`;
        const inner = (
          <>
            <span className="text-meta" aria-hidden>
              {r.emoji}
            </span>
            {count > 1 ? (
              <span className="tnum text-meta font-semibold text-text-secondary">
                {count}
              </span>
            ) : null}
          </>
        );
        return onToggleReaction && menuable ? (
          <button
            key={`${r.emoji}-${i}`}
            type="button"
            onClick={() => onToggleReaction(m, r.emoji)}
            aria-pressed={r.reactedByMe === true}
            aria-label={`${r.emoji} reaction${
              count > 1 ? ` — ${count} people` : ''
            }`}
            className={`pressable relative ${chipCls} after:absolute after:-inset-1.5 after:content-['']`}
          >
            {inner}
          </button>
        ) : (
          <span key={`${r.emoji}-${i}`} className={chipCls}>
            {inner}
          </span>
        );
      })}
    </div>
  );
}
