import type { MockMode } from '../constants/runtimeFlags';
import type { Conversation } from '../domain/conversation';

/**
 * Production keeps the historical key so existing live local state and
 * sessions remain available. Development modes use separate keys so data
 * created with fixture defaults can never hydrate an integration or release
 * store (and integration QA cannot seed the release store).
 */
export function getStorePersistenceName(mode: MockMode): string {
  if (mode === 'production') {
    return 'thryftverse-store';
  }

  return `thryftverse-store:${mode}`;
}

type ConversationState = { conversations?: unknown };

/** Persisted store fields that belong to one signed-in account. Keep this
 * list explicit so functions and transient store internals never enter an
 * account archive. */
export const ACCOUNT_PRIVATE_STATE_FIELDS = [
  'wishlist', 'wishlistIntents', 'savedProducts', 'cartItems', 'collections', 'archivedCollections', 'seenPosterIds', 'savedPosterStoryIds',
  'customPosters', 'conversations', 'savedSearches', 'savedAddress', 'twoFactorEnabled',
  'notificationCount', 'userAvatar', 'userCover', 'profileMediaOverrides', 'sellDraft',
  'accountPreferences', 'paymentPreferences', 'postagePreferences', 'personalisationPreferences',
  'blockedUsers', 'mutedUsers', 'restrictedUsers', 'coOwnWatchlist', 'mutedConversationIds',
  'readReceiptsEnabled', 'allowMessagesFrom', 'archivedConversationIds', 'messageRequests',
  'offersInChatEnabled', 'orderUpdatesInChatEnabled', 'sellerQuickReplies', 'buyerQuickReplies',
  'mutedWords',
  'enabledBotIds', 'customBots', 'supportTickets', 'outfits',
  'userLooks', '__likedLooks',
  'personalisationPendingSync',
] as const;

export type AccountPrivateStateField = typeof ACCOUNT_PRIVATE_STATE_FIELDS[number];
export type AccountPrivateState = Partial<Record<AccountPrivateStateField, unknown>> & {
  /** Old singleton fields unknown to this version stay preserved but inert. */
  legacyUnknownFields?: Record<string, unknown>;
};

function normalizeOwnerArchives(value: unknown): Record<string, AccountPrivateState> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const archives: Record<string, AccountPrivateState> = {};
  for (const [ownerId, candidate] of Object.entries(value as Record<string, unknown>)) {
    if (!ownerId.trim() || typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) continue;
    const source = candidate as Record<string, unknown>;
    const snapshot: AccountPrivateState = {};
    for (const field of ACCOUNT_PRIVATE_STATE_FIELDS) {
      if (field in source) snapshot[field] = clonePrivateValue(source[field]);
    }
    archives[ownerId] = snapshot;
  }
  return archives;
}

export const EMPTY_ACCOUNT_PRIVATE_STATE: AccountPrivateState = {
  wishlist: [], wishlistIntents: [], savedProducts: [], cartItems: [], collections: [], archivedCollections: [], seenPosterIds: [], savedPosterStoryIds: [],
  customPosters: [], conversations: [], savedSearches: [], savedAddress: null, twoFactorEnabled: false,
  notificationCount: 0, userAvatar: null, userCover: null, profileMediaOverrides: {}, sellDraft: {},
  accountPreferences: { holidayMode: false, privateProfile: false }, paymentPreferences: { useBalance: true },
  postagePreferences: { carrierKey: 'evri', freeShipping: false, bundleDiscount: true, bundleDiscountPct: 0, combinedPostage: false },
  personalisationPreferences: { genderFilter: ['Women', 'Men'], categoriesAndSizesPref: 'Balanced', brandsPref: 'Any', membersPref: 'Everyone' },
  blockedUsers: [], mutedUsers: [], restrictedUsers: [], coOwnWatchlist: [], mutedConversationIds: [],
  readReceiptsEnabled: true, allowMessagesFrom: 'everyone', archivedConversationIds: [], messageRequests: [],
  offersInChatEnabled: true, orderUpdatesInChatEnabled: true, sellerQuickReplies: [], buyerQuickReplies: [],
  mutedWords: [],
  enabledBotIds: [], customBots: [], supportTickets: [], outfits: [], userLooks: [], __likedLooks: [],
  personalisationPendingSync: false,
};

export interface OwnerScopedPrivateState {
  privateStateByOwnerId: Record<string, AccountPrivateState>;
  privateStateActiveOwnerId: string | null;
  unattributedLegacyPrivateState: AccountPrivateState;
}

function clonePrivateValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(clonePrivateValue);
  if (typeof value !== 'object' || value === null) return value;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, clonePrivateValue(entry)]),
  );
}

