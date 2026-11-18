import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../i18n/locales/en.json';

const mocks = vi.hoisted(() => ({ alert: vi.fn() }));
vi.mock('react-native', async () => {
  const actual = await vi.importActual<typeof import('react-native')>('react-native');
  return { ...actual, Alert: { ...actual.Alert, alert: mocks.alert } };
});
vi.mock('../../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string, options?: { count?: number }) =>
    `${key}${options?.count === undefined ? '' : `:${options.count}`}` }),
}));
vi.mock('./SettingsSection', () => ({
  SettingsSection: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));
vi.mock('./SettingsRow', () => ({
  SettingsRow: ({ onPress, subtitle }: { onPress: () => void; subtitle: string }) =>
    React.createElement('SettingsRow', { onPress, subtitle }),
}));

import { setAccountScope } from '../../lib/accountScope';
import { useOfflineQueue } from '../../lib/offlineQueue';
import { SettingsRow } from './SettingsRow';
import { SettingsSyncSection } from './SettingsSyncSection';

const collectionCreate = {
  id: 'collection-create',
  ownerId: 'settings-owner',
  url: 'https://api.test/api/v1/collections',
  options: { method: 'POST', body: '{"name":"Autumn"}' },
  timestamp: 1,
  retryCount: 8,
  lastError: 'Collection creation may already have succeeded.',
};

beforeEach(() => {
  setAccountScope('settings-owner');
  useOfflineQueue.setState({
    queue: [],
    deadLetterQueue: [collectionCreate],
    isProcessing: false,
  });
  mocks.alert.mockClear();
});
afterEach(() => setAccountScope(null));

describe('SettingsSyncSection collection-create review', () => {
  it('asks users to check collections before discarding and does not offer a blind retry', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<SettingsSyncSection />); });
    act(() => { tree.root.findByType(SettingsRow).props.onPress(); });

    const [title, body, actions] = mocks.alert.mock.calls[0];
    expect(title).toBe('sync.title');
    expect(body).toBe('sync.collectionReviewOnlyBody:1');
    expect(actions.map((action: { text: string }) => action.text)).toEqual([
      'sync.discardReview',
      'sync.dismiss',
    ]);
    expect(tree.root.findByType(SettingsRow).props.subtitle).toBe('rows.syncReview:1');

    act(() => { actions[0].onPress(); });
    expect(mocks.alert.mock.calls[1][0]).toBe('sync.discardReviewConfirmTitle');
    expect(mocks.alert.mock.calls[1][1]).toBe('sync.collectionDiscardConfirmBody:1');
    expect(mocks.alert.mock.calls[1][1]).not.toContain('failed');
    act(() => tree.unmount());
  });

  it('offers retry for ordinary failed work while keeping collection creates review-only', () => {
    act(() => { useOfflineQueue.setState((state) => ({
      deadLetterQueue: [...state.deadLetterQueue, {
        id: 'ordinary',
        ownerId: 'settings-owner',
        url: 'https://api.test/api/v1/saved-searches',
        options: { method: 'POST', body: '{}' },
        timestamp: 2,
        retryCount: 8,
      }],
    })); });
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<SettingsSyncSection />); });
    expect(tree.root.findByType(SettingsRow).props.subtitle).toBe('rows.syncFailed:1 · rows.syncReview:1');
    act(() => { tree.root.findByType(SettingsRow).props.onPress(); });

    expect(mocks.alert.mock.calls[0][1]).toBe('sync.collectionReviewBody:1');
    expect(mocks.alert.mock.calls[0][2].map((action: { text: string }) => action.text)).toEqual([
      'sync.retryOther',
      'sync.discardReview',
      'sync.dismiss',
    ]);
    act(() => tree.unmount());
  });

  it('includes explicit check-collections guidance in both review and destructive confirmation copy', () => {
    expect(en.settings.sync.collectionReviewBody_one).toContain('Check your collections');
    expect(en.settings.sync.collectionReviewOnlyBody_one).toContain('Check your collections');
    expect(en.settings.sync.collectionDiscardConfirmBody_one).toContain('Check your collections first');
    expect(en.settings.sync.collectionDiscardConfirmBody_other).toContain('Check your collections first');
    expect(en.settings.sync.collectionDiscardConfirmBody_one).not.toContain('failed');
    expect(en.settings.rows.syncReview).toContain('needs review');
  });
});
