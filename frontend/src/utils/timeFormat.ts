/**
 * Shared time-formatting utilities.
 *
 * @module timeFormat
 */

/**
 * Formats a 24-hour integer (0–23) as a 12-hour clock string with an
 * AM/PM suffix and a fixed `:00` minutes component.
 *
 * @example
 *   formatHour(0)   // "12:00 AM"
 *   formatHour(9)   // "9:00 AM"
 *   formatHour(12)  // "12:00 PM"
 *   formatHour(18)  // "6:00 PM"
 */
export function formatHour(hour: number): string {
  const period = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
  return `${displayHour}:00 ${period}`;
}

/**
 * Formats a remaining-time duration as zero-padded `HH:MM:SS`.
 *
 * Hours are NOT modulo-24 — a 30-hour window renders "30:00:00". Returns
 * "00:00:00" once the duration has elapsed.
 *
 * Distinct from `formatCountdown` in hooks/useServerClock, which renders
 * "Ended" at/below zero and collapses multi-day remainders to "Nd HHh MMm";
 * this variant is the fixed-width clock face used where layout stability
 * matters more than day rollover (e.g. the pulse feed's ends-in meta).
 *
 * @param ms  Milliseconds remaining (values <= 0 clamp to "00:00:00").
 */
export function formatCountdownHms(ms: number): string {
  if (ms <= 0) {
    return '00:00:00';
  }

  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600)
    .toString()
    .padStart(2, '0');
  const minutes = Math.floor((totalSeconds % 3600) / 60)
    .toString()
    .padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');

  return `${hours}:${minutes}:${seconds}`;
}
