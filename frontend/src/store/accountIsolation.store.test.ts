import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appStorage } from '../storage/mmkv';
import { getStorePersistenceName } from './storePersistence';
import { useStore } from './useStore';
import { MOCK_MODE } from '../constants/runtimeFlags';
import { setAccountScope } from '../lib/accountScope';
import { queryClient } from '../platform/server/queryClient';

const mockGetBlockedUsers = vi.hoisted(() => vi.fn(async () => [] as Array<{ userId: string }>));
const mockUpdatePersonalisation = vi.hoisted(() => vi.fn(async (_updates: unknown): Promise<void> => {}));
const mockUpdateAccountPreferences = vi.hoisted(() => vi.fn(async (_updates: unknown): Promise<void> => {}));

vi.mock('../analytics', () => ({ identifyUser: vi.fn(), resetIdentity: vi.fn(), track: vi.fn() }));
vi.mock('../services/profileApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('../services/profileApi')>(),
  getBlockedUsers: mockGetBlockedUsers,
  getMutedUsers: vi.fn(async () => []),
  getRestrictedUsers: vi.fn(async () => []),
}));
vi.mock('../services/accountApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('../services/accountApi')>(),
  fetchAccountPreferences: vi.fn(async () => ({ holidayMode: false, privateProfile: false })),
  updateUserPersonalisation: mockUpdatePersonalisation,
  updateUserAccountPreferences: mockUpdateAccountPreferences,
  fetchUserPersonalisation: vi.fn(async () => ({})),
  fetchChatPrivacy: vi.fn(async () => ({
    readReceiptsEnabled: true,
    allowMessagesFrom: 'everyone',
    offersInChatEnabled: true,
    orderUpdatesInChatEnabled: true,
  })),
}));
vi.mock('../services/marketApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('../services/marketApi')>(),
  fetchCoOwnWatchlist: vi.fn(async () => []),
}));
vi.mock('../services/savedSearchesApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('../services/savedSearchesApi')>(),
  listSavedSearches: vi.fn(async () => []),
}));
vi.mock('../services/savedListsApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('../services/savedListsApi')>(),
  fetchSavedList: vi.fn(async () => ({ itemIds: [] })),
}));