export function captureAccountPrivateState(state: Record<string, unknown>): AccountPrivateState {
  const snapshot: AccountPrivateState = {};
  for (const field of ACCOUNT_PRIVATE_STATE_FIELDS) snapshot[field] = clonePrivateValue(state[field]);
  return snapshot;
}

/** The old singleton persistence projection has no proven owner. Keep it
 * quarantined and remove its private fields from the active guest state. */
export function transitionOwnerScopedPrivateState<T extends object>(
  state: T,
  nextOwnerId: string | null,
): T & OwnerScopedPrivateState & Record<string, unknown> {
  const record = state as T & Record<string, unknown>;
  const privateStateByOwnerId = normalizeOwnerArchives(record.privateStateByOwnerId);
  const unattributedLegacyPrivateState = {
    ...(record.unattributedLegacyPrivateState as AccountPrivateState | undefined),
  };
  const previousOwnerId = typeof record.privateStateActiveOwnerId === 'string'
    ? record.privateStateActiveOwnerId
    : null;
  const privateSnapshot = captureAccountPrivateState(record);

  if (previousOwnerId && previousOwnerId !== nextOwnerId) {
    delete privateStateByOwnerId[previousOwnerId];
    privateStateByOwnerId[previousOwnerId] = privateSnapshot;
  }
  const nextPrivateState = nextOwnerId && previousOwnerId === nextOwnerId
    ? privateSnapshot
    : nextOwnerId
    ? privateStateByOwnerId[nextOwnerId] ?? {}
    : {};
  const next: Record<string, unknown> = { ...record };
  for (const field of ACCOUNT_PRIVATE_STATE_FIELDS) {
    const value = nextPrivateState[field] ?? EMPTY_ACCOUNT_PRIVATE_STATE[field];
    next[field] = clonePrivateValue(value);
  }
  // A listing draft is an explicit user-authored work in progress. Keep it
  // available when the guest creates or switches into an account; all other
  // guest private state remains neutral and cannot be claimed by that account.
  if (!previousOwnerId && nextOwnerId && hasUserAuthoredSellDraft(privateSnapshot.sellDraft)) {
    next.sellDraft = privateSnapshot.sellDraft;
  }
  if (!previousOwnerId && record.personalisationPendingSync === true) {
    // Guest onboarding choices intentionally flow into the next account.
    next.personalisationPreferences = record.personalisationPreferences;
  }
  next.privateStateByOwnerId = privateStateByOwnerId;
  next.privateStateActiveOwnerId = nextOwnerId;
  next.unattributedLegacyPrivateState = unattributedLegacyPrivateState;
  return next as T & OwnerScopedPrivateState & Record<string, unknown>;
}

function hasUserAuthoredSellDraft(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.values(value as Record<string, unknown>).some((entry) =>
      typeof entry === 'string' ? entry.trim().length > 0 : Array.isArray(entry) ? entry.length > 0 : entry !== undefined && entry !== null,
    );
}

function canonicalFixtureSignature(value: unknown): string {
  const normalize = (candidate: unknown): unknown => {
    if (Array.isArray(candidate)) return candidate.map(normalize);
    if (typeof candidate !== 'object' || candidate === null) return candidate;

    const object = candidate as Record<string, unknown>;
    const isFixturePendingOffer =
      object.id === 'm3' &&
      typeof object.offer === 'object' &&
      object.offer !== null;
    const entries = Object.entries(object)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));

    const normalized: Record<string, unknown> = {};
    for (const [key, entry] of entries) {
      if (isFixturePendingOffer && key === 'offer') {
        const offer = entry as Record<string, unknown>;
        normalized[key] = Object.fromEntries(
          Object.entries(offer)
            .filter(([offerKey, offerValue]) => offerValue !== undefined && offerKey !== 'expiresAt')
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([offerKey, offerValue]) => [offerKey, normalize(offerValue)]),
        );
      } else {
        normalized[key] = normalize(entry);
      }
    }
    return normalized;
  };

  return JSON.stringify(normalize(value));
}

/**
 * Merge the Zustand persisted projection and discard only untouched legacy
 * fixture conversations in live modes. Full canonical signatures protect
 * server rows, local drafts, and user edits; the fixture offer expiry is the
 * only intentionally ignored value because it is relative to app startup.
 */
