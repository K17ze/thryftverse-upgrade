import { describe, expect, it } from 'vitest';
import {
  compareDraftsByRecency,
  draftRecencyMs,
  sortDraftsByRecency,
} from './draftOrdering';

// Snap Spotlight drafts parity: the drafts page orders by last touch —
// a draft reopened yesterday outranks one edited last week but never
// resumed. `lastOpenedAt` is optional so pre-stamp index entries keep
// their `updatedAt` ranking unchanged.

const meta = (updatedAt: string, lastOpenedAt?: string) => ({ updatedAt, lastOpenedAt });

describe('draftOrdering', () => {
  it('ranks by updatedAt when no draft was ever opened', () => {
    const sorted = sortDraftsByRecency([
      meta('2026-10-20T00:00:00Z'),
      meta('2026-10-25T00:00:00Z'),
      meta('2026-10-22T00:00:00Z'),
    ]);
    expect(sorted.map(m => m.updatedAt)).toEqual([
      '2026-10-25T00:00:00Z',
      '2026-10-22T00:00:00Z',
      '2026-10-20T00:00:00Z',
    ]);
  });

  it('a reopened draft floats above a newer never-opened draft', () => {
    const old = meta('2026-10-01T00:00:00Z', '2026-10-26T00:00:00Z');
    const fresh = meta('2026-10-25T00:00:00Z');
    expect(sortDraftsByRecency([fresh, old])[0]).toBe(old);
  });

  it('recency is the max of the two stamps — a stale open stamp loses to a newer save', () => {
    const m = meta('2026-10-25T00:00:00Z', '2026-10-20T00:00:00Z');
    expect(draftRecencyMs(m)).toBe(Date.parse('2026-10-25T00:00:00Z'));
  });

  it('breaks recency ties on updatedAt', () => {
    const a = meta('2026-10-25T00:00:00Z', '2026-10-26T00:00:00Z');
    const b = meta('2026-10-26T00:00:00Z');
    expect(compareDraftsByRecency(a, b)).toBeGreaterThan(0);
    expect(compareDraftsByRecency(b, a)).toBeLessThan(0);
  });

  it('treats unparseable stamps as epoch zero instead of NaN', () => {
    const broken = meta('not-a-date', 'also-bad');
    expect(draftRecencyMs(broken)).toBe(0);
    const healthy = meta('2026-10-25T00:00:00Z');
    expect(sortDraftsByRecency([broken, healthy])[0]).toBe(healthy);
  });

  it('does not mutate the input array', () => {
    const items = [meta('2026-10-20T00:00:00Z'), meta('2026-10-25T00:00:00Z')];
    const sorted = sortDraftsByRecency(items);
    expect(items[0].updatedAt).toBe('2026-10-20T00:00:00Z');
    expect(sorted).not.toBe(items);
  });
});
