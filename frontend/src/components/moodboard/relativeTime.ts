/**
 * Compact relative-time formatting for board "last updated" metadata.
 *
 * The unit strings are the copy catalogue's (`moodboard.home.relNow`,
 * `relMin`, `relHr`, `relDay`, `relWeek`, `relMonth`, `relYear`) — the
 * bundle carried those keys for this exact metadata and the home screen's
 * formatter previously hardcoded English instead, which meant a non-English
 * reader saw "3d" wedged between translated words. Returns '' for an
 * unparseable timestamp so the caller renders no metadata at all rather
 * than a fabricated "now".
 */

import type { useAppTranslation } from '../../i18n/useAppTranslation';

// The codebase's established pattern for passing a bound translator into a
// pure formatter (see coown/syndicate/ExecutionList.tsx formatTimeAgo).
export type RelativeTimeT = ReturnType<typeof useAppTranslation>['t'];

export function formatRelativeTime(isoTimestamp: string, t: RelativeTimeT): string {
  const ts = Date.parse(isoTimestamp);
  if (isNaN(ts)) return '';
  const diff = Date.now() - ts;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return t('home.relNow');
  if (minutes < 60) return t('home.relMin', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('home.relHr', { count: hours });
  const days = Math.floor(hours / 24);
  if (days < 7) return t('home.relDay', { count: days });
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return t('home.relWeek', { count: weeks });
  const months = Math.floor(days / 30);
  if (months < 12) return t('home.relMonth', { count: months });
  return t('home.relYear', { count: Math.floor(days / 365) });
}