export function mergePersistedStoreState<T extends object>(
  persistedState: unknown,
  currentState: T,
  mode: MockMode,
  fixtureConversations: readonly Conversation[],
): T & OwnerScopedPrivateState & Record<string, unknown> {
  const persisted =
    typeof persistedState === 'object' && persistedState !== null && !Array.isArray(persistedState)
      ? persistedState as Record<string, unknown>
      : {};
  const merged = { ...currentState, ...persisted } as T & ConversationState & Record<string, unknown>;
  const privateStateByOwnerId = normalizeOwnerArchives(persisted.privateStateByOwnerId);
  const unattributedLegacyPrivateState = {
    ...((persisted.unattributedLegacyPrivateState as AccountPrivateState | undefined) ?? {}),
  };
  const persistedHasOwnerArchive = Object.prototype.hasOwnProperty.call(persisted, 'privateStateByOwnerId');
  const legacyPrivateState = captureAccountPrivateState(persisted);
  const legacyHasPrivateFields = ACCOUNT_PRIVATE_STATE_FIELDS.some((field) => field in persisted);
  const knownOwnerId = typeof persisted.privateStateActiveOwnerId === 'string'
    ? persisted.privateStateActiveOwnerId
    : null;

  if (legacyHasPrivateFields) {
    if (persistedHasOwnerArchive && knownOwnerId) {
      privateStateByOwnerId[knownOwnerId] = legacyPrivateState;
    } else if (!persistedHasOwnerArchive) {
      Object.assign(unattributedLegacyPrivateState, legacyPrivateState);
    }
  }

  // Preserve legacy persisted keys the current store does not understand,
  // but keep them outside the active state and every account archive.
  const knownPersistedKeys = new Set([
    ...Object.keys(currentState),
    ...ACCOUNT_PRIVATE_STATE_FIELDS,
    'privateStateByOwnerId',
    'privateStateActiveOwnerId',
    'unattributedLegacyPrivateState',
  ]);
  const legacyUnknownFields: Record<string, unknown> = {
    ...((unattributedLegacyPrivateState.legacyUnknownFields as Record<string, unknown> | undefined) ?? {}),
  };
  if (typeof persisted.privateStateByOwnerId === 'object' && persisted.privateStateByOwnerId !== null && !Array.isArray(persisted.privateStateByOwnerId)) {
    for (const [ownerId, candidate] of Object.entries(persisted.privateStateByOwnerId as Record<string, unknown>)) {
      if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) continue;
      for (const [field, value] of Object.entries(candidate as Record<string, unknown>)) {
        if (!(ACCOUNT_PRIVATE_STATE_FIELDS as readonly string[]).includes(field)) {
          legacyUnknownFields[`privateStateByOwnerId.${ownerId}.${field}`] = clonePrivateValue(value);
        }
      }
    }
  }
  for (const [key, value] of Object.entries(persisted)) {
    if (!knownPersistedKeys.has(key)) legacyUnknownFields[key] = value;
  }
  if (Object.keys(legacyUnknownFields).length) {
    unattributedLegacyPrivateState.legacyUnknownFields = legacyUnknownFields;
  }

  const defaults = currentState as T & Record<string, unknown>;
  const active: Record<string, unknown> = { ...merged };
  for (const key of Object.keys(persisted)) {
    if (!knownPersistedKeys.has(key)) delete active[key];
  }
  for (const field of ACCOUNT_PRIVATE_STATE_FIELDS) {
    // Offline design work uses an explicit, isolated fixture namespace.
    // Guest fixture edits may resume there without attributing any live data.
    active[field] = mode === 'fixture-design' && !knownOwnerId && field in persisted
      ? clonePrivateValue(persisted[field])
      : defaults[field];
  }
  // Auth identity always comes from secure bootstrap, never this projection.
  if ('currentUser' in defaults) active.currentUser = defaults.currentUser;
  if ('isAuthenticated' in defaults) active.isAuthenticated = defaults.isAuthenticated;
  if (persisted.personalisationPendingSync === true) {
    // Only the explicit onboarding handoff is allowed to cross the guest
    // boundary. Other unowned legacy settings remain quarantined.
    active.personalisationPreferences = persisted.personalisationPreferences;
    active.personalisationPendingSync = true;
  }
  active.privateStateByOwnerId = privateStateByOwnerId;
  active.privateStateActiveOwnerId = null;
  active.unattributedLegacyPrivateState = unattributedLegacyPrivateState;

  // Apply the same exact fixture signature cleanup to every retained cache.
  if (mode !== 'fixture-design') {
    const fixtureById = new Map(fixtureConversations.map((conversation) => [conversation.id, conversation]));
    const pruneConversations = (value: unknown) => {
      if (!Array.isArray(value)) return value;
      return value.filter((conversation) => {
        if (typeof conversation !== 'object' || conversation === null || Array.isArray(conversation)) return true;
        const candidate = conversation as { id?: unknown };
        if (typeof candidate.id !== 'string') return true;
        const fixture = fixtureById.get(candidate.id);
        return !fixture || canonicalFixtureSignature(conversation) !== canonicalFixtureSignature(fixture);
      });
    };
    for (const privateState of [unattributedLegacyPrivateState, ...Object.values(privateStateByOwnerId)]) {
      if (privateState.conversations !== undefined) {
        privateState.conversations = pruneConversations(privateState.conversations);
      }
    }
  }

  return active as T & OwnerScopedPrivateState & Record<string, unknown>;
}
