/**
 * Feed hide flow — Pinterest parity (evidence doc 116 E10–E12).
 *
 * Covers the two halves that are testable without rendering:
 *
 *  - hideFeedbackApi: a hide writes the durable contract the backend
 *    serves — `not_interested` interaction carrying `metadata.reason`
 *    plus the item-scope `exclude` intent mutation — and the reason maps
 *    onto the right supplemental signal (show_fewer / report_content).
 *    Undo issues the item-scope `usual` mutation that retracts the hide.
 *    Identity binding (S21-03): writes bind to the action-time account.
 *  - feedHideModel: hide removes the item from the feed's data array;
 *    undo restores it at its previous position.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  fetchJson: vi.fn(async (..._args: unknown[]) => ({})),
  trackRaw: vi.fn(),
  storeState: {
    currentUser: { id: 'user-a' } as { id: string } | null,
  },
}));

vi.mock('../lib/apiClient', () => ({
  fetchJson: (...args: unknown[]) => h.fetchJson(...args),
}));

vi.mock('../analytics', () => ({
  trackRaw: (...args: unknown[]) => h.trackRaw(...args),
}));

vi.mock('../store/useStore', () => {
  const useStore: any = (selector: (s: typeof h.storeState) => unknown) => selector(h.storeState);
  useStore.getState = () => h.storeState;
  return { useStore };
});

import { hideFeedItem, undoFeedHide, type FeedHideTarget } from '../services/hideFeedbackApi';
import { applyHiddenFilter, addHiddenId, removeHiddenId } from '../components/home/feedHideModel';

const target = (id = 'l1'): FeedHideTarget => ({
  listingId: id,
  title: `Jacket ${id}`,
  category: 'outerwear',
});

const calledUrls = () => h.fetchJson.mock.calls.map((c) => String(c[0]));
const calledBodies = () =>
  h.fetchJson.mock.calls.map((c) => JSON.parse((c[1] as { body: string }).body));

beforeEach(() => {
  vi.clearAllMocks();
  h.storeState.currentUser = { id: 'user-a' };
  h.fetchJson.mockResolvedValue({});
});

describe('hideFeedItem — durable contract', () => {
  it('writes not_interested carrying metadata.reason plus an item exclude', async () => {
    const result = await hideFeedItem(target(), 'not_for_me', {}, { userId: 'user-a' });
    expect(result.persisted).toBe(true);

    const bodies = calledBodies();
    const interaction = bodies.find((b) => b.action === 'not_interested');
    expect(interaction).toBeTruthy();
    expect(interaction.userId).toBe('user-a');
    expect(interaction.listingId).toBe('l1');
    expect(interaction.metadata).toEqual({ reason: 'not_for_me' });

    expect(calledUrls().some((u) => u.includes('/recommendations/intent/user-a/mutate'))).toBe(true);
    const mutation = bodies.find((b) => b.direction === 'exclude');
    expect(mutation).toMatchObject({
      scope: 'item',
      targetId: 'l1',
      direction: 'exclude',
      source: 'feed_action',
    });
  });

  it('adds a show_fewer signal for tuning reasons (seen_too_often, low_quality)', async () => {
    await hideFeedItem(target(), 'seen_too_often', {}, { userId: 'user-a' });
    let actions = calledBodies().map((b) => b.action);
    expect(actions).toContain('not_interested');
    expect(actions).toContain('show_fewer');

    h.fetchJson.mockClear();
    await hideFeedItem(target(), 'low_quality', {}, { userId: 'user-a' });
    actions = calledBodies().map((b) => b.action);
    expect(actions).toContain('show_fewer');
  });

  it('adds a report_content signal for offensive hides', async () => {
    await hideFeedItem(target(), 'offensive', {}, { userId: 'user-a' });
    const actions = calledBodies().map((b) => b.action);
    expect(actions).toContain('not_interested');
    expect(actions).toContain('report_content');
    expect(actions).not.toContain('show_fewer');
  });

  it('retries once unattributed when the attributed hide write fails', async () => {
    // The route 422s when requestId has no confirmed impression row.
    h.fetchJson
      .mockRejectedValueOnce(new Error('422'))
      .mockResolvedValue({});
    const result = await hideFeedItem(
      target(),
      'not_for_me',
      { surface: 'home', requestId: 'req-123', position: 4 },
      { userId: 'user-a' },
    );
    expect(result.persisted).toBe(true);
    const interactions = calledBodies().filter((b) => b.action === 'not_interested');
    expect(interactions).toHaveLength(2);
    expect(interactions[0].requestId).toBe('req-123');
    expect(interactions[1].requestId).toBeUndefined();
  });

  it('reports unavailable when every write fails', async () => {
    h.fetchJson.mockRejectedValue(new Error('offline'));
    const result = await hideFeedItem(target(), 'not_for_me', {}, { userId: 'user-a' });
    expect(result).toEqual({ persisted: false, failure: 'unavailable' });
  });

  it('guest hides stay session-local — no durable write is attempted', async () => {
    const result = await hideFeedItem(target(), 'not_for_me', {}, { userId: null });
    expect(result).toEqual({ persisted: false, failure: 'anonymous' });
    expect(h.fetchJson).not.toHaveBeenCalled();
  });

  it('drops the write on an account switch inside the undo window (S21-03)', async () => {
    h.storeState.currentUser = { id: 'user-b' };
    const result = await hideFeedItem(target(), 'not_for_me', {}, { userId: 'user-a' });
    expect(result).toEqual({ persisted: false, failure: 'identity_changed' });
    expect(h.fetchJson).not.toHaveBeenCalled();
    expect(h.trackRaw).toHaveBeenCalledWith(
      'feed_feedback_dropped',
      expect.objectContaining({ reason: 'identity_changed' }),
    );
  });
});

describe('undoFeedHide — reversal', () => {
  it('issues the item-scope usual mutation that retracts the hide', async () => {
    const result = await undoFeedHide(target(), { userId: 'user-a' });
    expect(result.persisted).toBe(true);
    const bodies = calledBodies();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      scope: 'item',
      targetId: 'l1',
      direction: 'usual',
      source: 'feed_action',
    });
    expect(calledUrls()[0]).toContain('/recommendations/intent/user-a/mutate');
  });

  it('cannot undo for a guest — anonymous hides have nothing to retract', async () => {
    const result = await undoFeedHide(target(), { userId: null });
    expect(result).toEqual({ persisted: false, failure: 'anonymous' });
    expect(h.fetchJson).not.toHaveBeenCalled();
  });
});

describe('feedHideModel — data-level removal and restore', () => {
  const items = [
    { id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' },
  ];

  it('hide removes the item from the feed data, not just visually', () => {
    const hidden = addHiddenId(new Set<string>(), 'b');
    expect(applyHiddenFilter(items, hidden).map((i) => i.id)).toEqual(['a', 'c', 'd']);
  });

  it('undo restores the tile at its previous position', () => {
    let hidden = addHiddenId(new Set<string>(), 'b');
    hidden = addHiddenId(hidden, 'd');
    // Undoing 'b' brings it back at index 1 while 'd' stays hidden.
    hidden = removeHiddenId(hidden, 'b');
    expect(applyHiddenFilter(items, hidden).map((i) => i.id)).toEqual(['a', 'b', 'c']);
    hidden = removeHiddenId(hidden, 'd');
    expect(applyHiddenFilter(items, hidden).map((i) => i.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('an empty hidden set returns the input untouched (same reference)', () => {
    expect(applyHiddenFilter(items, new Set())).toBe(items);
  });
});
