'use client';

/**
 * MessageActionsMenu — desktop / touch context menu for messages.
 * Anchored to click point or gutter button; handles rove-tab focus,
 * quick reactions row with '+' expander to extended reactions set,
 * and context actions (Retry, Reply, Forward, Pin, Save, Edit, Copy, Report, Delete).
 */

import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { EXTENDED_REACTIONS } from '@/lib/hooks/chat-queries';

/** A reactable emoji + the viewer's current state on it. */
export interface MenuReaction {
  emoji: string;
  reactedByMe: boolean;
}

export interface MessageActionsMenuProps {
  anchor: { x: number; y: number };
  /** Quick-react row — reflects reactedByMe so a second tap removes. */
  reactions?: MenuReaction[];
  onReact?: (emoji: string) => void;
  /** Group threads with reactions: "See who reacted" — the keyboard /
   *  screen-reader mirror of the chips' long-press (the native mirrors
   *  its long-press as a named accessibility action; this menu IS the
   *  web's reachable surface for it). */
  onReactionDetails?: () => void;
  /** reactedByMe lookup for the expanded emoji grid (the quick row's own
   *  `reactions` prop only covers the default six). */
  hasReacted?: (emoji: string) => boolean;
  /** Failed outgoing send — the mobile Retry row. */
  onRetry?: () => void;
  onReply?: () => void;
  onForward?: () => void;
  /** Group-admin pin toggle — the label flips on `pinned`; absent for
   *  DMs and non-admins (the backend only permits admin/owner writes). */
  onPin?: () => void;
  pinned?: boolean;
  /** Shared saved state — the label flips to "Unsave" when the viewer
   *  has it saved (mobile's isSaved label grammar). */
  saved?: boolean;
  onSave?: () => void;
  /** Inline translate — live mode only, incoming text messages. Runs the
   *  same TranslationRow flow the in-bubble link drives. */
  onTranslate?: () => void;
  onCopy?: () => void;
  onEdit?: () => void;
  /** Agent invocation — stages the message into the composer behind the
   *  deployed agent's grammar (the mobile spec-16 row); absent when no
   *  agent path exists or the message carries no text. */
  onAskAgent?: () => void;
  onReport?: () => void;
  /** Discard a failed pending send — local only, no server edge. */
  onRemove?: () => void;
  onDeleteForMe?: () => void;
  onDeleteForEveryone?: () => void;
  onClose: () => void;
}

/**
 * Press-and-hold / right-click action menu — the touch + desktop
 * equivalent of the mobile long-press sheet. Renders at the press point,
 * clamped inside the viewport; outside-press and Escape dismiss. A
 * quick-react row heads the menu when the caller supplies it (the mobile
 * MessageContextMenu emoji row — "+" expands to the extended 18-emoji
 * set), then the action grammar in the mobile order: Retry (failed
 * sends), Reply, Forward, Save in chat, Edit, Copy, Report (incoming),
 * Delete for me / Delete for everyone — actions only render for the
 * props the caller wired, so a message kind that can't forward never
 * shows a dead control. Keyboard-operable: focus lands on the first
 * item, arrows rove, Escape or an item pick closes and returns focus to
 * whatever opened the menu — scroll, outside-press and Tab dismissals
 * don't refocus, so closing can't drag the stream back to the trigger.
 */
