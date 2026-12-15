import { describe, expect, it, vi, afterEach } from 'vitest';
import { formatRelativeTime } from './relativeTime';
import { englishCopy } from '../../__tests__/helpers/englishCopy';

/**
 * Board "last updated" metadata must render through the copy catalogue, not
 * hardcoded English — and an unparseable timestamp must render no metadata
 * rather than a fabricated "now". The translation stub here resolves against
 * the same English bundle the app loads, so a dead key fails the test the
 * way it fails for a person: the raw key renders.
 */

import type { useAppTranslation } from '../../i18n/useAppTranslation';

// The stub resolves against the real English bundle; the cast carries it
// across the branded TFunction boundary without weakening the assertions.
const t = ((key: string, params?: Record<string, unknown>) =>
  englishCopy('moodboard', key, params)) as unknown as ReturnType<typeof useAppTranslation>['t'];

const NOW = new Date('2026-12-15T12:00:00Z').getTime();

function at(isoOffsetMs: number) {
  return new Date(NOW - isoOffsetMs).toISOString();
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

afterEach(() => {
  vi.useRealTimers();
});

describe('formatRelativeTime', () => {
  it('renders "now" for a timestamp inside the current minute', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(formatRelativeTime(at(30_000), t)).toBe('now');
  });

  it('renders minutes, hours, days and weeks through the bundle keys', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(formatRelativeTime(at(5 * MINUTE), t)).toBe('5m');
    expect(formatRelativeTime(at(3 * HOUR), t)).toBe('3h');
    expect(formatRelativeTime(at(2 * DAY), t)).toBe('2d');
    expect(formatRelativeTime(at(10 * DAY), t)).toBe('1w');
  });

  it('renders months and years for older boards', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(formatRelativeTime(at(60 * DAY), t)).toBe('2mo');
    expect(formatRelativeTime(at(400 * DAY), t)).toBe('1y');
  });

  it('returns an empty string for an unparseable timestamp (no fabricated "now")', () => {
    expect(formatRelativeTime('not-a-date', t)).toBe('');
    expect(formatRelativeTime('', t)).toBe('');
  });

  it('every unit key it can emit exists in the English bundle', () => {
    // A rel* key missing from the catalogue renders as the raw key on screen;
    // this pins the full ladder so a rename in the bundle fails here.
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const outputs = [
      formatRelativeTime(at(30_000), t),
      formatRelativeTime(at(5 * MINUTE), t),
      formatRelativeTime(at(3 * HOUR), t),
      formatRelativeTime(at(2 * DAY), t),
      formatRelativeTime(at(10 * DAY), t),
      formatRelativeTime(at(60 * DAY), t),
      formatRelativeTime(at(400 * DAY), t),
    ];
    for (const out of outputs) {
      expect(out).not.toMatch(/^home\.rel/);
      expect(out.length).toBeGreaterThan(0);
    }
  });
});