'use client';

/**
 * ReminderToggle — the persisted "Remind me" control behind the schedule
 * and the Coming up rail. One grammar for both placements: set state reads
 * as set (brand-subtle fill + check), not set is a thin outline — fill is
 * reserved for the applied token. The
 * flag persists through the liveReminders store; live mode also patches
 * the session cache. Toast copy lives here so every placement agrees.
 */

import type { LiveSession } from '@/lib/data/fixtures-media';
import { userById } from '@/lib/data/fixtures';
import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/Toast';
import { DATA_MODE } from '@/lib/api/client';
import { useLiveReminders } from './liveReminders';

interface ReminderToggleProps {
  session: LiveSession;
  /** Rail cards run compact; timeline rows use the same geometry. */
  className?: string;
  /** Scrim palette for the media-overlay placement (viewer stage) —
   *  same grammar as IconButton's onMedia. */
  onMedia?: boolean;
}

export function ReminderToggle({ session, className = '', onMedia = false }: ReminderToggleProps) {
  const { show } = useToast();
  const { reminded, toggle } = useLiveReminders();
  const isReminded = reminded.has(session.id) || session.reminderSet === true;

  return (
    <button
      type="button"
      onClick={() => {
        const willRemind = toggle(session, () =>
          show("Couldn't update the reminder — try again", 'error'),
        );
        // Mode-honest copy — live mode posts a real reminder through the
        // service; fixture mode only keeps the flag on this surface. The
        // host name resolves from the room's own projection first (live
        // rows carry no fixture user to look up).
        const host =
          session.sellerName || userById(session.sellerId)?.username || 'the show';
        show(
          willRemind
            ? DATA_MODE === 'live'
              ? `We'll remind you when ${host} goes live`
              : 'Reminder saved — it stays marked here until the show starts'
            : 'Reminder removed',
          'info',
        );
      }}
      aria-pressed={isReminded}
      className={`pressable inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-3.5 text-caption font-semibold ${
        onMedia
          ? isReminded
            ? 'bg-scrim-text-primary/15 text-scrim-text-primary'
            : 'border border-scrim-text-primary/25 bg-transparent text-scrim-text-primary hover:border-scrim-text-secondary'
          : isReminded
            ? 'bg-brand-subtle text-text-primary'
            : 'border border-border bg-transparent text-text-primary hover:border-text-muted'
      } ${className ?? ''}`}
    >
      <Icon name={isReminded ? 'check' : 'notifications'} size={14} filled={isReminded} />
      {isReminded ? 'Reminder set' : 'Remind me'}
    </button>
  );
}
