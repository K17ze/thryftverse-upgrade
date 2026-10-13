'use client';

/**
 * FulfilmentRowMenu — the to-post row's quiet overflow: the two recovery
 * affordances ("Need more time?", "Already dropped off?") behind one
 * kebab, so a labelled-but-unposted job doesn't stack five controls in
 * the trailing cell. Anchored-menu grammar mirrors ConversationRowMenu:
 * role="menu", arrows/Home/End traverse, Escape returns focus to the
 * kebab, Tab continues the page order, outside press closes.
 */

import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import type { FulfilmentJob } from '@/lib/data/fixtures-seller';

interface FulfilmentRowMenuProps {
  job: FulfilmentJob;
  /** Opens the extension sheet — rendered only while offered (the row
   *  suppresses it once a proposal is pending). */
  onExtendDeadline?: (job: FulfilmentJob) => void;
  /** Seller drop-off claim — rendered only while offered (the row
   *  suppresses it once the handoff is asserted). */
  onAssertHandoff?: (job: FulfilmentJob) => void;
  /** The handoff claim rides the same in-flight gate as Mark posted. */
  assertDisabled?: boolean;
}

export function FulfilmentRowMenu({
  job,
  onExtendDeadline,
  onAssertHandoff,
  assertDisabled,
}: FulfilmentRowMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const kebabRef = useRef<HTMLButtonElement | HTMLAnchorElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  /** Set by deliberate dismissal (Escape, item activation); passive
   *  closes (outside press, Tab continuing) leave it false. */
  const restoreFocus = useRef(false);
  /** The measured menu flips above the kebab when it would clear the
   *  viewport bottom — the kebab grammar ConversationRowMenu
   *  established. */
  const [openUp, setOpenUp] = useState(false);

  useEffect(() => {
    if (!open) {
      setOpenUp(false);
      return;
    }
    const el = menuRef.current;
    if (!el) return;
    setOpenUp(el.getBoundingClientRect().bottom > window.innerHeight - 8);
  }, [open]);

  // Close on pointer-down outside. Focus moves into the menu on open and
  // returns to the kebab on deliberate dismissal — activating an item
  // unmounts the focused menuitem, so without the restore it would drop
  // to <body>.
  useEffect(() => {
    if (!open) return;
    restoreFocus.current = false;
    // Captured at open — the cleanup may run after a row-state write
    // detached them.
    const kebab = kebabRef.current;
    const wrap = wrapRef.current;
    const onDoc = (e: MouseEvent) => {
      if (wrap && !wrap.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDoc);
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener('mousedown', onDoc);
      if (!restoreFocus.current) return;
      if (kebab?.isConnected) {
        kebab.focus({ preventScroll: true });
        return;
      }
      // The action may flip the row's state and unmount the kebab itself
      // (e.g. the last remaining recovery affordance) — land on the row's
      // first control instead of dropping to <body>.
      wrap
        ?.closest('li')
        ?.querySelector<HTMLElement>('button:not([disabled]), a[href]')
        ?.focus({ preventScroll: true });
    };
  }, [open]);

  // Menu keyboard grammar — Escape closes and returns focus to the
  // kebab; arrows/Home/End traverse the items; Tab exits the menu and
  // continues the page sequence from the trigger.
  const onMenuKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      restoreFocus.current = true;
      setOpen(false);
      return;
    }
    if (e.key === 'Tab') {
      setOpen(false);
      kebabRef.current?.focus({ preventScroll: true });
      return;
    }
    const items = [
      ...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []),
    ];
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (e.key === 'ArrowDown') next = (idx + 1) % items.length;
    else if (e.key === 'ArrowUp') next = idx <= 0 ? items.length - 1 : idx - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    if (next >= 0) {
      e.preventDefault();
      items[next]?.focus();
    }
  };

  if (!onExtendDeadline && !onAssertHandoff) return null;

  /** Item activation — deliberate close restores focus to the kebab
   *  (or the row's fallback control when the write unmounts it). */
  const activate = (action: () => void) => {
    restoreFocus.current = true;
    setOpen(false);
    action();
  };

  return (
    <span ref={wrapRef} className="relative" onKeyDown={onMenuKeyDown}>
      {/* The 44px target bleeds past the h-9 action row — negative
          margins keep the row compact without shrinking the hit area. */}
      <IconButton
        ref={kebabRef}
        name="more"
        quiet
        size={18}
        aria-label={`More options for ${job.title}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        className="-my-1.5 -mr-1.5"
      />
      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={`Dispatch options for ${job.title}`}
          className={`absolute right-0 z-elevated w-48 overflow-hidden rounded-lg border border-border bg-surface py-1 shadow-floating ${
            openUp ? 'bottom-full mb-1' : 'top-full mt-1'
          }`}
        >
          {onExtendDeadline ? (
            <MenuItem
              icon="clock"
              label="Need more time?"
              onClick={() => activate(() => onExtendDeadline(job))}
            />
          ) : null}
          {onAssertHandoff ? (
            <MenuItem
              icon="box"
              label="Already dropped off?"
              disabled={assertDisabled}
              onClick={() => activate(() => onAssertHandoff(job))}
            />
          ) : null}
        </div>
      ) : null}
    </span>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  disabled,
}: {
  icon: React.ComponentProps<typeof Icon>['name'];
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className="pressable flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-body text-text-primary hover:bg-surface-alt focus:bg-row-pressed disabled:opacity-50"
    >
      <Icon name={icon} size={16} className="text-text-muted" />
      {label}
    </button>
  );
}
