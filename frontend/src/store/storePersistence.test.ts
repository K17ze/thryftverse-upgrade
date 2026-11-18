import { describe, expect, it } from 'vitest';
import { MOCK_CONVERSATIONS } from '../data/mockData';
import {
  EMPTY_ACCOUNT_PRIVATE_STATE,
  getStorePersistenceName,
  mergePersistedStoreState,
  transitionOwnerScopedPrivateState,
} from './storePersistence';

describe('runtime-mode store persistence boundary', () => {
  it('keeps the existing production key for live local state continuity', () => {
    expect(getStorePersistenceName('production')).toBe('thryftverse-store');
  });

  it('isolates fixture and integration state from production and each other', () => {
    const production = getStorePersistenceName('production');
    const integration = getStorePersistenceName('integration-truth');
    const fixture = getStorePersistenceName('fixture-design');

    expect(new Set([production, integration, fixture]).size).toBe(3);
  });

  it('uses stable names across launches for each non-production mode', () => {
    expect(getStorePersistenceName('fixture-design')).toBe('thryftverse-store:fixture-design');
    expect(getStorePersistenceName('integration-truth')).toBe('thryftverse-store:integration-truth');
  });

  it('prunes only pristine legacy fixtures in live modes and keeps API conversations', () => {
    const persisted = {
      conversations: [
        ...JSON.parse(JSON.stringify(MOCK_CONVERSATIONS)),
        { id: 'chatdm_1793432345000_42', type: 'dm', messages: [], lastMessage: '', lastMessageTime: '', unread: false },
      ],
      sellDraft: { title: 'keep my local draft' },
    };

    const merged = mergePersistedStoreState(
      persisted,
      { conversations: [], hasCompletedOnboarding: true },
      'production',
      MOCK_CONVERSATIONS,
    );

    expect((merged.unattributedLegacyPrivateState as { conversations: Array<{ id: string }> }).conversations.map((conversation) => conversation.id)).toEqual([
      'chatdm_1793432345000_42',
    ]);
    expect(merged).toMatchObject({
      hasCompletedOnboarding: true,
      conversations: [],
      sellDraft: {},
      unattributedLegacyPrivateState: { sellDraft: { title: 'keep my local draft' } },
    });
    expect(persisted.conversations).toHaveLength(MOCK_CONVERSATIONS.length + 1);
  });

  it('ignores only the fixture pending-offer expiry timestamp when matching c1', () => {
    const c1 = JSON.parse(JSON.stringify(MOCK_CONVERSATIONS[0]));
    c1.messages[3].offer.expiresAt = '2035-01-01T00:00:00.000Z';

    const merged = mergePersistedStoreState(
      { conversations: [c1] },
      { conversations: [] },
      'integration-truth',
      MOCK_CONVERSATIONS,
    );

    expect((merged.unattributedLegacyPrivateState as { conversations: unknown[] }).conversations).toEqual([]);
  });

  it.each([
    ['a saved draft', (conversation: Record<string, unknown>) => { conversation.draftText = 'keep this draft'; }],
    ['an extra user message', (conversation: Record<string, unknown>) => {
      (conversation.messages as unknown[]).push({ id: 'user-message-1', text: 'keep this message' });
    }],
    ['a changed participant', (conversation: Record<string, unknown>) => {
      ((conversation.participantProfiles as Array<Record<string, unknown>>)[0]).username = 'changed-user';
    }],
    ['an unknown cached field', (conversation: Record<string, unknown>) => { conversation.serverCacheTag = 'keep'; }],
  ])('retains a fixture-id conversation when it includes %s', (_caseName, change) => {
    const changed = JSON.parse(JSON.stringify(MOCK_CONVERSATIONS[2])) as Record<string, unknown>;
    change(changed);

    const merged = mergePersistedStoreState(
      { conversations: [changed] },
      { conversations: [] },
      'production',
      MOCK_CONVERSATIONS,
    );

    expect((merged.unattributedLegacyPrivateState as { conversations: unknown[] }).conversations).toEqual([changed]);
  });

  it('resumes guest fixture-mode conversations and authored edits only in the isolated namespace', () => {
    const persistedConversations = JSON.parse(JSON.stringify(MOCK_CONVERSATIONS));
    const merged = mergePersistedStoreState(
      { conversations: persistedConversations, sellDraft: { title: 'Fixture work' }, currentUser: { id: 'untrusted' }, isAuthenticated: true },
      { conversations: [], sellDraft: {}, currentUser: null, isAuthenticated: false },
      'fixture-design',
      MOCK_CONVERSATIONS,
    );

    expect(merged.conversations).toEqual(persistedConversations);
    expect(merged.sellDraft).toEqual({ title: 'Fixture work' });
    expect(merged.currentUser).toBeNull();
    expect(merged.isAuthenticated).toBe(false);
  });

  it('keeps unowned legacy keys quarantined without exposing them to a signed-in owner', () => {
    const merged = mergePersistedStoreState(
      { accountSecretFromOldVersion: { value: 'legacy' }, wishlist: ['legacy-item'] },
      { wishlist: [], currentUser: null },
      'production',
      MOCK_CONVERSATIONS,
    );

    expect(merged).not.toHaveProperty('accountSecretFromOldVersion');
    expect(merged.wishlist).toEqual([]);
    expect(merged.unattributedLegacyPrivateState).toMatchObject({
      wishlist: ['legacy-item'],
      legacyUnknownFields: { accountSecretFromOldVersion: { value: 'legacy' } },
    });
  });

  it('quarantines unknown keys nested inside an owner archive instead of restoring them', () => {
    const merged = mergePersistedStoreState(
      {
        privateStateByOwnerId: {
          'account-a': { wishlist: ['known'], draftFromFutureVersion: { body: 'keep inert' } },
        },
        privateStateActiveOwnerId: null,
      },
      { ...EMPTY_ACCOUNT_PRIVATE_STATE, privateStateByOwnerId: {}, privateStateActiveOwnerId: null },
      'production',
      MOCK_CONVERSATIONS,
    );
    const signedIn = transitionOwnerScopedPrivateState(merged, 'account-a');
    expect(signedIn.wishlist).toEqual(['known']);
    expect(signedIn).not.toHaveProperty('draftFromFutureVersion');
    expect(signedIn.unattributedLegacyPrivateState.legacyUnknownFields).toMatchObject({
      'privateStateByOwnerId.account-a.draftFromFutureVersion': { body: 'keep inert' },
    });
  });

  it('archives account data on logout and restores only the matching owner after rehydration', () => {
    const pendingWishlist = [{ id: 'queue-a', listingId: 'a-item', present: true, expectedRevision: '7' }];
    const userA = transitionOwnerScopedPrivateState({
      ...EMPTY_ACCOUNT_PRIVATE_STATE,
      privateStateByOwnerId: {},
      privateStateActiveOwnerId: null,
      unattributedLegacyPrivateState: {},
      personalisationPendingSync: false,
    }, 'account-a');
    const userAWithEdits = {
      ...userA,
      wishlist: ['a-item', 'a-second-item'],
      wishlistIntents: pendingWishlist,
      savedSearches: [{ id: 'search-a', query: 'private account-a search' }],
      sellDraft: { title: 'A draft' },
      supportTickets: [{ id: 'support-a', details: 'private' }],
      conversations: [{ id: 'chat-a', messages: [{ id: 'm-a' }], draftText: 'A reply' }],
      accountPreferences: { holidayMode: true, privateProfile: false },
      userAvatar: 'a-avatar',
    };
    const loggedOut = transitionOwnerScopedPrivateState(userAWithEdits, null);
    expect(loggedOut.wishlist).toEqual(EMPTY_ACCOUNT_PRIVATE_STATE.wishlist);
    expect(loggedOut.wishlistIntents).toEqual([]);
    expect(loggedOut.savedSearches).toEqual(EMPTY_ACCOUNT_PRIVATE_STATE.savedSearches);
    expect(loggedOut.sellDraft).toEqual(EMPTY_ACCOUNT_PRIVATE_STATE.sellDraft);
    expect(loggedOut.supportTickets).toEqual(EMPTY_ACCOUNT_PRIVATE_STATE.supportTickets);
    expect(loggedOut.userAvatar).toBe(EMPTY_ACCOUNT_PRIVATE_STATE.userAvatar);

    const persisted = {
      privateStateByOwnerId: loggedOut.privateStateByOwnerId,
      privateStateActiveOwnerId: loggedOut.privateStateActiveOwnerId,
      unattributedLegacyPrivateState: loggedOut.unattributedLegacyPrivateState,
      wishlist: loggedOut.wishlist,
    };
    const rehydrated = mergePersistedStoreState(
      persisted,
      { ...EMPTY_ACCOUNT_PRIVATE_STATE, privateStateByOwnerId: {}, privateStateActiveOwnerId: null },
      'production',
      MOCK_CONVERSATIONS,
    );
    const userB = transitionOwnerScopedPrivateState(rehydrated, 'account-b');
    expect(userB.wishlist).toEqual([]);
    expect(userB.wishlistIntents).toEqual([]);
    expect(userB.savedSearches).toEqual([]);
    expect(userB.sellDraft).toEqual({});
    expect(userB.supportTickets).toEqual([]);
    expect(userB.conversations).toEqual([]);
    expect(userB.userAvatar).toBeNull();

    const userARestored = transitionOwnerScopedPrivateState(userB, null);
    const userAReturned = transitionOwnerScopedPrivateState(userARestored, 'account-a');
    expect(userAReturned.wishlist).toEqual(['a-item', 'a-second-item']);
    expect(userAReturned.wishlistIntents).toEqual(pendingWishlist);
    expect(userAReturned.savedSearches).toEqual([{ id: 'search-a', query: 'private account-a search' }]);
    expect(userAReturned.sellDraft).toEqual({ title: 'A draft' });
    expect(userAReturned.supportTickets).toEqual([{ id: 'support-a', details: 'private' }]);
    expect(userAReturned.conversations).toEqual([{ id: 'chat-a', messages: [{ id: 'm-a' }], draftText: 'A reply' }]);
    expect(userAReturned.accountPreferences).toEqual({ holidayMode: true, privateProfile: false });
    expect(userAReturned.userAvatar).toBe('a-avatar');
  });

  it('preserves guest onboarding choices and explicit listing drafts on first sign-in', () => {
    const guest = {
      privateStateByOwnerId: {},
      privateStateActiveOwnerId: null,
      unattributedLegacyPrivateState: { legacyUnknownFields: { prior: 'unknown' } },
      ...EMPTY_ACCOUNT_PRIVATE_STATE,
      personalisationPendingSync: true,
      personalisationPreferences: {
        genderFilter: ['Women', 'Men'],
        categoriesAndSizesPref: 'Balanced',
        brandsPref: 'Vintage',
        membersPref: 'Everyone',
      },
      sellDraft: { title: 'Guest authored listing' },
      wishlist: ['guest-only-item'],
    };
    const signedIn = transitionOwnerScopedPrivateState(guest, 'account-a');
    expect(signedIn.personalisationPreferences.brandsPref).toBe('Vintage');
    expect(signedIn.sellDraft).toEqual({ title: 'Guest authored listing' });
    expect(signedIn.wishlist).toEqual([]);
    expect(signedIn.unattributedLegacyPrivateState).toEqual({ legacyUnknownFields: { prior: 'unknown' } });
  });

  it('keeps the current snapshot on same-owner login and retains archives beyond twelve owners', () => {
    const firstLogin = transitionOwnerScopedPrivateState({
      privateStateByOwnerId: {},
      privateStateActiveOwnerId: null,
      unattributedLegacyPrivateState: {},
      ...EMPTY_ACCOUNT_PRIVATE_STATE,
    }, 'account-0');
    const edited = { ...firstLogin, wishlist: ['latest-edit'] };
    expect(transitionOwnerScopedPrivateState(edited, 'account-0').wishlist).toEqual(['latest-edit']);

    let state = edited;
    for (let index = 1; index <= 14; index += 1) {
      state = transitionOwnerScopedPrivateState(state, `account-${index}`);
      state = transitionOwnerScopedPrivateState(state, null);
    }
    expect(Object.keys(state.privateStateByOwnerId)).toHaveLength(15);
    expect(state.privateStateByOwnerId).toHaveProperty('account-0');
    expect(state.privateStateActiveOwnerId).toBeNull();
    const firstOwner = transitionOwnerScopedPrivateState(state, 'account-0');
    expect(firstOwner.wishlist).toEqual(['latest-edit']);
  });

  it('migrates only explicitly pending guest onboarding preferences from a legacy singleton', () => {
    const merged = mergePersistedStoreState(
      {
        personalisationPreferences: {
          genderFilter: ['Women'],
          categoriesAndSizesPref: 'Clothing',
          brandsPref: 'Vintage',
          membersPref: 'Everyone',
        },
        personalisationPendingSync: true,
        wishlist: ['unowned-private-item'],
      },
      { ...EMPTY_ACCOUNT_PRIVATE_STATE, personalisationPendingSync: false },
      'production',
      MOCK_CONVERSATIONS,
    );

    expect(merged.personalisationPendingSync).toBe(true);
    expect(merged.personalisationPreferences).toMatchObject({ brandsPref: 'Vintage' });
    expect(merged.wishlist).toEqual([]);
    expect(merged.unattributedLegacyPrivateState).toMatchObject({ wishlist: ['unowned-private-item'] });
  });
});
