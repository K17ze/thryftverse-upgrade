/**
 * listingSchedule — the go-live option grammar for scheduling a listing
 * (web port of the native buildScheduleOptions owned by the sell
 * composer, reused by ScheduleListingSheet; commit fc5124ae4).
 *
 * Pure module: the picker sheet renders these options and the parity
 * suite exercises the grammar behaviorally. Two honesty rules from the
 * native's sheet:
 *
 *  - "Immediately" is deliberately absent: POST /listings/:id/schedule
 *    requires a future instant (validateScheduledAt), and putting a
 *    queued row live now is not an owner action — the activation sweep
 *    owns it. Every option here is a schedule the API accepts.
 *  - The 21-day cap is measured against the INSTANT, not the day index
 *    — a 10 am slot 21 days out is already past the cap late in the day.
 *
 * "Tonight" only exists while 8 pm is still ahead — after that the label
 * would promise an instant already gone.
 */

/** The server's cap (validateScheduledAt, BE1) — mirrored so the picker
 *  never offers a slot the API would 422. */
export const SCHEDULE_MAX_DAYS_AHEAD = 21;

export interface ScheduleOption {
  label: string;
  /** The committed instant (ISO-8601). Never ''. */
  iso: string;
}

interface ScheduleLabels {
  tonight: string;
  tomorrow: string;
}

/** "23 Dec, 10:00" — a scheduled instant's compact label (the year is
 *  dropped inside the 21-day window unless it crosses new year). */
export function formatScheduleInstant(iso: string | number | Date): string {
  const day = iso instanceof Date ? iso : new Date(iso);
  const ts = day.getTime();
  if (!Number.isFinite(ts)) return '';
  const now = new Date();
  const sameYear = day.getFullYear() === now.getFullYear();
  const date = day.toLocaleDateString('en-GB', sameYear
    ? { day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' });
  const time = day.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `${date}, ${time}`;
}

/**
 * The schedule sheet's option list — Tonight 8 pm / Tomorrow 10 am /
 * each further day at 10 am up to the 21-day cap. No "Immediately":
 * the API requires a future instant. Built only while the picker is
 * open — the list is clock-relative ("Tonight" exists only before 8 pm),
 * so a closed picker does no work and a freshly opened one is current.
 */
export function buildScheduleOptions(
  labels: ScheduleLabels,
  now: number = Date.now(),
): ScheduleOption[] {
  const options: ScheduleOption[] = [];
  const tonight = new Date(now);
  tonight.setHours(20, 0, 0, 0);
  // "Tonight" only exists while 8 pm is still ahead — after that the
  // label would promise an instant already gone.
  if (tonight.getTime() > now) {
    options.push({ label: labels.tonight, iso: tonight.toISOString() });
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(10, 0, 0, 0);
  options.push({ label: labels.tomorrow, iso: tomorrow.toISOString() });
  const capMs = now + SCHEDULE_MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000;
  for (let d = 2; d <= SCHEDULE_MAX_DAYS_AHEAD; d += 1) {
    const day = new Date(now);
    day.setDate(day.getDate() + d);
    day.setHours(10, 0, 0, 0);
    // The cap is measured against the instant, not the day index — a
    // 10 am slot 21 days out is already past the cap late in the day.
    if (day.getTime() <= capMs) {
      options.push({ label: formatScheduleInstant(day), iso: day.toISOString() });
    }
  }
  return options;
}