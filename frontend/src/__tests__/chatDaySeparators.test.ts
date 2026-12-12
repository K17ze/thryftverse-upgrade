import { afterEach, describe, expect, it } from 'vitest';
import { setI18nLocale } from '../i18n/i18n';
import { formatDateSeparator, formatMessageTime } from '../hooks/chat/types';
import { localDayKey } from '../utils/dateFormat';

/**
 * A conversation thread is read by day, and that structure has two halves: which
 * messages belong to the same day, and what the heading over them says.
 *
 * Both halves were wrong on a device, in the same way. The backend selects every
 * chat row as `m.created_at::text` — `2026-11-27 09:04:11.123456+00` — and that
 * value is carried into `Message.date` unchanged. Hermes reads it as an invalid
 * date, the boundary computation fell back to comparing the raw strings, and the
 * heading each message would have carried came back `null`. Four messages across
 * two evenings became four "days" with no headings on any of them.
 *
 * The headings were also English on every phone: `"Today"` and `"Yesterday"`
 * written in the component, and `toLocaleDateString(undefined, …)` for everything
 * else, which asks the runtime what language it is in rather than asking the
 * reader.
 *
 * Both halves now come from `utils/dateFormat`, which is where the app's one
 * definition of a day and its one day-heading live.
 */

/** Instants written the way a reader would describe them: "this evening", "last night". */
function localTime(daysAgo: number, hour: number, minute = 0): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

describe('one definition of the same day', () => {
  it('treats a whole local day as one day', () => {
    expect(localDayKey(localTime(0, 7, 30))).toBe(localDayKey(localTime(0, 23, 59)));
  });

  it('separates 23:50 tonight from 00:10 tomorrow', () => {
    // Twenty minutes apart, and on two different days for the person who was
    // awake for both. A UTC day boundary would call them the same day.
    expect(localDayKey(localTime(0, 0, 10))).not.toBe(localDayKey(localTime(1, 23, 50)));
  });

  it('names the backend’s own timestamp spelling as the day it names in ISO', () => {
    // The first form is what `created_at::text` produces. The second is the same
    // instant with the offset missing its colon — the form `new Date()` answers
    // with NaN here, and the form Hermes answers with NaN for all three.
    const spellings = [
      '2026-11-27 09:04:11.123456+00',
      '2026-11-27T09:04:11.123456+00',
      '2026-11-27T09:04:11.123Z',
    ];
    const keys = spellings.map((value) => localDayKey(value));

    expect(keys.every((key) => key !== null)).toBe(true);
    expect(new Set(keys).size).toBe(1);
  });

  it('has no day for a value that has no date', () => {
    expect(localDayKey('not a date')).toBeNull();
    expect(localDayKey('')).toBeNull();
    expect(localDayKey(undefined)).toBeNull();
    expect(localDayKey(null)).toBeNull();
  });
});

describe('the thread’s day headings are written in the language the reader is reading', () => {
  afterEach(async () => {
    await setI18nLocale('en');
  });

  it('names today and yesterday in the reader’s language', async () => {
    await setI18nLocale('ru');
    const russian = new Intl.RelativeTimeFormat('ru', { numeric: 'auto' });

    expect(formatDateSeparator(localTime(0, 9))).toBe(russian.format(0, 'day'));
    expect(formatDateSeparator(localTime(1, 9))).toBe(russian.format(-1, 'day'));
    // The defect this replaces: these two words were written in the component.
    expect(formatDateSeparator(localTime(0, 9))).not.toBe('Today');
    expect(formatDateSeparator(localTime(1, 9))).not.toBe('Yesterday');
  });

  it('names the recent window by the weekday, in the reader’s language', async () => {
    await setI18nLocale('ru');
    const threeDaysAgo = new Date(localTime(3, 18));

    const label = formatDateSeparator(threeDaysAgo.toISOString());
    expect(label).toBe(threeDaysAgo.toLocaleDateString('ru', { weekday: 'long' }));
    // A weekday is a word. Digits here would mean the tier was skipped and the
    // reader got a date where the app means "Thursday".
    expect(label).not.toMatch(/\d/);
    expect(label).toMatch(/[Ѐ-ӿ]/);
  });

  it('names anything older by its date, in the reader’s language', async () => {
    await setI18nLocale('ru');

    const label = formatDateSeparator(localTime(40, 18));
    expect(label).toMatch(/\d/);
    expect(label).toMatch(/[Ѐ-ӿ]/);
  });

  it('renders no heading rather than an invented one', () => {
    expect(formatDateSeparator('not a date')).toBeNull();
    expect(formatDateSeparator('')).toBeNull();
  });
});

describe('a message’s own time belongs to the reader too', () => {
  // `formatMessageTime` is the clock beside the last message in a cluster. It
  // used to call `toLocaleTimeString(undefined, …)`, which follows the runtime's
  // locale: the same thread showed 14:30 on one device and 02:30 PM on another.
  // The fixtures are written as local wall clock, so this says nothing about the
  // test machine's zone — it says a time is written the same way everywhere.
  it('writes a time the same way on every device', () => {
    expect(formatMessageTime('2026-11-27 14:04:11.123456')).toBe('14:04');
    expect(formatMessageTime('2026-11-27T14:04:00')).toBe('14:04');
  });

  it('does not invent a clock for a value that has none', () => {
    expect(formatMessageTime('11/27/2026')).toBeUndefined();
    expect(formatMessageTime(undefined)).toBeUndefined();
    expect(formatMessageTime('')).toBeUndefined();
  });
});
