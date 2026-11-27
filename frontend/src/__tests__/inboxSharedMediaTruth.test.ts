import { describe, it, expect } from 'vitest';
import {
  resolveMediaSenderLabel,
  toLocalMediaItem,
  toRemoteMediaItem,
  mergeMediaItems,
  type SharedMediaItem,
} from '../utils/conversationMedia';
import { deriveInboxDeliveryStatus, formatInboxTimestamp } from '../components/inbox/inboxViewModels';
import type { Message } from '../domain';

/**
 * Inbox-side truthfulness: shared-media attribution, merge semantics and
 * delivery glyphs must never fabricate a state the payload cannot prove.
 */

const labels = { you: 'You', unknown: 'Thryft user' };
const profiles = [
  { id: 'u-1', username: 'ada', displayName: 'Ada Lovelace' },
  { id: 'u-2', username: 'grace', displayName: null },
];

describe('resolveMediaSenderLabel', () => {
  it('maps the current user to the localized "you"', () => {
    expect(resolveMediaSenderLabel('me-1', 'me-1', profiles, labels)).toBe('You');
    // Legacy local sentinel also resolves to "you".
    expect(resolveMediaSenderLabel('me', 'me-1', profiles, labels)).toBe('You');
  });

  it('resolves counterparties through participantProfiles', () => {
    expect(resolveMediaSenderLabel('u-1', 'me-1', profiles, labels)).toBe('Ada Lovelace');
    // Falls back to username when displayName is absent.
    expect(resolveMediaSenderLabel('u-2', 'me-1', profiles, labels)).toBe('grace');
  });

  it('never invents a name for unresolvable senders', () => {
    expect(resolveMediaSenderLabel('u-ghost', 'me-1', profiles, labels)).toBe('Thryft user');
    expect(resolveMediaSenderLabel(null, 'me-1', profiles, labels)).toBe('Thryft user');
    expect(resolveMediaSenderLabel(undefined, 'me-1', profiles, labels)).toBe('Thryft user');
    // No profile data at all → generic placeholder, never a guess.
    expect(resolveMediaSenderLabel('u-1', 'me-1', undefined, labels)).toBe('Thryft user');
  });
});

describe('toLocalMediaItem', () => {
  const base: Message = {
    id: 'm1',
    senderId: 'u-1',
    timestamp: '2025-01-01T10:00:00Z',
  };

  it('returns null for messages without media — no phantom tiles', () => {
    expect(toLocalMediaItem(base, 'me-1', profiles, labels)).toBeNull();
  });

  it('maps real attachments with honest attribution', () => {
    const item = toLocalMediaItem(
      { ...base, mediaUri: 'https://x/img.jpg', mediaType: 'image' },
      'me-1',
      profiles,
      labels,
    );
    expect(item).toMatchObject({ id: 'm1', isVideo: false, senderLabel: 'Ada Lovelace' });
  });

  it('detects video by mediaType and by uri extension', () => {
    expect(
      toLocalMediaItem({ ...base, mediaUri: 'https://x/clip.mp4' }, 'me-1', profiles, labels)?.isVideo,
    ).toBe(true);
    expect(
      toLocalMediaItem(
        { ...base, mediaUri: 'https://x/stream', mediaType: 'video', posterUri: 'https://x/p.jpg' },
        'me-1',
        profiles,
        labels,
      ),
    ).toMatchObject({ isVideo: true, thumbnailUri: 'https://x/p.jpg' });
  });
});

describe('toRemoteMediaItem', () => {
  const remote = {
    id: 'r1',
    mediaUri: 'https://x/old.jpg',
    mediaType: 'image' as const,
    senderUserId: 'u-2',
    createdAt: '2025-01-02T10:00:00Z',
  };

  it('excludes documents from the photos/videos grid', () => {
    expect(
      toRemoteMediaItem({ ...remote, mediaType: 'document' as const }, 'me-1', profiles, labels),
    ).toBeNull();
  });

  it('attributes remote senders via senderUserId, not a blanket placeholder', () => {
    expect(toRemoteMediaItem(remote, 'me-1', profiles, labels)?.senderLabel).toBe('grace');
    expect(
      toRemoteMediaItem({ ...remote, senderUserId: 'me-1' }, 'me-1', profiles, labels)?.senderLabel,
    ).toBe('You');
  });
});

describe('mergeMediaItems', () => {
  const local: SharedMediaItem = { id: 'a', mediaUri: 'u/a', isVideo: false, senderLabel: 'You' };
  const remoteDup: SharedMediaItem = { id: 'a', mediaUri: 'u/a2', isVideo: false, senderLabel: 'x' };
  const remoteNew: SharedMediaItem = { id: 'b', mediaUri: 'u/b', isVideo: false, senderLabel: 'y' };

  it('local wins on id collision; remote-only items append', () => {
    const merged = mergeMediaItems([local], [remoteDup, remoteNew]);
    expect(merged).toHaveLength(2);
    expect(merged[0]).toBe(local);
    expect(merged[1]).toBe(remoteNew);
  });
});

describe('deriveInboxDeliveryStatus', () => {
  const mine = (over: Partial<Message>): Message => ({
    id: 'm',
    senderId: 'me-1',
    sender: 'me',
    timestamp: '2025-01-01T00:00:00Z',
    ...over,
  });

  it('shows no glyph for messages that are not ours', () => {
    expect(deriveInboxDeliveryStatus(undefined)).toBeUndefined();
    expect(deriveInboxDeliveryStatus({ id: 'x', senderId: 'u-1', sender: 'other', timestamp: '' })).toBeUndefined();
    // Synthetic preview rows from the list endpoint carry sender 'system'.
    expect(deriveInboxDeliveryStatus({ id: 'x', senderId: 'system', sender: 'system', timestamp: '' })).toBeUndefined();
  });

  it('maps provable lifecycle states only', () => {
    expect(deriveInboxDeliveryStatus(mine({ status: 'failed' }))).toBe('failed');
    expect(deriveInboxDeliveryStatus(mine({ status: 'sending' }))).toBe('sending');
    expect(deriveInboxDeliveryStatus(mine({ readStatus: 'read' }))).toBe('read');
    expect(deriveInboxDeliveryStatus(mine({ readStatus: 'delivered' }))).toBe('delivered');
    expect(deriveInboxDeliveryStatus(mine({}))).toBeUndefined();
    expect(deriveInboxDeliveryStatus(mine({ status: 'sent' }))).toBe('sent');
  });
});

describe('formatInboxTimestamp', () => {
  it('passes through non-parseable labels rather than blanking', () => {
    expect(formatInboxTimestamp('')).toBe('');
    expect(formatInboxTimestamp('just now')).toBe('just now');
  });

  it('formats parseable timestamps', () => {
    expect(formatInboxTimestamp('2020-01-02T15:04:05Z')).not.toBe('2020-01-02T15:04:05Z');
    expect(formatInboxTimestamp('2020-01-02T15:04:05Z').length).toBeGreaterThan(0);
  });
});