describe('actual store account isolation', () => {
  const persistenceKey = getStorePersistenceName(MOCK_MODE);

  beforeEach(() => {
    queryClient.clear();
    appStorage.remove(persistenceKey);
    setAccountScope(null);
    mockGetBlockedUsers.mockReset().mockResolvedValue([]);
    mockUpdatePersonalisation.mockReset().mockResolvedValue(undefined);
    mockUpdateAccountPreferences.mockReset().mockResolvedValue(undefined);
    useStore.setState({
      currentUser: null,
      isAuthenticated: false,
      privateStateByOwnerId: {},
      privateStateActiveOwnerId: null,
      unattributedLegacyPrivateState: {},
      wishlist: [],
      savedProducts: [],
      collections: [],
      conversations: [],
      savedSearches: [],
      savedAddress: null,
      twoFactorEnabled: false,
      notificationCount: 0,
      userAvatar: null,
      userCover: null,
      profileMediaOverrides: {},
      sellDraft: {},
      accountPreferences: { holidayMode: false, privateProfile: false },
      paymentPreferences: { useBalance: true },
      postagePreferences: { carrierKey: 'evri', freeShipping: false, bundleDiscount: true, bundleDiscountPct: 0, combinedPostage: false },
      personalisationPreferences: { genderFilter: ['Women', 'Men'], categoriesAndSizesPref: 'Balanced', brandsPref: 'Any', membersPref: 'Everyone' },
      personalisationPendingSync: false,
      blockedUsers: [],
      mutedUsers: [],
      restrictedUsers: [],
      coOwnWatchlist: [],
      mutedConversationIds: [],
      readReceiptsEnabled: true,
      allowMessagesFrom: 'everyone',
      archivedConversationIds: [],
      messageRequests: [],
      offersInChatEnabled: true,
      orderUpdatesInChatEnabled: true,
      sellerQuickReplies: [],
      buyerQuickReplies: [],
      enabledBotIds: [],
      customBots: [],
      supportTickets: [],
      outfits: [],
    });
    appStorage.remove(persistenceKey);
  });

  it('persists A privately, gives B neutral state, and restores A after rehydration', async () => {
    useStore.getState().login({ id: 'account-a', username: 'alice', avatar: null });
    useStore.setState({
      wishlist: ['a-item'],
      savedProducts: ['a-saved'],
      conversations: [{ id: 'chat-a', type: 'dm', participants: [], messages: [], draftText: 'A private reply' } as never],
      savedAddress: { name: 'Alice', streetAddress: 'A Road', city: 'London', postalCode: 'A1', countryCode: 'GB', country: 'United Kingdom' },
      sellDraft: { title: 'A listing draft' },
      supportTickets: [{ id: 'ticket-a', orderId: 'order-a', topicId: 'delivery', topicLabel: 'Delivery', details: 'A private issue', status: 'open', createdAt: 1, updatedAt: 1 }],
      accountPreferences: { holidayMode: true, privateProfile: true },
      userAvatar: 'alice-avatar',
      notificationCount: 7,
    });

    useStore.getState().logout();
    const loggedOut = useStore.getState();
    expect(loggedOut.wishlist).toEqual([]);
    expect(loggedOut.savedProducts).toEqual([]);
    expect(loggedOut.conversations).toEqual([]);
    expect(loggedOut.savedAddress).toBeNull();
    expect(loggedOut.sellDraft).toEqual({});
    expect(loggedOut.supportTickets).toEqual([]);
    expect(loggedOut.accountPreferences).toEqual({ holidayMode: false, privateProfile: false });
    expect(loggedOut.userAvatar).toBeNull();
    expect(loggedOut.notificationCount).toBe(0);

    const persistedState = appStorage.getString(persistenceKey);
    expect(persistedState).toBeTruthy();
    useStore.getState().login({ id: 'account-b', username: 'bob', avatar: null });
    expect(useStore.getState().wishlist).toEqual([]);
    expect(useStore.getState().sellDraft).toEqual({});
    expect(useStore.getState().supportTickets).toEqual([]);
    expect(useStore.getState().userAvatar).toBeNull();

    // Recreate the app's initial neutral state, restore the exact persisted
    // projection, then let Zustand run the production merge/rehydration path.
    useStore.getState().logout();
    appStorage.set(persistenceKey, persistedState!);
    await useStore.persist.rehydrate();
    useStore.getState().login({ id: 'account-a', username: 'alice', avatar: null });
    expect(useStore.getState().wishlist).toEqual(['a-item']);
    expect(useStore.getState().savedProducts).toEqual(['a-saved']);
    expect(useStore.getState().conversations[0]).toMatchObject({ id: 'chat-a', draftText: 'A private reply' });
    expect(useStore.getState().savedAddress?.name).toBe('Alice');
    expect(useStore.getState().sellDraft).toEqual({ title: 'A listing draft' });
    expect(useStore.getState().supportTickets[0]?.details).toBe('A private issue');
    expect(useStore.getState().accountPreferences).toEqual({ holidayMode: true, privateProfile: true });
    expect(useStore.getState().userAvatar).toBe('alice-avatar');
    expect(useStore.getState().notificationCount).toBe(7);
  });

  it('ignores an in-flight A hydration result after logout and B login', async () => {
    let resolveA!: (value: Array<{ userId: string }>) => void;
    mockGetBlockedUsers.mockImplementationOnce(() => new Promise((resolve) => { resolveA = resolve; }));
    useStore.getState().login({ id: 'account-a', username: 'alice', avatar: null });
    useStore.getState().logout();
    useStore.getState().login({ id: 'account-b', username: 'bob', avatar: null });
    resolveA([{ userId: 'alice-blocked-user' }]);
    await Promise.resolve();
    await Promise.resolve();
    expect(useStore.getState().blockedUsers).toEqual([]);
  });

  it('clears private query data on direct owner change and keeps it on same-owner login', () => {
    const privateQueryKey = ['account-isolation-regression', 'private-data'] as const;
    useStore.getState().login({ id: 'account-a', username: 'alice', avatar: null });
    queryClient.setQueryData(privateQueryKey, { ownerId: 'account-a', value: 'private' });

    useStore.getState().login({ id: 'account-a', username: 'alice', avatar: null });
    expect(queryClient.getQueryData(privateQueryKey)).toEqual({ ownerId: 'account-a', value: 'private' });

    useStore.getState().login({ id: 'account-b', username: 'bob', avatar: null });
    expect(queryClient.getQueryData(privateQueryKey)).toBeUndefined();
  });

  it('resets account transients on owner change while preserving them on same-owner login', () => {
    useStore.getState().login({ id: 'account-a', username: 'alice', avatar: null });
    useStore.setState({
      coOwnCompliance: {
        countryCode: 'GB', kycVerified: true, riskDisclosureAccepted: true,
        stableCoinWalletConnected: true, educationCompleted: true, dac7Completed: true, dac7Tin: 'TIN-A', dac7Country: 'GB',
      },
      coOwnRuntime: { assetA: { availableUnits: 1 } as never },
      marketLedger: [{ id: 'ledger-a' } as never],
      savedPaymentMethod: { type: 'card', label: 'A card' } as never,
      providerConnections: [{ id: 'provider-a' } as never],
      agentRuns: [{ id: 'run-a' } as never],
      pendingApprovals: [{ id: 'approval-a' } as never],
      botVersions: { 'bot-a': [{ id: 'version-a' }] as never },
      conversationDeployments: { 'chat-a': [{ id: 'deployment-a' } as never] },
      playgroundResult: { output: 'A private output' } as never,
    });

    useStore.getState().login({ id: 'account-a', username: 'alice', avatar: null });
    expect(useStore.getState().coOwnCompliance.dac7Tin).toBe('TIN-A');
    expect(useStore.getState().providerConnections).toHaveLength(1);

    useStore.getState().login({ id: 'account-b', username: 'bob', avatar: null });
    const nextAccount = useStore.getState();
    expect(nextAccount.coOwnCompliance.dac7Tin).toBeUndefined();
    expect(nextAccount.coOwnRuntime).toEqual({});
    expect(nextAccount.marketLedger).toEqual([]);
    expect(nextAccount.savedPaymentMethod).toBeNull();
    expect(nextAccount.providerConnections).toEqual([]);
    expect(nextAccount.agentRuns).toEqual([]);
    expect(nextAccount.pendingApprovals).toEqual([]);
    expect(nextAccount.botVersions).toEqual({});
    expect(nextAccount.conversationDeployments).toEqual({});
    expect(nextAccount.playgroundResult).toBeNull();
  });

  it.each(['resolve', 'reject'] as const)(
    'does not apply late account A personalisation %s after account B logs in',
    async (outcome) => {
      let resolveA!: () => void;
      let rejectA!: (error: Error) => void;
      mockUpdatePersonalisation.mockImplementationOnce(() => new Promise<void>((resolve, reject) => {
        resolveA = resolve;
        rejectA = reject;
      }));

      useStore.getState().login({ id: 'account-a', username: 'alice', avatar: null });
      const updateA = useStore.getState().updatePersonalisationPreferences({ brandsPref: 'A pending value' });
      useStore.getState().login({ id: 'account-b', username: 'bob', avatar: null });
      useStore.setState({ personalisationPreferences: {
        genderFilter: ['Men'], categoriesAndSizesPref: 'B settings', brandsPref: 'B current', membersPref: 'Everyone',
      } });

      if (outcome === 'resolve') resolveA();
      else rejectA(new Error('late A failure'));

      // The answer belongs to a session the reader has left: it resolves
      // quietly, or its failure is handed back without touching this account.
      if (outcome === 'resolve') {
        await expect(updateA).resolves.toBeUndefined();
      } else {
        await expect(updateA).rejects.toThrow('late A failure');
      }
      expect(useStore.getState().personalisationPreferences.brandsPref).toBe('B current');
    },
  );

  it('does not roll back account B settings when account A preference write fails late', async () => {
    let rejectA!: (error: Error) => void;
    mockUpdateAccountPreferences.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => {
      rejectA = reject;
    }));
    useStore.getState().login({ id: 'account-a', username: 'alice', avatar: null });
    const updateA = useStore.getState().updateAccountPreferences({ holidayMode: true });
    useStore.getState().login({ id: 'account-b', username: 'bob', avatar: null });
    await Promise.resolve();
    await Promise.resolve();
    useStore.setState({ accountPreferences: { holidayMode: false, privateProfile: true } });

    rejectA(new Error('late A failure'));
    await expect(updateA).rejects.toThrow('late A failure');
    expect(useStore.getState().accountPreferences).toEqual({ holidayMode: false, privateProfile: true });
  });
});