export function MessageActionsMenu({
  anchor,
  reactions,
  onReact,
  onReactionDetails,
  hasReacted,
  onRetry,
  onReply,
  onForward,
  onPin,
  pinned,
  saved,
  onSave,
  onTranslate,
  onCopy,
  onEdit,
  onAskAgent,
  onReport,
  onRemove,
  onDeleteForMe,
  onDeleteForEveryone,
  onClose,
}: MessageActionsMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  // "+" expander — the mobile EmojiReactionsBar extended set toggle.
  const [moreOpen, setMoreOpen] = useState(false);
  // Focus restore — the element that held focus before the menu opened
  // gets it back on unmount, but only for Escape / item picks. Scroll
  // and outside-press dismissals leave focus alone: focusing the opener
  // while the user scrolls would drag the stream back to the trigger
  // (the same dismiss-vs-interrupt split the overlay menus use).
  const restoreFocus = useRef<Element | null>(null);
  const restoreOnClose = useRef(false);

  if (restoreFocus.current === null && typeof document !== 'undefined') {
    restoreFocus.current = document.activeElement;
  }

  useEffect(() => {
    const onDoc = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        restoreOnClose.current = true;
        onClose();
      }
    };
    const onScroll = () => onClose();
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('touchstart', onDoc);
    document.addEventListener('keydown', onEsc);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('touchstart', onDoc);
      document.removeEventListener('keydown', onEsc);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [onClose]);

  // Focus the first item on open; on unmount, restore the opener's focus
  // only when the dismissal asked for it (Escape / item pick).
  useEffect(() => {
    const el = ref.current;
    const first = el?.querySelector<HTMLElement>(
      '[role="menuitem"], [role="menuitemradio"]',
    );
    first?.focus();
    const prev = restoreFocus.current;
    return () => {
      if (restoreOnClose.current && prev instanceof HTMLElement) prev.focus();
    };
  }, []);

  const focusables = (): HTMLElement[] =>
    Array.from(
      ref.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"], [role="menuitemradio"]',
      ) ?? [],
    );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Tab') {
      // Menu grammar: Tab exits the menu and continues the page sequence —
      // it must not leave an open menu behind (the FeedItemMenu fix).
      // Focus is moved back to the element that opened the menu first so
      // the browser's default tab step (kept — no preventDefault) proceeds
      // from it rather than from a detached menu item.
      const prev = restoreFocus.current;
      onClose();
      if (prev instanceof HTMLElement) prev.focus();
      return;
    }
    if (
      e.key !== 'ArrowDown' &&
      e.key !== 'ArrowUp' &&
      e.key !== 'Home' &&
      e.key !== 'End'
    ) {
      return;
    }
    e.preventDefault();
    const items = focusables();
    if (!items.length) return;
    const at = items.findIndex((el) => el === document.activeElement);
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : e.key === 'ArrowDown'
            ? (at + 1) % items.length
            : (at - 1 + items.length) % items.length;
    items[next]?.focus();
  };

  const item =
    'pressable flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-body text-text-primary hover:bg-surface-alt focus-visible:bg-row-pressed focus-visible:outline-none';
  const pick = (fn?: () => void) => () => {
    // An item pick is a deliberate dismissal — focus returns to the
    // opener, same as Escape.
    restoreOnClose.current = true;
    fn?.();
    onClose();
  };

  const rows = [
    onReactionDetails,
    onRetry,
    onReply,
    onForward,
    onPin,
    onSave,
    onTranslate,
    onEdit,
    onCopy,
    onAskAgent,
    onReport,
    onRemove,
    onDeleteForMe,
    onDeleteForEveryone,
  ].filter(Boolean).length;
  const reactable = Boolean(reactions?.length && onReact);
  const width = reactable ? 232 : 176;
  // Rough height estimate for viewport clamping — reaction row, the
  // expanded emoji grid when open, then items.
  const estHeight =
    8 + (reactable ? 52 : 0) + (reactable && moreOpen ? 124 : 0) + rows * 44;
  const left = Math.max(8, Math.min(anchor.x, window.innerWidth - width - 8));
  const top = Math.max(
    8,
    Math.min(anchor.y, window.innerHeight - estHeight - 8),
  );

  const reactChip = (emoji: string, reactedByMe: boolean) => (
    <button
      key={emoji}
      type="button"
      role="menuitemradio"
      aria-checked={reactedByMe}
      aria-label={`React ${emoji}`}
      onClick={pick(() => onReact?.(emoji))}
      className={`pressable flex h-9 w-9 items-center justify-center rounded-full text-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
        reactedByMe ? 'bg-brand-subtle' : 'hover:bg-surface-alt'
      }`}
    >
      <span aria-hidden>{emoji}</span>
    </button>
  );

  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Message actions"
      onKeyDown={onKeyDown}
      className="fixed z-dropdown overflow-hidden rounded-lg border border-border bg-surface-elevated py-1 shadow-floating"
      style={{ left, top, width }}
    >
      {reactable ? (
        <div className="border-b border-border-subtle px-2 pb-1.5 pt-1">
          <div
            role="group"
            aria-label="React with"
            className="flex items-center justify-between"
          >
            {reactions?.map((r) => reactChip(r.emoji, r.reactedByMe))}
            {/* "+" expander — the mobile EmojiReactionsBar affordance:
                toggles the extended emoji grid without closing the menu. */}
            <button
              type="button"
              role="menuitem"
              aria-expanded={moreOpen}
              aria-label={moreOpen ? 'Fewer reactions' : 'More reactions'}
              onClick={() => setMoreOpen((v) => !v)}
              className={`pressable flex h-9 w-9 items-center justify-center rounded-full text-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                moreOpen
                  ? 'bg-brand-subtle text-brand'
                  : 'text-text-muted hover:bg-surface-alt'
              }`}
            >
              <Icon name={moreOpen ? 'close' : 'plus'} size={18} />
            </button>
          </div>
          {moreOpen ? (
            <div
              role="group"
              aria-label="More reactions"
              className="mt-1.5 flex flex-wrap gap-0.5 border-t border-border-subtle pt-1.5"
            >
              {EXTENDED_REACTIONS.map((emoji) =>
                reactChip(emoji, hasReacted?.(emoji) ?? false),
              )}
            </div>
          ) : null}
        </div>
      ) : null}
      {onReactionDetails ? (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={pick(onReactionDetails)}
        >
          See who reacted
        </button>
      ) : null}
      {onRetry ? (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={pick(onRetry)}
        >
          Retry
        </button>
      ) : null}
      {onReply ? (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={pick(onReply)}
        >
          Reply
        </button>
      ) : null}
      {onForward ? (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={pick(onForward)}
        >
          Forward
        </button>
      ) : null}
      {onPin ? (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={pick(onPin)}
        >
          {pinned ? 'Unpin message' : 'Pin message'}
        </button>
      ) : null}
      {onSave ? (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={pick(onSave)}
        >
          {saved ? 'Unsave' : 'Save in chat'}
        </button>
      ) : null}
      {onTranslate ? (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={pick(onTranslate)}
        >
          Translate
        </button>
      ) : null}
      {onEdit ? (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={pick(onEdit)}
        >
          Edit message
        </button>
      ) : null}
      {onCopy ? (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={pick(onCopy)}
        >
          Copy
        </button>
      ) : null}
      {onAskAgent ? (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={pick(onAskAgent)}
        >
          Ask agent about this
        </button>
      ) : null}
      {onReport ? (
        <button
          type="button"
          role="menuitem"
          className={`${item} text-danger-text`}
          onClick={pick(onReport)}
        >
          Report
        </button>
      ) : null}
      {onRemove ? (
        <button
          type="button"
          role="menuitem"
          className={`${item} text-danger-text`}
          onClick={pick(onRemove)}
        >
          Remove
        </button>
      ) : null}
      {onDeleteForMe ? (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={pick(onDeleteForMe)}
        >
          Delete for me
        </button>
      ) : null}
      {onDeleteForEveryone ? (
        <button
          type="button"
          role="menuitem"
          className={`${item} text-danger-text`}
          onClick={pick(onDeleteForEveryone)}
        >
          Delete for everyone
        </button>
      ) : null}
    </div>
  );
}
