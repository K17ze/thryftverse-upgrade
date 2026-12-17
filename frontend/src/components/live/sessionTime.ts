/**
 * sessionTime — the live department's one scheduled-time grammar.
 *
 * Extracted from the home directory's row formatter so the upcoming rows and
 * the viewer's scheduled screen state a scheduled start the same way: one
 * relative line carrying the absolute time, the same four states (starting
 * soon / minutes / hours / days). The copy resolves through the
 * `liveShopping` namespace — the keys the directory's rows already ship —
 * so a scheduled show reads identically wherever it appears.
 */

import type { LiveStreamTranslate } from '../livestream/livestreamUtils';

/** Format a scheduled start as a relative countdown + absolute time.
 *  `nowMs` is injectable for tests; it defaults to the device clock. An
 *  unparseable timestamp yields '' — the caller renders no time claim
 *  rather than a fabricated one. */
export function formatScheduledCountdown(
  iso: string,
  t: LiveStreamTranslate,
  nowMs: number = Date.now(),
): string {
  const date = new Date(iso);
  const target = date.getTime();
  if (!Number.isFinite(target)) return '';
  const diffMs = target - nowMs;
  const diffMin = Math.round(diffMs / 60_000);
  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (diffMin <= 0) return t('upcoming.startingSoon');
  if (diffMin < 60) return t('scheduled.inMinutes', { minutes: diffMin, time: timeStr });
  const diffHr = Math.floor(diffMin / 60);
  const remMin = diffMin % 60;
  if (diffHr < 24) return t('scheduled.inHours', { hours: diffHr, minutes: remMin, time: timeStr });
  const dayStr = date.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  return t('scheduled.inDays', { day: dayStr, time: timeStr });
}