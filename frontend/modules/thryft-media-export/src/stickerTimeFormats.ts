/**
 * Sticker time text — the two strings the timer stickers show.
 *
 * A poll badge says how long it stays open (`4h`, `30m`, `45s`). A countdown
 * says what is left (`2d 4h 11m`, or `07:23:05` inside a day). Both strings are
 * produced in three places today: the composer computes them inline
 * (`VoteLayerContent.tsx:14-20`, `CountdownLayerContent.tsx:19-29`), the
 * published render computes them again
 * (`backend/api/src/lib/media/compositionRenderer.ts:1813` via `formatTimerLabel`
 * at :1633-1638 and the countdown case at :1861-1869), and an exported frame has
 * to show one of them too. Three copies of one rule is how a saved draft ends up
 * reading `30m` while the published frame reads `30m 04s`.
 *
 * These are that rule once. `VoteLayerContent.tsx` and
 * `CountdownLayerContent.tsx` call them, the card renderer calls them, and
 * `stickerCardParity.test.ts` compares them against the server's own source text,
 * which is the same arrangement `textTypography.ts` uses for metrics: the value is
 * stated in one place and everything else refers to it.
 *
 * A countdown is a snapshot, not a clock. The preview ticks; an export and a
 * published frame bake the interval that remained at the moment they were made
 * (`compositionRenderer.ts:1859-1862` says so out loud). So the caller supplies
 * the instant, and nothing here reads a clock of its own.
 */

/**
 * A poll's open-time badge. Rounds to whole seconds, then states the largest
 * whole unit: hours, else minutes, else seconds. A duration under a second
 * renders as `0s` rather than an empty badge.
 *
 * Matches `VoteLayerContent.tsx:15-20` and `compositionRenderer.ts:1633-1638`,
 * which agree with each other today; this is the place they now agree from.
 */
export function formatTimerLabel(timerMs: number): string {
  const seconds = Math.round(timerMs / 1000);
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)}h`;
  if (seconds >= 60) return `${Math.floor(seconds / 60)}m`;
  return `${seconds}s`;
}

/**
 * How many milliseconds remain until an ISO instant, from a caller-supplied
 * instant. An unreadable instant is zero - a countdown with no end shows a
 * finished countdown, which is what the published render draws
 * (`compositionRenderer.ts:1861-1862`).
 */
export function remainingUntilMs(endDateTime: string, nowMs: number): number {
  const end = new Date(endDateTime).getTime();
  if (!Number.isFinite(end)) return 0;
  return Math.max(0, end - nowMs);
}

/**
 * What is left, as the sticker states it: `Xd Yh Zm` once a day is gone, and
 * zero-padded `HH:MM:SS` inside one. Seconds are dropped for the multi-day form
 * and kept for the sub-day form, which is the asymmetry both
 * `CountdownLayerContent.tsx:27-29` and `compositionRenderer.ts:1867-1869`
 * already have; a caller that wanted a different rule would have to change both.
 */
export function formatCountdownRemaining(remainingMs: number): string {
  const remaining = Math.max(0, Math.floor(remainingMs));
  const hours = Math.floor(remaining / 3600000);
  const mins = Math.floor((remaining % 3600000) / 60000);
  const secs = Math.floor((remaining % 60000) / 1000);
  const days = Math.floor(hours / 24);
  const timeStr = days > 0
    ? `${days}d ${hours % 24}h ${mins}m`
    : `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return timeStr;
}
