import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { Poster } from '../data/posters';
import type { AuctionMarketItem, CoOwnAsset } from '../data/tradeHub';
import type { ChatBot, Conversation, Message as ConversationMessage, ConversationBotDeployment } from '../domain';
import type { ListingCondition } from '../contracts/taxonomy';
import { MOCK_CHAT_BOTS, MOCK_CONVERSATIONS } from '../data/mockData';
import { ENABLE_RUNTIME_MOCKS } from '../constants/runtimeFlags';
import { makeStableId } from '../utils/createStableId';
import { setSentryUser } from '../platform/monitoring/sentry';
import { identifyUser, resetIdentity, track } from '../analytics';
import { appStorage } from '../storage/mmkv';
import { updateUserAccountPreferences, fetchAccountPreferences, updateUserPostagePreferences, fetchPostagePreferences, updateUserPersonalisation, fetchUserPersonalisation, updateChatPrivacy, fetchChatPrivacy } from '../services/accountApi';
import { addToCoOwnWatchlist, removeFromCoOwnWatchlist, fetchCoOwnWatchlist } from '../services/marketApi';
import {
  listSavedSearches as listSavedSearchesFromApi,
  upsertSavedSearch as upsertSavedSearchOnApi,
  setSavedSearchAlertsEnabled as setSavedSearchAlertsEnabledOnApi,
  deleteSavedSearch as deleteSavedSearchOnApi,
  type RemoteSavedSearchFilters,
} from '../services/savedSearchesApi';
import type { ChatGroupMembershipEvent } from '../services/realtimeClient';
import {
  fetchSystemBotsFromApi,
  fetchCustomBotsFromApi,
  createCustomBotOnApi,
  updateCustomBotOnApi,
  deleteCustomBotOnApi,
  fetchConversationDeploymentsFromApi,
  publishBotFromApi,
  fetchBotVersionsFromApi,
  rollbackBotFromApi,
  fetchConnectionsFromApi,
  createConnectionFromApi,
  deleteConnectionFromApi,
  reverifyConnectionFromApi,
  fetchAgentRunsFromApi,
  cancelAgentRunFromApi,
  fetchPendingApprovalsFromApi,
  approveRequestFromApi,
  rejectRequestFromApi,
  runPlaygroundFromApi,
  type ProviderConnectionInfo,
  type AgentRunInfo,
  type ApprovalRequestInfo,
  type PlaygroundResult,
} from '../services/botsApi';
import {
  fetchChatBotsFromApi,
  fetchQuickRepliesFromApi,
  createQuickReplyOnApi,
  updateQuickReplyOnApi,
  deleteQuickReplyOnApi,
  muteConversationOnApi,
  unmuteConversationOnApi,
  archiveConversationOnApi,
  unarchiveConversationOnApi,
  pinConversationOnApi,
  setConversationUnreadOnApi,
  acceptMessageRequestOnApi,
  declineMessageRequestOnApi,
  addMessageReactionOnApi,
  removeMessageReactionOnApi,
} from '../services/chatApi';
import { fetchJson } from '../lib/apiClient';
import {
  DEFAULT_BROWSE_FILTERS as BROWSE_FILTER_DEFAULTS,
  activateBrowseContextPatch,
  updateContextPatch,
  resetContextPatch,
} from './browseFilterContexts';
import { queryClient } from '../platform/server/queryClient';
import { clearUserScopedQueryCache } from '../platform/server/clearUserCache';
import { queryKeys } from '../platform/server/queryKeys';
import { fetchMyProfile as fetchMyProfileFromApi, getBlockedUsers, getMutedUsers, getRestrictedUsers } from '../services/profileApi';
import {
  createSupportTicket as createSupportTicketOnApi,
  listSupportTickets as listSupportTicketsFromApi,
  listSupportTicketsForOrder as listSupportTicketsForOrderFromApi,
  updateSupportTicketStatus as updateSupportTicketStatusOnApi,
} from '../services/supportApi';
import {
  createCollection as createCollectionOnApi,
  listCollections as listCollectionsFromApi,
  getCollection as getCollectionFromApi,
  addListingToCollection as addListingToCollectionOnApi,
  removeListingFromCollection as removeListingFromCollectionOnApi,
  updateCollection as updateCollectionOnApi,
  deleteCollectionOnApi,
} from '../services/collectionsApi';
import { fetchSavedList, setSavedListItem } from '../services/savedListsApi';
import { trackListingInteraction } from '../services/listingsApi';

export interface User {
  id: string;
  username: string;
  avatar: string | null;
  handle?: string;
  coverPhoto?: string | null;
  coverVideo?: string | null;
  bio?: string | null;
  location?: string | null;
  gender?: string;
  /** Pronouns for the user (e.g. "she/her", "they/them"). */
  pronouns?: string;
  /** Whether this user is an AI-assisted creator. */
  isAiCreator?: boolean;
  website?: string | null;
  email?: string | null;
  phone?: string | null;
  country?: string | null;
  displayName?: string | null;
  birthday?: string;
  role?: string;
  emailVerified?: boolean;
  twoFactorEnabled?: boolean;
  rating?: number;
  reviewCount?: number;
  isVerified?: boolean;
  /** Identity/KYC verification — separate from email verification. */
  identityVerified?: boolean;
  /** Seller standards verification — separate from email/identity. */
  sellerVerified?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * Quick reply — a reusable message with a separate shortcut title.
 * The title is shown as the chip label; the message is inserted into the composer.
 */
export interface QuickReply {
  id: string;
  title: string;
  message: string;
}

interface ProfileMediaOverride {
  avatar: string | null;
  cover: string | null;
}

interface DraftListing {
  categoryId?: string;
  subcategoryId?: string;
  brand?: string;
  size?: string;
  condition?: string;
  title?: string;
  description?: string;
  price?: string;
  originalPrice?: string;
  photos?: string[];
  mediaDraftItems?: import('../utils/mediaUploadAsset').ListingMediaDraftItem[];
  /** Seller-declared minimum offer as % of list price (0–100) — maps to the
   *  `minOfferPct` create/patch contract field. Stored as the raw input
   *  string so the field round-trips exactly. */
  minOfferPct?: string;
  /** Server-side draft linkage — the listing id returned by the first
   *  successful "Save draft" POST /listings (status 'draft'). Subsequent
   *  saves PATCH the same row so drafts are never duplicated, and Publish
   *  transitions the same row to 'active' instead of creating a twin. */
  serverListingId?: string;
  /** Serialized publication context for the server draft — uploaded media
   *  urls, finalization ids and attached asset ids so a resumed draft never
   *  re-uploads or double-attaches media the server already holds. */
  serverPublication?: import('../services/listingPublication').PublicationContext;
  tags?: string[];
  listingMode?: 'sell_now' | 'co_own' | 'auction';
  shippingMethod?: 'standard' | 'express' | null;
  shippingPayer?: 'buyer' | 'seller' | null;
  startingBid?: string;
  reservePrice?: string;
  auctionDurationHours?: number;
  coOwnEnabled?: boolean;
  shareCountInput?: string;
  sharePriceInput?: string;
  offeringWindowHours?: number;
  authPhotos?: string[];
}

export interface UserLook {
  id: string;
  title: string;
  coverImage: string;
  items: { id: string; label: string; x: number; y: number }[];
  creator: { name: string; avatar?: string };
  likes: number;
  comments: number;
  createdAt: number;
}

interface CreateGroupConversationInput {
  title: string;
  memberIds: string[];
  creatorId?: string;
}

export type BrowseSortOption = 'Recommended' | 'Newest' | 'Price: Low to High' | 'Price: High to Low' | 'Most liked' | 'Ending soon';
type BrowseConditionOption = 'Any' | ListingCondition;

export interface BrowseFilterState {
  query: string;
  sort: BrowseSortOption;
  brands: string[];
  sizes: string[];
  condition: BrowseConditionOption;
  /** Price range filter in GBP. null means no constraint on that bound. */
  priceMin: number | null;
  priceMax: number | null;
  /** "Open to offers" facet — serializes to `acceptsOffers=1` on
   *  GET /listings and /search/listings (migration 378). */
  openToOffers: boolean;
}

export const DEFAULT_BROWSE_FILTERS: BrowseFilterState = BROWSE_FILTER_DEFAULTS;

interface SavedSearch {
  id: string;
  query: string;
  filters: {
    brands: string[];
    sizes: string[];
    condition: BrowseConditionOption;
    sort: BrowseSortOption;
    minPrice?: number;
    maxPrice?: number;
    category?: string;
  };
  alertsEnabled: boolean;
  createdAt: string;
  lastCheckedAt?: string;
  lastMatchCount?: number;
}

export interface SupportTicket {
  id: string;
  orderId: string;
  topicId: string;
  topicLabel: string;
  details: string;
  status: 'open' | 'resolved' | 'closed';
  evidenceMediaUrls?: string[];
  createdAt: number;
  updatedAt: number;
}

// Global address format supporting all countries
interface SavedAddress {
  id?: number;
  name: string;
  // Address lines (Line 1, Line 2 for apartments/suites)
  streetAddress: string; // Primary street address
  apartment?: string;    // Apartment, suite, unit, floor, etc.
  // Location hierarchy
  city: string;        // City / Town / Village
  region?: string;      // State (US), Province (CA), County (UK), Prefecture (JP), etc.
  postalCode: string;  // ZIP (US), Postcode (UK), PIN (IN), etc.
  countryCode: string;   // ISO 3166-1 alpha-2 (e.g., 'US', 'GB', 'IN', 'JP')
  country: string;       // Display name (e.g., 'United States', 'United Kingdom')
  isDefault?: boolean;
}

interface SavedPaymentMethod {
  id?: number;
  type: 'card' | 'bank_account' | 'apple_pay' | 'google_pay';
  label: string;
  details?: string;
  isDefault?: boolean;
}

interface CoOwnComplianceProfile {
  countryCode: string;
  kycVerified: boolean;
  /** UX cache only — the server is the source of truth. Set only after
   *  POST /compliance/consents/accept succeeds; the Co-Own eligibility
   *  gate (RISK_DISCLOSURE_REQUIRED) is satisfied by the user_consents
   *  row, not by this flag. */
  riskDisclosureAccepted: boolean;
  /** Which legal document + version the consent was recorded against. */
  riskDisclosureDocumentId?: string;
  riskDisclosureVersion?: string;
  stableCoinWalletConnected: boolean;
  educationCompleted: boolean;
  dac7Completed?: boolean;
  dac7Tin?: string;
  dac7Country?: string;
}

type CoOwnEligibilityResult = {
  ok: boolean;
  message?: string;
};

type TradeActionResult = {
  ok: boolean;
  message?: string;
  deliveryTriggered?: boolean;
  deliveryListingId?: string;
};

interface AccountPreferences {
  holidayMode: boolean;
  /** Seller-declared return date (ISO-8601) while holiday mode is on. */
  holidayModeUntil?: string | null;
  /** Seller-authored note shown to buyers while away. */
  awayMessage?: string | null;
  privateProfile: boolean;
}

interface PaymentPreferences {
  useBalance: boolean;
}

interface PostagePreferences {
  carrierKey: string;
  freeShipping: boolean;
  bundleDiscount: boolean;
  /** W26-B: integer percent 0–50 off the item subtotal on 2+-item bundles.
   *  0 = no discount even when the switch is on. */
  bundleDiscountPct: number;
  /** W30-A (migration 354): combined-postage opt-in — a same-seller
   *  multi-item checkout bills the group's max single-item quote. */
  combinedPostage: boolean;
}

interface PersonalisationPreferences {
  genderFilter: string[];
  categoriesAndSizesPref: string;
  brandsPref: string;
  membersPref: string;
}

interface CoOwnRuntimeState {
  availableUnits: number;
  holders: number;
  volume24hGBP: number;
  yourUnits: number;
  unitPriceGBP: number;
  unitPriceStable: number;
  marketMovePct24h: number;
  referencePriceGBP: number;
  avgEntryPriceGBP: number;
  realizedProfitGBP: number;
}

interface MarketLedgerEntry {
  id: string;
  timestamp: string;
  channel: 'auction' | 'co-own';
  action: 'bid' | 'win' | 'buy-units' | 'sell-units';
  referenceId: string;
  amountGBP: number;
  units?: number;
  note?: string;
}

const makeLedgerEntry = (
  entry: Omit<MarketLedgerEntry, 'id' | 'timestamp'>
): MarketLedgerEntry => ({
  ...entry,
  id: makeStableId('ml'),
  timestamp: new Date().toISOString(),
});

// P0.12: Derive the per-user conversation state arrays (muted / archived /
// pending message requests) from the hydrated conversation objects. The
// backend now returns `isMuted`, `isArchived` and `requestStatus` on each
// conversation, so these arrays are projections of the canonical state
// rather than independently-maintained local lists.
function deriveConversationStateArrays(conversations: Conversation[]) {
  return {
    mutedConversationIds: conversations
      .filter((c) => c.isMuted === true)
      .map((c) => c.id),
    archivedConversationIds: conversations
      .filter((c) => c.isArchived === true)
      .map((c) => c.id),
    messageRequests: conversations
      .filter((c) => c.requestStatus === 'pending')
      .map((c) => c.id),
  };
}

async function persistLocalAuthSnapshot(
  currentUser: User | null,
  twoFactorEnabled: boolean
) {
  try {
    const {
      clearStoredAuthSnapshot,
      setStoredAuthSnapshot,
    } = await import('../preferences/authSnapshot');

    if (!currentUser) {
      await clearStoredAuthSnapshot();
      return;
    }

    await setStoredAuthSnapshot({
      user: currentUser,
      twoFactorEnabled,
    });
  } catch {
    // Best-effort persistence should not block local state updates.
  }
}

// Collection for organizing saved items (like boards)
export interface Collection {
  id: string;
  name: string;
  description?: string | null;
  itemIds: string[];
  coverImage?: string;
  coverImages?: string[];
  isPrivate?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Outfit {
  id: string;
  name: string;
  itemIds: string[];
  backgroundColor?: string;
  createdAt: number;
  updatedAt: number;
}

interface StoreState {
  // Auth
  currentUser: User | null;
  isAuthenticated: boolean;
  /**
   * One-shot flag set when logout was triggered by an expired/invalid session
   * (refresh-token failure), not by the user. AuthLanding renders an explicit
   * "session expired" notice once and clears it — a forced sign-out must never
   * be a silent redirect.
   */
  sessionExpiredNotice: boolean;
  clearSessionExpiredNotice: () => void;
  login: (user: User) => void;
  logout: (opts?: { sessionExpired?: boolean }) => void;
  updateUserProfile: (updates: Partial<User>) => void;
  fetchMyProfile: () => Promise<void>;
  /**
   * When true, the app has restored an auth snapshot from SecureStore but is
   * waiting for the user to pass biometric authentication before revealing the
   * main app. The BiometricLogin screen clears this flag on success; on
   * failure/cancel it calls logout() which also clears it.
   */
  biometricLoginPending: boolean;
  setBiometricLoginPending: (value: boolean) => void;

  // General app onboarding — first-launch gate.
  // Single source of truth for onboarding completion, persisted via the
  // store's synchronous MMKV storage. OnboardingScreen.isOnboardingComplete
  // reads this flag and migrates the legacy AsyncStorage key
  // (@thryftverse_onboarding_complete) into it for older installs.
  hasCompletedOnboarding: boolean;
  setHasCompletedOnboarding: (value: boolean) => void;

  // Global Interactions
  wishlist: string[]; // array of string item IDs
  toggleWishlist: (id: string) => void;
  isWishlisted: (id: string) => boolean;
  savedProducts: string[];
  toggleSavedProduct: (id: string) => void;
  setSavedProduct: (id: string, saved: boolean) => Promise<{ persisted: boolean }>;
  isSavedProduct: (id: string) => boolean;
  /** Pull the server-canonical wishlist + saved id lists (post-login and
   *  Closet mount). Local-only entries for this device are preserved via a
   *  merge so an offline save never vanishes on hydrate. */
  hydrateSavedLists: () => Promise<void>;
  // Collections (replaces simple saved)
  collections: Collection[];
  createCollection: (name: string, description?: string, isPrivate?: boolean) => string;
  createCollectionOnApi: (name: string, description?: string, isPrivate?: boolean) => Promise<string>;
  loadCollectionsFromApi: () => Promise<void>;
  deleteCollection: (id: string) => void;
  deleteCollectionOnApi: (id: string) => Promise<void>;
  renameCollection: (id: string, name: string) => void;
  updateCollectionOnApi: (id: string, fields: { name?: string; description?: string | null; isPrivate?: boolean }) => Promise<void>;
  addToCollection: (collectionId: string, itemId: string) => void;
  addToCollectionOnApi: (collectionId: string, itemId: string) => Promise<void>;
  removeFromCollection: (collectionId: string, itemId: string) => void;
  removeFromCollectionOnApi: (collectionId: string, itemId: string) => Promise<void>;
  isInCollection: (collectionId: string, itemId: string) => boolean;
  isItemSavedAnywhere: (itemId: string) => boolean;
  getItemCollections: (itemId: string) => Collection[];
  /**
   * One-shot teaching flag for the second save gesture ("Add to a list").
   * Set once the user has opened the collection picker — from any entry
   * point — or explicitly dismissed the hint. Persisted so the teaching
   * toast never nags across sessions.
   */
  hasSeenSaveToListHint: boolean;
  markSaveToListHintSeen: () => void;
  seenPosterIds: string[];
  markPosterSeen: (posterId: string) => void;
  hasSeenPoster: (posterId: string) => boolean;
  savedPosterStoryIds: string[];
  toggleSavedPosterStory: (storyId: string) => void;
  isSavedPosterStory: (storyId: string) => boolean;
  customPosters: Poster[];
  addPoster: (poster: Poster) => void;
  removePoster: (posterId: string) => void;
  customAuctions: AuctionMarketItem[];
  addAuction: (auction: AuctionMarketItem) => void;
  customCoOwns: CoOwnAsset[];
  addCoOwn: (asset: CoOwnAsset) => void;
  coOwnRuntime: Record<string, CoOwnRuntimeState>;
  coOwnCompliance: CoOwnComplianceProfile;
  updateCoOwnCompliance: (updates: Partial<CoOwnComplianceProfile>) => void;
  // @deprecated Advisory-only — do NOT use this to authorise a financial action.
  // Co-Own eligibility is server-authoritative. Use `fetchCoOwnEligibility`
  // (services/marketApi) for the UI disabled state, and rely on the backend's
  // transactional re-evaluation for any money mutation. This client-side check
  // reads tamperable Zustand flags and is retained only for legacy local
  // simulation flows that do not touch real funds.
  checkCoOwnEligibility: (settlementMode?: 'ONEZE') => CoOwnEligibilityResult;
  buyCoOwnUnits: (asset: CoOwnAsset, buyerId: string, units: number) => TradeActionResult;
  sellCoOwnUnits: (asset: CoOwnAsset, sellerId: string, units: number) => TradeActionResult;
  marketLedger: MarketLedgerEntry[];

  // Co-Own asset watchlist
  coOwnWatchlist: string[];
  /** Per-asset watch toggle status: 'pending' while the server request is
   * in flight, 'confirmed' after success, 'failed' on error. Absent means
   * no toggle is in progress. Local state is committed only after server
   * acknowledgment — the UI shows the pending state instead. */
  coOwnWatchStatus: Record<string, 'pending' | 'confirmed' | 'failed'>;
  toggleCoOwnWatch: (assetId: string) => void;
  isCoOwnWatched: (assetId: string) => boolean;
  /** Reconcile local watchlist with the server after login. Fetches the
   * canonical server watchlist and replaces local state so cross-device
   * changes are reflected. Account-isolated: clears on logout. */
  hydrateCoOwnWatchlist: () => Promise<void>;

  // Browse filters/search — context-scoped. Each surface (category browse,
  // search, discovery) owns a bucket keyed by context so filters applied on
  // one surface never leak into another. `browseFilters` always mirrors the
  // ACTIVE context's bucket; `activateBrowseContext` swaps it on focus.
  browseContextKey: string;
  browseFiltersByContext: Record<string, BrowseFilterState>;
  browseFilters: BrowseFilterState;
  activateBrowseContext: (key: string) => void;
  updateBrowseFilters: (updates: Partial<BrowseFilterState>) => void;
  /** Writes a specific context's bucket — for surfaces that push a
   *  destination (saved searches, conversational search) rather than own
   *  the active context. Mirrors into `browseFilters` when the target is
   *  the active context. */
  updateBrowseFiltersForContext: (key: string, updates: Partial<BrowseFilterState>) => void;
  resetBrowseFilters: () => void;

  // Saved searches with alerts
  savedSearches: SavedSearch[];
  addSavedSearch: (search: Omit<SavedSearch, 'id' | 'createdAt'>) => void;
  /** Optimistic remove — rolls back and rejects when the server delete
   *  fails so local state can never diverge from the persisted row. */
  removeSavedSearch: (id: string) => Promise<void>;
  /** Optimistic toggle — rolls back and rejects on server failure. */
  toggleSavedSearchAlerts: (id: string) => Promise<void>;
  updateSavedSearchMeta: (id: string, updates: Partial<Pick<SavedSearch, 'lastCheckedAt' | 'lastMatchCount'>>) => void;
  markAllSavedSearchesSeen: () => void;
  /** Reconcile local saved searches with the server table — server rows
   * become canonical (local `lastCheckedAt`/`lastMatchCount` meta is
   * preserved per id), and local-only entries are backfilled to the API so
   * the server-side matcher can alert on them. Account-isolated: cleared
   * on logout. */
  hydrateSavedSearches: () => Promise<void>;

  // Checkout state
  savedAddress: SavedAddress | null;
  saveAddress: (address: SavedAddress) => void;
  clearSavedAddress: () => void;
  savedPaymentMethod: SavedPaymentMethod | null;
  savePaymentMethod: (paymentMethod: SavedPaymentMethod) => void;
  clearSavedPaymentMethod: () => void;

  // Account security
  twoFactorEnabled: boolean;
  setTwoFactorEnabled: (enabled: boolean) => void;

  // Settings preferences
  accountPreferences: AccountPreferences;
  /** Applies updates optimistically and persists them server-side. Resolves
   *  `true` when the write landed; on failure the previous preferences are
   *  restored and it resolves `false` so callers can render honest
   *  feedback instead of a premature success toast. */
  updateAccountPreferences: (updates: Partial<AccountPreferences>) => Promise<boolean>;
  /** Rehydrate server-canonical account preferences (holidayMode etc.) —
   *  called at login so a stale locally-persisted flag can't diverge from
   *  the server truth that commerce gates on. */
  hydrateAccountPreferences: () => Promise<void>;
  paymentPreferences: PaymentPreferences;
  updatePaymentPreferences: (updates: Partial<PaymentPreferences>) => void;
  postagePreferences: PostagePreferences;
  updatePostagePreferences: (updates: Partial<PostagePreferences>) => void;
  hydratePostagePreferences: () => Promise<void>;
  personalisationPreferences: PersonalisationPreferences;
  /** True when local personalisation choices were made without a session
   *  (the onboarding flow runs before signup) and have not yet been pushed
   *  to the account. `login()` calls `syncPersonalisationPreferences`,
   *  which uploads them; cleared once the server confirms the write. */
  personalisationPendingSync: boolean;
  /** Applies updates optimistically. While unauthenticated the choice is
   *  persisted locally and flagged `personalisationPendingSync` — the
   *  server write is impossible without a session and pretending otherwise
   *  would surface a false "could not save" on every onboarding tap.
   *  Authenticated writes persist server-side; on failure the previous
   *  preferences are restored and it resolves `false` so callers can render
   *  honest feedback instead of a premature success toast. */
  updatePersonalisationPreferences: (updates: Partial<PersonalisationPreferences>) => Promise<boolean>;
  /** Reconciles personalisation after auth: pushes pending local choices
   *  when flagged, otherwise hydrates the server-canonical values so a
   *  returning account's saved preferences survive a reinstall. */
  syncPersonalisationPreferences: () => Promise<void>;

  // Notifications
  notificationCount: number;
  setNotificationCount: (count: number) => void;

  // Selling Draft
  sellDraft: DraftListing;
  updateSellDraft: (updates: Partial<DraftListing>) => void;
  clearSellDraft: () => void;

  // Conversations Inbox
  conversations: Conversation[];
  conversationsLoaded: boolean;
  markConversationsLoaded: () => void;
  availableChatBots: ChatBot[];
  upsertConversation: (conversation: Conversation) => void;
  reconcileGroupMembershipEvent: (event: ChatGroupMembershipEvent) => void;
  markConversationRead: (id: string) => void;
  toggleConversationUnread: (id: string) => Promise<void>;
  archiveConversation: (id: string) => void;
  deleteConversation: (id: string) => void;
  toggleConversationPinned: (id: string) => Promise<void>;
  createGroupConversation: (input: CreateGroupConversationInput) => string;
  deployBotToConversation: (conversationId: string, botId: string) => void;
  undeployBotFromConversation: (conversationId: string, botId: string) => void;
  appendConversationMessage: (conversationId: string, message: ConversationMessage) => void;
  replaceConversationMessages: (conversationId: string, messages: ConversationMessage[]) => void;
  /**
   * Patch a single stored message in place — matched by server `id` or by
   * `clientMessageId` (the stable id that survives the optimistic→confirmed
   * id rename). Used to reconcile send lifecycle (`sending`→`sent`/`failed`/
   * `reconciling`) into the inbox store without touching list order or the
   * conversation preview.
   */
  patchConversationMessage: (
    conversationId: string,
    match: { id?: string; clientMessageId?: string },
    patch: Partial<ConversationMessage>,
  ) => void;
  /**
   * Remove a stored message — used for delete-for-me so a store-driven
   * hydration reset cannot resurrect a row the viewer already deleted.
   */
  removeConversationMessage: (conversationId: string, messageId: string) => void;
  setConversationDraft: (conversationId: string, draft: string) => void;
  addMessageReaction: (conversationId: string, messageId: string, reaction: string) => void;
  removeMessageReaction: (conversationId: string, messageId: string, reaction: string) => void;
  // Chat settings / privacy
  blockedUsers: string[];
  addBlockedUser: (userId: string) => void;
  removeBlockedUser: (userId: string) => void;
  isBlockedUser: (userId: string) => boolean;
  hydrateBlockedUsers: () => Promise<void>;
  setBlockedUsers: (userIds: string[]) => void;
  // Graduated moderation ladder — user-level mute (silent notification
  // suppression) and restrict (DMs to requests, no read receipts back).
  mutedUsers: string[];
  addMutedUser: (userId: string) => void;
  removeMutedUser: (userId: string) => void;
  isMutedUser: (userId: string) => boolean;
  hydrateMutedUsers: () => Promise<void>;
  setMutedUsers: (userIds: string[]) => void;
  restrictedUsers: string[];
  addRestrictedUser: (userId: string) => void;
  removeRestrictedUser: (userId: string) => void;
  isRestrictedUser: (userId: string) => boolean;
  hydrateRestrictedUsers: () => Promise<void>;
  setRestrictedUsers: (userIds: string[]) => void;
  mutedConversationIds: string[];
  toggleMutedConversation: (id: string) => Promise<void>;
  isMutedConversation: (id: string) => boolean;
  // Mirrors a committed restrict/unrestrict onto the conversation payload so
  // surfaces deriving truth from `conversation.isRestricted` update without
  // waiting on an inbox refetch.
  setConversationRestricted: (id: string, restricted: boolean) => void;
  // Same mirror for the block edge.
  setConversationBlocked: (id: string, blocked: boolean) => void;
  // Sweeps a committed moderation edge across every DM with that user —
  // profile-surface mutations don't know which conversation will render the
  // flag next, so all of them stay consistent with the committed op.
  setUserModerationInConversations: (
    userId: string,
    patch: { isBlocked?: boolean; isRestricted?: boolean; isAuthorMuted?: boolean }
  ) => void;
  readReceiptsEnabled: boolean;
  /** Optimistic set + server persist + rollback. The returned promise
   *  rejects after the rollback lands so callers can surface the failure. */
  setReadReceiptsEnabled: (v: boolean) => Promise<void>;
  allowMessagesFrom: 'everyone' | 'following' | 'nobody';
  setAllowMessagesFrom: (v: 'everyone' | 'following' | 'nobody') => Promise<void>;
  archivedConversationIds: string[];
  toggleArchivedConversation: (id: string) => Promise<void>;
  isArchivedConversation: (id: string) => boolean;
  // Message requests
  messageRequests: string[]; // conversationIds that are pending requests
  acceptMessageRequest: (id: string) => Promise<void>;
  declineMessageRequest: (id: string) => Promise<void>;
  isMessageRequest: (id: string) => boolean;
  // Support tickets
  supportTickets: SupportTicket[];
  createSupportTicket: (ticket: Omit<SupportTicket, 'id' | 'status' | 'createdAt' | 'updatedAt'>) => string;
  createSupportTicketOnApi: (ticket: Omit<SupportTicket, 'id' | 'status' | 'createdAt' | 'updatedAt'>) => Promise<string>;
  loadSupportTicketsFromApi: () => Promise<void>;
  loadSupportTicketsForOrderFromApi: (orderId: string) => Promise<void>;
  updateSupportTicketStatus: (id: string, status: SupportTicket['status']) => Promise<void>;
  getSupportTicketsForOrder: (orderId: string) => SupportTicket[];
  // Marketplace chat settings
  offersInChatEnabled: boolean;
  /** Optimistic set + server persist + rollback. The returned promise
   *  rejects after the rollback lands so callers can surface the failure. */
  setOffersInChatEnabled: (v: boolean) => Promise<void>;
  orderUpdatesInChatEnabled: boolean;
  setOrderUpdatesInChatEnabled: (v: boolean) => Promise<void>;
  /** Pull the server-persisted chat privacy settings (read receipts,
   *  allowMessagesFrom, offers/order updates in chat) into local state.
   *  Without this the toggles render defaults, not the persisted truth. */
  hydrateChatPrivacy: () => Promise<void>;
  // Quick replies (persisted to API, locally editable)
  sellerQuickReplies: QuickReply[];
  addSellerQuickReply: (reply: QuickReply) => void;
  updateSellerQuickReply: (index: number, reply: QuickReply) => void;
  removeSellerQuickReply: (index: number) => void;
  buyerQuickReplies: QuickReply[];
  addBuyerQuickReply: (reply: QuickReply) => void;
  updateBuyerQuickReply: (index: number, reply: QuickReply) => void;
  removeBuyerQuickReply: (index: number) => void;
  quickRepliesLoaded: boolean;
  quickRepliesLoadFailed: boolean;
  loadQuickRepliesFromApi: () => Promise<void>;
  addQuickReplyOnApi: (role: 'buyer' | 'seller', title: string, message: string) => Promise<QuickReply>;
  updateQuickReplyOnApi: (role: 'buyer' | 'seller', index: number, title: string, message: string) => Promise<void>;
  removeQuickReplyOnApi: (role: 'buyer' | 'seller', index: number) => Promise<void>;
  // Enabled bots (global)
  enabledBotIds: string[];
  toggleEnabledBot: (botId: string) => void;
  isBotEnabled: (botId: string) => boolean;
  // Custom user bots (backend-backed)
  customBots: ChatBot[];
  createCustomBot: (bot: Omit<ChatBot, 'id' | 'type' | 'creatorId'>) => Promise<string>;
  updateCustomBot: (botId: string, updates: Partial<ChatBot>) => Promise<void>;
  deleteCustomBot: (botId: string) => Promise<void>;
  loadBotsFromApi: () => Promise<void>;
  // Server-backed provider connections
  providerConnections: ProviderConnectionInfo[];
  loadProviderConnections: () => Promise<void>;
  createProviderConnection: (input: {
    provider: 'openai' | 'anthropic' | 'gemini' | 'custom';
    apiKey: string;
    label?: string;
    baseUrl?: string;
  }) => Promise<void>;
  deleteProviderConnection: (connectionId: string) => Promise<string[]>;
  reverifyProviderConnection: (connectionId: string) => Promise<void>;
  // Agent runs (real server-backed execution records)
  agentRuns: AgentRunInfo[];
  loadAgentRuns: (params?: { conversationId?: string; botId?: string; status?: string; limit?: number }) => Promise<void>;
  cancelAgentRun: (runId: string) => Promise<void>;
  // Playground
  playgroundResult: PlaygroundResult | null;
  playgroundLoading: boolean;
  runPlayground: (botId: string, message: string, conversationContext?: Array<{ role: 'user' | 'assistant'; content: string }>) => Promise<void>;
  clearPlayground: () => void;
  // Pending approval requests
  pendingApprovals: ApprovalRequestInfo[];
  loadPendingApprovals: () => Promise<void>;
  approveRequest: (approvalId: string, editedArguments?: Record<string, unknown>) => Promise<void>;
  rejectRequest: (approvalId: string) => Promise<void>;
  // Agent versions
  botVersions: Record<string, Array<{
    id: string;
    versionNumber: number;
    publisherId: string;
    configChecksum: string;
    permissionsChecksum: string;
    publishNotes: string | null;
    createdAt: string;
  }>>;
  publishBot: (botId: string, publishNotes?: string) => Promise<{ versionId: string; versionNumber: number }>;
  loadBotVersions: (botId: string) => Promise<void>;
  rollbackBot: (botId: string, versionId: string) => Promise<void>;
  // Conversation bot deployments (real backend state)
  conversationDeployments: Record<string, ConversationBotDeployment[]>;
  loadConversationDeployments: (conversationId: string) => Promise<void>;
  clearConversationDeployments: (conversationId: string) => void;

  userLooks: UserLook[];
  /** Internal: IDs of looks the current user has liked. */
  __likedLooks?: string[];
  addUserLook: (look: Omit<UserLook, 'id' | 'createdAt'>) => string;
  removeUserLook: (id: string) => void;
  toggleUserLookLike: (lookId: string) => void;
  isUserLookLiked: (lookId: string) => boolean;

  // Profile Uploads
  userAvatar: string | null;
  userCover: string | null;
  profileMediaOverrides: Record<string, ProfileMediaOverride>;
  hydrateProfileMediaOverrides: (overrides: Record<string, ProfileMediaOverride>) => void;
  setProfileMediaOverride: (userId: string, updates: Partial<ProfileMediaOverride>) => void;
  updateUserAvatar: (uri: string) => void;
  updateUserCover: (uri: string) => void;

  // Outfits — user-created styling arrangements from closet items
  outfits: Outfit[];
  addOutfit: (outfit: Outfit) => void;
  removeOutfit: (id: string) => void;

  // Create action sheet
  createSheetVisible: boolean;
  setCreateSheetVisible: (visible: boolean) => void;
}

let savedProductWrite: Promise<void> = Promise.resolve();

export const useStore = create<StoreState>()(
  persist(
    (set, get) => ({
  currentUser: null, // Note: For a real app, load this from secure storage initially
  isAuthenticated: false,
  sessionExpiredNotice: false,
  clearSessionExpiredNotice: () => set({ sessionExpiredNotice: false }),
  biometricLoginPending: false,
  setBiometricLoginPending: (value) => set({ biometricLoginPending: value }),
  hasCompletedOnboarding: false,
  setHasCompletedOnboarding: (value) => set({ hasCompletedOnboarding: value }),
  login: (user) => {
    set({ currentUser: user, isAuthenticated: true });
    persistLocalAuthSnapshot(user, get().twoFactorEnabled);
    // Attach Sentry user context for crash attribution. Only authenticated
    // users receive PII context; non-authenticated users stay unset.
    setSentryUser({
      id: user.id,
      email: user.email ?? undefined,
      username: user.username,
    });
    identifyUser({
      id: user.id,
      email: user.email ?? undefined,
      username: user.username,
    });
    get().hydrateBlockedUsers().catch(() => undefined);
    get().hydrateMutedUsers().catch(() => undefined);
    get().hydrateRestrictedUsers().catch(() => undefined);
    // Chat privacy toggles persist server-side; hydrate so settings renders
    // the saved values rather than defaults on a new device.
    get().hydrateChatPrivacy().catch(() => undefined);
    // U05: Reconcile watchlist with server on login so cross-device
    // changes and account-isolated state are reflected.
    get().hydrateCoOwnWatchlist().catch(() => undefined);
    // Saved searches: pull the server-canonical list and backfill any
    // local-only entries so the server-side matcher covers this account.
    get().hydrateSavedSearches().catch(() => undefined);
    // Saved lists: same adoption pattern — local-only saves (made while
    // logged out or offline) are pushed up so the account owns them.
    get().hydrateSavedLists().catch(() => undefined);
    // Account preferences: holidayMode is persisted locally but the
    // server is authoritative — rehydrate so a stale cached flag can't
    // keep the shop visually paused (or unpaused) after relogin.
    get().hydrateAccountPreferences().catch(() => undefined);
    // Personalisation: guest choices made during onboarding are pushed up
    // when pending; otherwise the account's saved values hydrate over the
    // local defaults.
    get().syncPersonalisationPreferences().catch(() => undefined);
  },
  logout: (opts) => {
    set({ currentUser: null, isAuthenticated: false, twoFactorEnabled: false, biometricLoginPending: false, blockedUsers: [], mutedUsers: [], restrictedUsers: [], coOwnWatchlist: [], coOwnWatchStatus: {}, savedSearches: [], wishlist: [], savedProducts: [], collections: [], sessionExpiredNotice: opts?.sessionExpired === true });
    persistLocalAuthSnapshot(null, false);
    // Centralized session termination (F14): purge the query cache here —
    // the single owner — so settings sign-out, token-expiry and biometric
    // paths all cancel in-flight requests and drop private caches before
    // the next account can observe them. Realtime disconnect is driven by
    // RealtimeProvider watching the auth token.
    clearUserScopedQueryCache();
    // Scrub Sentry user context on logout so subsequent crashes are anonymous.
    setSentryUser(null);
    track('user_logged_out');
    resetIdentity();
  },
  updateUserProfile: (updates) =>
    set((state) => {
      const updatedUser = state.currentUser ? { ...state.currentUser, ...updates } : null;
      return { currentUser: updatedUser };
    }),
  fetchMyProfile: async () => {
    try {
      const profile = await fetchMyProfileFromApi();
      set((state) => ({
        currentUser: state.currentUser
          ? {
              ...state.currentUser,
              username: profile.username,
              displayName: profile.displayName,
              bio: profile.bio,
              pronouns: profile.pronouns ?? undefined,
              gender: profile.gender ?? undefined,
              isAiCreator: profile.isAiCreator ?? undefined,
              location: profile.location,
              website: profile.website,
              phone: profile.phone,
              avatar: profile.avatar,
              coverPhoto: profile.coverPhoto,
              coverVideo: profile.coverVideo,
              email: profile.email,
              role: profile.role,
              emailVerified: profile.emailVerified,
              twoFactorEnabled: profile.twoFactorEnabled,
              identityVerified: profile.identityVerified,
              sellerVerified: profile.sellerVerified,
              createdAt: profile.createdAt,
              updatedAt: profile.updatedAt,
            }
          : null,
        userAvatar: profile.avatar ?? null,
        userCover: profile.coverPhoto ?? null,
        // The top-level 2FA flag mirrors the server payload — without this it
        // stays at its login-time value and security screens render stale
        // state when 2FA was toggled on another device or the web. When the
        // field is absent the previous value is kept rather than clobbered.
        twoFactorEnabled:
          typeof profile.twoFactorEnabled === 'boolean'
            ? profile.twoFactorEnabled
            : state.twoFactorEnabled,
      }));
    } catch {
      // Silently fail; profile will remain as cached or null.
    }
  },

  wishlist: [],
  // Local-first toggle kept synchronous for instant UI. When authenticated,
  // the change is also persisted to the backend and mirrored into the React
  // Query wishlist cache so server-backed readers (useWishlist /
  // useIsWishlisted) never diverge from the local heart state. A failed or
  // unauthenticated sync keeps the local toggle — matching the pre-existing
  // local-only guest behaviour.
  toggleWishlist: (id) => {
    const previous = get().wishlist;
    const isFav = previous.includes(id);
    const next = isFav
      ? previous.filter((fid) => fid !== id)
      : [...previous, id];
    set({ wishlist: next });
    queryClient.setQueryData<string[]>(queryKeys.wishlist.items, next);
    if (!get().isAuthenticated) return;
    // Engagement signal: the heart is the 'like' vocabulary (stored as
    // 'wishlist' — what seller analytics count). The deterministic key means
    // a save/unsave/save cycle still records exactly once.
    if (!isFav) {
      void trackListingInteraction(id, 'like', { idempotencyKey: `like_${id}` })
        .catch(() => undefined);
    }
    void setSavedListItem('wishlist', id, isFav ? 'remove' : 'add')
      .then((itemIds) => {
        set({ wishlist: itemIds });
        queryClient.setQueryData<string[]>(queryKeys.wishlist.items, itemIds);
      })
      .catch(() => {
        // Sync failure keeps the local toggle (offline / guest semantics).
      });
  },
  isWishlisted: (id) => get().wishlist.includes(id),
  savedProducts: [],
  // Compatibility entry point. Interactive surfaces use the awaitable action
  // below to display pending/failure states; all writes share its queue.
  toggleSavedProduct: (id) => {
    void get().setSavedProduct(id, !get().isSavedProduct(id)).catch(() => undefined);
  },
  isSavedProduct: (id) => get().savedProducts.includes(id),
  setSavedProduct: (id, saved) => {
    if (!get().isAuthenticated) {
      set((state) => ({ savedProducts: saved
        ? [...new Set([...state.savedProducts, id])]
        : state.savedProducts.filter((savedId) => savedId !== id) }));
      return Promise.resolve({ persisted: false });
    }
    const accountId = get().currentUser?.id;
    const write = async () => {
      const sameAccount = () => !!accountId && get().isAuthenticated && get().currentUser?.id === accountId;
      if (!sameAccount()) throw new Error('Your session changed. Please try again.');
      const itemIds = await setSavedListItem('saved', id, saved ? 'add' : 'remove');
      if (!sameAccount()) throw new Error('Your session changed. Please try again.');
      if (itemIds.includes(id) !== saved) throw new Error('The saved state could not be confirmed.');
      set({ savedProducts: itemIds });
      return { persisted: true };
    };
    // The endpoint returns the entire list. Serialize writes so an older
    // response cannot replace the results of a newer save on another item.
    const operation = savedProductWrite.then(write, write);
    savedProductWrite = operation.then(() => undefined, () => undefined);
    return operation;
  },
  hydrateSavedLists: async () => {
    if (!get().isAuthenticated) return;
    const [wishlistRes, savedRes] = await Promise.all([
      fetchSavedList('wishlist'),
      fetchSavedList('saved'),
    ]);
    // Adopt local-only entries: saves made while logged out/offline are
    // pushed up so the account owns them, then the union becomes state.
    const adopt = async (list: 'wishlist' | 'saved', serverIds: string[], localIds: string[]) => {
      const serverSet = new Set(serverIds);
      const orphans = localIds.filter((id) => !serverSet.has(id));
      await Promise.all(orphans.map((id) =>
        setSavedListItem(list, id, 'add').catch(() => undefined)));
      return orphans.length > 0
        ? [...serverIds, ...orphans]
        : serverIds;
    };
    const [wishlist, savedProducts] = await Promise.all([
      adopt('wishlist', wishlistRes.itemIds, get().wishlist),
      adopt('saved', savedRes.itemIds, get().savedProducts),
    ]);
    set({ wishlist, savedProducts });
    queryClient.setQueryData<string[]>(queryKeys.wishlist.items, wishlist);
  },
  collections: [],
  createCollection: (name, description, isPrivate) => {
    const id = makeStableId('collection', 9);
    const now = Date.now();
    set((state) => ({
      collections: [
        ...state.collections,
        { id, name, description, isPrivate, itemIds: [], createdAt: now, updatedAt: now },
      ],
    }));
    return id;
  },
  createCollectionOnApi: async (name, description, isPrivate) => {
    const accountId = get().currentUser?.id;
    const apiCollection = await createCollectionOnApi(name, description, isPrivate);
    if (!get().isAuthenticated || !accountId || get().currentUser?.id !== accountId) {
      throw new Error('Your session changed. Please try again.');
    }
    set((state) => ({
      collections: [
        ...state.collections,
        {
          id: apiCollection.id,
          name: apiCollection.name,
          description: apiCollection.description ?? undefined,
          isPrivate: apiCollection.isPrivate,
          itemIds: apiCollection.itemIds,
          coverImages: apiCollection.coverImages ?? [],
          createdAt: new Date(apiCollection.createdAt).getTime(),
          updatedAt: new Date(apiCollection.updatedAt).getTime(),
        },
      ],
    }));
    return apiCollection.id;
  },
  loadCollectionsFromApi: async () => {
    const accountId = get().currentUser?.id;
    const apiCollections = await listCollectionsFromApi();
    if (!get().isAuthenticated || !accountId || get().currentUser?.id !== accountId) {
      throw new Error('Your session changed. Please try again.');
    }
    const remoteIds = new Set(apiCollections.map((collection) => collection.id));
    set((state) => ({
      collections: [
        ...apiCollections.map((c) => ({
          id: c.id,
          name: c.name,
          description: c.description ?? undefined,
          isPrivate: c.isPrivate,
          itemIds: c.itemIds,
          coverImages: c.coverImages ?? [],
          createdAt: new Date(c.createdAt).getTime(),
          updatedAt: new Date(c.updatedAt).getTime(),
        })),
        // Local-id collections (legacy local path / pre-auth creates) aren't
        // server rows — dropping them would silently wipe user-made boards.
        ...state.collections.filter((c) => /^collection_\d+_[A-Za-z0-9]+$/.test(c.id) && !remoteIds.has(c.id)),
      ],
    }));
  },
  deleteCollection: (id) =>
    set((state) => ({
      collections: state.collections.filter((c) => c.id !== id),
    })),
  renameCollection: (id, name) =>
    set((state) => ({
      collections: state.collections.map((c) =>
        c.id === id ? { ...c, name, updatedAt: Date.now() } : c
      ),
    })),
  updateCollectionOnApi: async (id, fields) => {
    await updateCollectionOnApi(id, fields);
    set((state) => ({
      collections: state.collections.map((c) =>
        c.id === id
          ? { ...c, ...fields, updatedAt: Date.now() }
          : c
      ),
    }));
  },
  deleteCollectionOnApi: async (id) => {
    await deleteCollectionOnApi(id);
    set((state) => ({
      collections: state.collections.filter((c) => c.id !== id),
    }));
  },
  addToCollection: (collectionId, itemId) =>
    set((state) => ({
      collections: state.collections.map((c) =>
        c.id === collectionId && !(c.itemIds?.includes(itemId) ?? false)
          ? { ...c, itemIds: [...(c.itemIds ?? []), itemId], updatedAt: Date.now() }
          : c
      ),
    })),
  addToCollectionOnApi: async (collectionId, itemId) => {
    const accountId = get().currentUser?.id;
    await addListingToCollectionOnApi(collectionId, itemId);
    const confirmed = await getCollectionFromApi(collectionId);
    if (!get().isAuthenticated || !accountId || get().currentUser?.id !== accountId) {
      throw new Error('Your session changed. Please try again.');
    }
    if (!confirmed.itemIds.includes(itemId)) throw new Error('Collection membership could not be confirmed.');
    set((state) => ({
      collections: state.collections.map((c) =>
        c.id === collectionId
          ? { ...c, itemIds: confirmed.itemIds, coverImages: confirmed.coverImages ?? [], updatedAt: new Date(confirmed.updatedAt).getTime() }
          : c
      ),
    }));
  },
  removeFromCollection: (collectionId, itemId) =>
    set((state) => ({
      collections: state.collections.map((c) =>
        c.id === collectionId
          ? { ...c, itemIds: (c.itemIds ?? []).filter((id) => id !== itemId), updatedAt: Date.now() }
          : c
      ),
    })),
  removeFromCollectionOnApi: async (collectionId, itemId) => {
    const accountId = get().currentUser?.id;
    await removeListingFromCollectionOnApi(collectionId, itemId);
    const confirmed = await getCollectionFromApi(collectionId);
    if (!get().isAuthenticated || !accountId || get().currentUser?.id !== accountId) {
      throw new Error('Your session changed. Please try again.');
    }
    if (confirmed.itemIds.includes(itemId)) throw new Error('Collection membership could not be confirmed.');
    set((state) => ({
      collections: state.collections.map((c) =>
        c.id === collectionId
          ? { ...c, itemIds: confirmed.itemIds, coverImages: confirmed.coverImages ?? [], updatedAt: new Date(confirmed.updatedAt).getTime() }
          : c
      ),
    }));
  },
  isInCollection: (collectionId, itemId) =>
    get().collections.find((c) => c.id === collectionId)?.itemIds?.includes(itemId) ?? false,
  isItemSavedAnywhere: (itemId) =>
    get().savedProducts.includes(itemId) || get().collections.some((c) => c.itemIds?.includes(itemId) ?? false),
  getItemCollections: (itemId) =>
    get().collections.filter((c) => c.itemIds?.includes(itemId) ?? false),
  hasSeenSaveToListHint: false,
  markSaveToListHintSeen: () => set({ hasSeenSaveToListHint: true }),
  seenPosterIds: [],
  markPosterSeen: (posterId) =>
    set((state) => {
      if (state.seenPosterIds.includes(posterId)) {
        return state;
      }

      return {
        seenPosterIds: [...state.seenPosterIds, posterId],
      };
    }),
  hasSeenPoster: (posterId) => get().seenPosterIds.includes(posterId),
  savedPosterStoryIds: [],
  toggleSavedPosterStory: (storyId) =>
    set((state) => {
      const isSaved = state.savedPosterStoryIds.includes(storyId);
      return {
        savedPosterStoryIds: isSaved
          ? state.savedPosterStoryIds.filter((id) => id !== storyId)
          : [...state.savedPosterStoryIds, storyId],
      };
    }),
  isSavedPosterStory: (storyId) => get().savedPosterStoryIds.includes(storyId),
  customPosters: [],
  addPoster: (poster) =>
    set((state) => ({
      customPosters: [poster, ...state.customPosters],
    })),
  removePoster: (posterId) =>
    set((state) => ({
      customPosters: state.customPosters.filter((poster) => poster.id !== posterId),
    })),
  customAuctions: [],
  addAuction: (auction) =>
    set((state) => ({
      customAuctions: [auction, ...state.customAuctions],
    })),
  customCoOwns: [],
  addCoOwn: (asset) =>
    set((state) => ({
      customCoOwns: [asset, ...state.customCoOwns],
    })),
  coOwnRuntime: {},
  coOwnCompliance: {
    countryCode: 'GB',
    kycVerified: false,
    riskDisclosureAccepted: false,
    stableCoinWalletConnected: false,
    educationCompleted: false,
    dac7Completed: false,
    dac7Tin: undefined,
    dac7Country: undefined,
  },
  updateCoOwnCompliance: (updates) =>
    set((state) => ({
      coOwnCompliance: {
        ...state.coOwnCompliance,
        ...updates,
      },
    })),
  // @deprecated Advisory-only — see interface docstring. Do not use to
  // authorise a financial action. The backend re-evaluates eligibility
  // transactionally before any money mutation.
  checkCoOwnEligibility: (_settlementMode = 'ONEZE') => {
    const c = get().coOwnCompliance;
    if (!c.kycVerified) {
      return { ok: false, message: 'Identity verification (KYC) required' };
    }
    if (!c.riskDisclosureAccepted) {
      return { ok: false, message: 'Risk disclosure must be accepted' };
    }
    if (!c.stableCoinWalletConnected) {
      return { ok: false, message: 'Stablecoin wallet connection required' };
    }
    if (!c.educationCompleted) {
      return { ok: false, message: 'Co-ownership education module required' };
    }
    if (c.dac7Completed === false) {
      return { ok: false, message: 'DAC7 tax information required' };
    }
    return { ok: true };
  },
  buyCoOwnUnits: (asset, buyerId, units) => {
    if (!asset.isOpen) {
      return { ok: false, message: 'Pool currently closed' };
    }

    const requestedUnits = Math.floor(units);
    if (!Number.isFinite(requestedUnits) || requestedUnits <= 0) {
      return { ok: false, message: 'Units must be at least 1' };
    }

    const state = get();
    const runtime = state.coOwnRuntime[asset.id] ?? {
      availableUnits: asset.availableUnits,
      holders: asset.holders,
      volume24hGBP: asset.volume24hGBP,
      yourUnits: asset.yourUnits,
      unitPriceGBP: asset.unitPriceGBP,
      unitPriceStable: asset.unitPriceStable,
      marketMovePct24h: asset.marketMovePct24h,
      referencePriceGBP: asset.unitPriceGBP,
      avgEntryPriceGBP: asset.avgEntryPriceGBP ?? asset.unitPriceGBP,
      realizedProfitGBP: asset.realizedProfitGBP ?? 0,
    };

    if (runtime.availableUnits < requestedUnits) {
      return { ok: false, message: 'Not enough units available' };
    }

    const totalUnits = Math.max(1, asset.totalUnits);
    const executionPriceGBP = runtime.unitPriceGBP;
    const executionPriceStable = runtime.unitPriceStable;
    const totalSpend = requestedUnits * executionPriceGBP;
    const nextYourUnits = runtime.yourUnits + requestedUnits;
    const nextAvgEntry =
      nextYourUnits > 0
        ? (runtime.avgEntryPriceGBP * runtime.yourUnits + executionPriceGBP * requestedUnits) / nextYourUnits
        : executionPriceGBP;

    const impactPct = Math.min(0.15, (requestedUnits / totalUnits) * 0.14);
    const nextUnitPriceGBP = Number((runtime.unitPriceGBP * (1 + impactPct)).toFixed(2));
    const stableRate = runtime.unitPriceGBP > 0
      ? runtime.unitPriceStable / runtime.unitPriceGBP
      : executionPriceStable / Math.max(executionPriceGBP, 0.01);
    const nextUnitPriceStable = Number((nextUnitPriceGBP * stableRate).toFixed(2));
    const referencePrice = Math.max(0.01, runtime.referencePriceGBP);
    const nextMarketMovePct24h = Number(
      (((nextUnitPriceGBP - referencePrice) / referencePrice) * 100).toFixed(1)
    );

    const nextRuntime: CoOwnRuntimeState = {
      availableUnits: runtime.availableUnits - requestedUnits,
      holders: runtime.yourUnits > 0 ? runtime.holders : runtime.holders + 1,
      volume24hGBP: runtime.volume24hGBP + totalSpend,
      yourUnits: nextYourUnits,
      unitPriceGBP: nextUnitPriceGBP,
      unitPriceStable: nextUnitPriceStable,
      marketMovePct24h: nextMarketMovePct24h,
      referencePriceGBP: referencePrice,
      avgEntryPriceGBP: nextAvgEntry,
      realizedProfitGBP: runtime.realizedProfitGBP,
    };
    const deliveryTriggered = nextRuntime.availableUnits === 0 && nextYourUnits >= totalUnits;

    set({
      coOwnRuntime: {
        ...state.coOwnRuntime,
        [asset.id]: nextRuntime,
      },
      marketLedger: [
        makeLedgerEntry({
          channel: 'co-own',
          action: 'buy-units',
          referenceId: asset.id,
          amountGBP: totalSpend,
          units: requestedUnits,
          note: `${buyerId} bought at £${executionPriceGBP.toFixed(2)} per unit`,
        }),
        ...state.marketLedger,
      ],
    });

    return {
      ok: true,
      message: deliveryTriggered
        ? `Purchased ${requestedUnits} unit${requestedUnits === 1 ? '' : 's'} · You now own 100% and delivery has been initiated`
        : `Purchased ${requestedUnits} unit${requestedUnits === 1 ? '' : 's'}`,
      deliveryTriggered,
      deliveryListingId: deliveryTriggered ? asset.listingId : undefined,
    };
  },
  sellCoOwnUnits: (asset, sellerId, units) => {
    if (!asset.isOpen) {
      return { ok: false, message: 'Pool currently closed' };
    }

    // Advisory-only local gate — mirrors the deprecated client flags. The
    // authoritative eligibility check runs on the backend transactionally
    // before any money mutation. Kept so the local simulation surfaces a
    // reason to the user before they hit the server.
    const eligibility = get().checkCoOwnEligibility(asset.settlementMode);
    if (!eligibility.ok) {
      return { ok: false, message: eligibility.message };
    }

    const requestedUnits = Math.floor(units);
    if (!Number.isFinite(requestedUnits) || requestedUnits <= 0) {
      return { ok: false, message: 'Units must be at least 1' };
    }

    const state = get();
    const runtime = state.coOwnRuntime[asset.id] ?? {
      availableUnits: asset.availableUnits,
      holders: asset.holders,
      volume24hGBP: asset.volume24hGBP,
      yourUnits: asset.yourUnits,
      unitPriceGBP: asset.unitPriceGBP,
      unitPriceStable: asset.unitPriceStable,
      marketMovePct24h: asset.marketMovePct24h,
      referencePriceGBP: asset.unitPriceGBP,
      avgEntryPriceGBP: asset.avgEntryPriceGBP ?? asset.unitPriceGBP,
      realizedProfitGBP: asset.realizedProfitGBP ?? 0,
    };

    if (runtime.yourUnits < requestedUnits) {
      return { ok: false, message: 'Not enough units in holdings' };
    }

    const totalUnits = Math.max(1, asset.totalUnits);
    const executionPriceGBP = runtime.unitPriceGBP;
    const totalReceive = requestedUnits * executionPriceGBP;
    const realizedDelta = (executionPriceGBP - runtime.avgEntryPriceGBP) * requestedUnits;

    const nextYourUnits = runtime.yourUnits - requestedUnits;
    const impactPct = Math.min(0.12, (requestedUnits / totalUnits) * 0.12);
    const nextUnitPriceGBP = Number(Math.max(0.05, runtime.unitPriceGBP * (1 - impactPct)).toFixed(2));
    const stableRate = runtime.unitPriceGBP > 0
      ? runtime.unitPriceStable / runtime.unitPriceGBP
      : asset.unitPriceStable / Math.max(asset.unitPriceGBP, 0.01);
    const nextUnitPriceStable = Number((nextUnitPriceGBP * stableRate).toFixed(2));
    const referencePrice = Math.max(0.01, runtime.referencePriceGBP);
    const nextMarketMovePct24h = Number(
      (((nextUnitPriceGBP - referencePrice) / referencePrice) * 100).toFixed(1)
    );

    const nextRuntime: CoOwnRuntimeState = {
      availableUnits: runtime.availableUnits + requestedUnits,
      holders: nextYourUnits === 0 ? Math.max(0, runtime.holders - 1) : runtime.holders,
      volume24hGBP: runtime.volume24hGBP + totalReceive,
      yourUnits: nextYourUnits,
      unitPriceGBP: nextUnitPriceGBP,
      unitPriceStable: nextUnitPriceStable,
      marketMovePct24h: nextMarketMovePct24h,
      referencePriceGBP: referencePrice,
      avgEntryPriceGBP: nextYourUnits > 0 ? runtime.avgEntryPriceGBP : nextUnitPriceGBP,
      realizedProfitGBP: runtime.realizedProfitGBP + realizedDelta,
    };

    set({
      coOwnRuntime: {
        ...state.coOwnRuntime,
        [asset.id]: nextRuntime,
      },
      marketLedger: [
        makeLedgerEntry({
          channel: 'co-own',
          action: 'sell-units',
          referenceId: asset.id,
          amountGBP: totalReceive,
          units: requestedUnits,
          note: `${sellerId} sold at £${executionPriceGBP.toFixed(2)} · realized £${realizedDelta.toFixed(2)}`,
        }),
        ...state.marketLedger,
      ],
    });

    return {
      ok: true,
      message: `Sold ${requestedUnits} unit${requestedUnits === 1 ? '' : 's'} · realized £${realizedDelta.toFixed(2)}`,
    };
  },
  marketLedger: [],

  // Co-Own asset watchlist
  coOwnWatchlist: [],
  coOwnWatchStatus: {},
  toggleCoOwnWatch: (assetId) => {
    const isWatched = get().coOwnWatchlist.includes(assetId);

    // Mark the toggle as pending immediately — the UI shows a pending
    // state so the user knows the action is in flight. Local watchlist
    // membership is NOT committed until the server acknowledges.
    set((state) => ({
      coOwnWatchStatus: { ...state.coOwnWatchStatus, [assetId]: 'pending' },
    }));

    if (isWatched) {
      // Removing from watchlist — wait for server before removing locally
      removeFromCoOwnWatchlist(assetId)
        .then(() => {
          set((state) => ({
            coOwnWatchlist: state.coOwnWatchlist.filter((id) => id !== assetId),
            coOwnWatchStatus: { ...state.coOwnWatchStatus, [assetId]: 'confirmed' },
          }));
        })
        .catch(() => {
          // Server failed — keep the asset in the watchlist, mark as failed
          set((state) => ({
            coOwnWatchStatus: { ...state.coOwnWatchStatus, [assetId]: 'failed' },
          }));
        });
    } else {
      // Adding to watchlist — wait for server before adding locally
      addToCoOwnWatchlist(assetId)
        .then(() => {
          set((state) => ({
            coOwnWatchlist: [...state.coOwnWatchlist, assetId],
            coOwnWatchStatus: { ...state.coOwnWatchStatus, [assetId]: 'confirmed' },
          }));
        })
        .catch(() => {
          // Server failed — asset stays out of the watchlist, mark as failed
          set((state) => ({
            coOwnWatchStatus: { ...state.coOwnWatchStatus, [assetId]: 'failed' },
          }));
        });
    }
  },
  isCoOwnWatched: (assetId) => get().coOwnWatchlist.includes(assetId),
  hydrateCoOwnWatchlist: async () => {
    try {
      const items = await fetchCoOwnWatchlist(200);
      set({
        coOwnWatchlist: items.map((item) => item.id),
        coOwnWatchStatus: {},
      });
    } catch {
      // Keep existing local state as fallback — the user can still
      // browse with their last-known watchlist until reconnection.
    }
  },

  browseContextKey: 'default',
  browseFiltersByContext: {},
  browseFilters: { ...DEFAULT_BROWSE_FILTERS },
  activateBrowseContext: (key) =>
    set((state) => activateBrowseContextPatch(state, key) ?? {}),
  updateBrowseFilters: (updates) =>
    set((state) => updateContextPatch(state, state.browseContextKey, updates)),
  updateBrowseFiltersForContext: (key, updates) =>
    set((state) => updateContextPatch(state, key, updates)),
  resetBrowseFilters: () =>
    set((state) => resetContextPatch(state, state.browseContextKey)),

  // Saved searches — local cache is the render source; every mutation is
  // mirrored to the server (fire-and-forget) so the backend matcher can
  // push `saved_search_match` notifications for `alertsEnabled` searches.
  savedSearches: [],
  addSavedSearch: (search) => {
    // Deduplicate by query string — if same query exists, update it instead
    const normalized = search.query.trim().toLowerCase();
    const existing = get().savedSearches.find(
      (s) => s.query.trim().toLowerCase() === normalized
    );
    const searchId = existing?.id ?? makeStableId('saved_search');
    set((state) => {
      if (existing) {
        return {
          savedSearches: state.savedSearches.map((s) =>
            s.id === existing.id
              ? { ...s, ...search, id: existing.id, createdAt: existing.createdAt }
              : s
          ),
        };
      }
      const newSearch: SavedSearch = {
        ...search,
        id: searchId,
        createdAt: new Date().toISOString(),
      };
      return { savedSearches: [newSearch, ...state.savedSearches] };
    });
    upsertSavedSearchOnApi({
      id: searchId,
      query: search.query,
      filters: search.filters as RemoteSavedSearchFilters,
      alertsEnabled: search.alertsEnabled,
    })
      .then((remote) => {
        // Server dedupe may resolve to a different canonical row (e.g. the
        // same query+filters saved on another device) — adopt its id.
        if (remote.id !== searchId) {
          set((state) => ({
            savedSearches: state.savedSearches.map((s) =>
              s.id === searchId ? { ...s, id: remote.id } : s
            ),
          }));
        }
      })
      .catch(() => {
        // Offline or API failure — the write is captured by the offline
        // queue and the next hydrateSavedSearches reconciles.
      });
  },
  removeSavedSearch: (id) => {
    const index = get().savedSearches.findIndex((s) => s.id === id);
    if (index < 0) return Promise.resolve();
    const removed = get().savedSearches[index];
    set((state) => ({
      savedSearches: state.savedSearches.filter((s) => s.id !== id),
    }));
    return deleteSavedSearchOnApi(id).catch((error) => {
      // Rollback on failure so the UI tells the truth (§11): the server
      // row still exists, so the search must still render. Reinserted at
      // its original position.
      set((state) => {
        const next = [...state.savedSearches];
        next.splice(Math.min(index, next.length), 0, removed);
        return { savedSearches: next };
      });
      throw error;
    });
  },
  toggleSavedSearchAlerts: (id) => {
    const current = get().savedSearches.find((s) => s.id === id);
    if (!current) return Promise.resolve();
    const next = !current.alertsEnabled;
    set((state) => ({
      savedSearches: state.savedSearches.map((s) =>
        s.id === id ? { ...s, alertsEnabled: next } : s
      ),
    }));
    return setSavedSearchAlertsEnabledOnApi(id, next).then(() => undefined).catch((error) => {
      // Rollback on failure — the server still holds the previous value.
      set((state) => ({
        savedSearches: state.savedSearches.map((s) =>
          s.id === id ? { ...s, alertsEnabled: current.alertsEnabled } : s
        ),
      }));
      throw error;
    });
  },
  hydrateSavedSearches: async () => {
    try {
      const remote = await listSavedSearchesFromApi();
      const remoteMapped: SavedSearch[] = remote.map((r) => ({
        id: r.id,
        query: r.query,
        filters: {
          brands: Array.isArray(r.filters?.brands) ? r.filters.brands : [],
          sizes: Array.isArray(r.filters?.sizes) ? r.filters.sizes : [],
          condition:
            typeof r.filters?.condition === 'string'
              ? (r.filters.condition as BrowseConditionOption)
              : 'Any',
          sort:
            typeof r.filters?.sort === 'string'
              ? (r.filters.sort as BrowseSortOption)
              : 'Recommended',
          minPrice: typeof r.filters?.minPrice === 'number' ? r.filters.minPrice : undefined,
          maxPrice: typeof r.filters?.maxPrice === 'number' ? r.filters.maxPrice : undefined,
          category: typeof r.filters?.category === 'string' ? r.filters.category : undefined,
        },
        alertsEnabled: r.alertsEnabled,
        createdAt: r.createdAt,
      }));
      const remoteQueries = new Set(
        remoteMapped.map((r) => r.query.trim().toLowerCase())
      );
      // Local-only searches (created offline or before server persistence
      // existed) are kept and backfilled to the server below.
      const unsynced = get().savedSearches.filter(
        (s) => !remoteQueries.has(s.query.trim().toLowerCase())
      );
      set((state) => {
        const localById = new Map(state.savedSearches.map((s) => [s.id, s]));
        return {
          savedSearches: [
            ...remoteMapped.map((r) => {
              const local = localById.get(r.id);
              return local
                ? { ...r, lastCheckedAt: local.lastCheckedAt, lastMatchCount: local.lastMatchCount }
                : r;
            }),
            ...unsynced,
          ],
        };
      });
      // Backfill local-only entries so the matcher can alert on them too.
      for (const local of unsynced) {
        upsertSavedSearchOnApi({
          id: local.id,
          query: local.query,
          filters: local.filters as RemoteSavedSearchFilters,
          alertsEnabled: local.alertsEnabled,
        }).catch(() => undefined);
      }
    } catch {
      // Keep the local cache — saved searches still render offline.
    }
  },
  updateSavedSearchMeta: (id, updates) =>
    set((state) => ({
      savedSearches: state.savedSearches.map((s) =>
        s.id === id ? { ...s, ...updates } : s
      ),
    })),
  markAllSavedSearchesSeen: () =>
    set((state) => {
      const now = new Date().toISOString();
      return {
        savedSearches: state.savedSearches.map((s) => ({
          ...s,
          lastCheckedAt: now,
          lastMatchCount: 0,
        })),
      };
    }),

  savedAddress: null,
  saveAddress: (address) => set({ savedAddress: address }),
  clearSavedAddress: () => set({ savedAddress: null }),
  savedPaymentMethod: null,
  savePaymentMethod: (paymentMethod) => set({ savedPaymentMethod: paymentMethod }),
  clearSavedPaymentMethod: () => set({ savedPaymentMethod: null }),

  twoFactorEnabled: false,
  setTwoFactorEnabled: (enabled) => {
    set({ twoFactorEnabled: enabled });
    persistLocalAuthSnapshot(get().currentUser, enabled);
  },

  accountPreferences: { holidayMode: false, privateProfile: false },
  updateAccountPreferences: (updates) => {
    const prev = get().accountPreferences;
    set((state) => ({
      accountPreferences: { ...state.accountPreferences, ...updates },
    }));
    return updateUserAccountPreferences(updates)
      .then(() => true)
      .catch(() => {
        // Rollback on failure — restore previous state so the UI stays
        // truthful (same convention as updatePostagePreferences).
        set({ accountPreferences: prev });
        return false;
      });
  },
  hydrateAccountPreferences: async () => {
    try {
      const preferences = await fetchAccountPreferences();
      set({
        accountPreferences: {
          holidayMode: preferences.holidayMode,
          holidayModeUntil: preferences.holidayModeUntil,
          awayMessage: preferences.awayMessage,
          privateProfile: preferences.privateProfile,
        },
      });
    } catch {
      // Keep the locally persisted preferences — the settings surfaces
      // still render and the next login rehydrates.
    }
  },

  paymentPreferences: { useBalance: true },
  updatePaymentPreferences: (updates) =>
    set((state) => ({
      paymentPreferences: { ...state.paymentPreferences, ...updates },
    })),

  postagePreferences: { carrierKey: 'evri', freeShipping: false, bundleDiscount: true, bundleDiscountPct: 0, combinedPostage: false },
  updatePostagePreferences: (updates) => {
    const prev = get().postagePreferences;
    set((state) => ({
      postagePreferences: { ...state.postagePreferences, ...updates },
    }));
    void updateUserPostagePreferences(updates).catch(() => {
      // Rollback on failure — restore previous state so UI stays truthful
      set({ postagePreferences: prev });
    });
  },
  hydratePostagePreferences: async () => {
    try {
      const postage = await fetchPostagePreferences();
      set({ postagePreferences: postage });
    } catch {
      // Silently keep cached/local defaults
    }
  },

  personalisationPreferences: {
    genderFilter: ['Women', 'Men'],
    categoriesAndSizesPref: 'Balanced',
    brandsPref: 'Any',
    membersPref: 'Everyone',
  },
  personalisationPendingSync: false,
  updatePersonalisationPreferences: (updates) => {
    const prev = get().personalisationPreferences;
    set((state) => ({
      personalisationPreferences: { ...state.personalisationPreferences, ...updates },
    }));

    // Guests have no session — /users/me/personalisation would 401. The
    // choice is real either way (it persists locally and feeds guest
    // surfaces); flag it so `syncPersonalisationPreferences` uploads it
    // the moment an account exists.
    if (!get().isAuthenticated) {
      set({ personalisationPendingSync: true });
      return Promise.resolve(true);
    }

    return updateUserPersonalisation(updates)
      .then(() => true)
      .catch(() => {
        // Rollback on failure — restore previous state so the UI stays
        // truthful (same convention as updatePostagePreferences).
        set({ personalisationPreferences: prev });
        return false;
      });
  },
  syncPersonalisationPreferences: async () => {
    if (!get().isAuthenticated) {
      return;
    }
    if (get().personalisationPendingSync) {
      try {
        await updateUserPersonalisation(get().personalisationPreferences);
        set({ personalisationPendingSync: false });
      } catch {
        // Keep the flag — the pending choices retry on the next login.
      }
      return;
    }
    // Nothing pending: the server is canonical, hydrate so a returning
    // account's saved preferences win over local defaults.
    try {
      const remote = await fetchUserPersonalisation();
      set((state) => ({
        personalisationPreferences: {
          genderFilter: remote.genderFilter ?? state.personalisationPreferences.genderFilter,
          categoriesAndSizesPref:
            remote.categoriesAndSizesPref ?? state.personalisationPreferences.categoriesAndSizesPref,
          brandsPref: remote.brandsPref ?? state.personalisationPreferences.brandsPref,
          membersPref: remote.membersPref ?? state.personalisationPreferences.membersPref,
        },
      }));
    } catch {
      // Offline or endpoint failure — keep local values; they are either
      // this account's last synced choices or the defaults.
    }
  },

  notificationCount: ENABLE_RUNTIME_MOCKS ? 3 : 0,
  setNotificationCount: (count) => set({ notificationCount: count }),

  sellDraft: {},
  updateSellDraft: (updates) =>
    set((state) => ({ sellDraft: { ...state.sellDraft, ...updates } })),
  clearSellDraft: () => set({ sellDraft: {} }),

  conversations: ENABLE_RUNTIME_MOCKS ? MOCK_CONVERSATIONS : [],
  conversationsLoaded: ENABLE_RUNTIME_MOCKS,
  markConversationsLoaded: () => set({ conversationsLoaded: true }),
  availableChatBots: ENABLE_RUNTIME_MOCKS ? MOCK_CHAT_BOTS : [],
  upsertConversation: (conversation) =>
    set((state) => {
      const existing = state.conversations.find((item) => item.id === conversation.id);
      let nextConversations: Conversation[];
      if (!existing) {
        nextConversations = [conversation, ...state.conversations];
      } else {
        // Partial realtime events must not clobber existing fields with
        // explicit `undefined` — strip undefined values before merging.
        const defined = Object.fromEntries(
          Object.entries(conversation).filter(([, v]) => v !== undefined),
        ) as Partial<Conversation>;
        const mergedConversation: Conversation = {
          ...existing,
          ...defined,
          participantIds: conversation.participantIds ?? existing.participantIds,
          botIds: conversation.botIds ?? existing.botIds,
          messages: conversation.messages.length ? conversation.messages : existing.messages,
          context: conversation.context ?? existing.context,
        };
        nextConversations = [
          mergedConversation,
          ...state.conversations.filter((item) => item.id !== conversation.id),
        ];
      }

      // P0.12: Re-derive the muted/archived/request arrays from the hydrated
      // conversation fields so they stay in sync with server state.
      return {
        conversations: nextConversations,
        ...deriveConversationStateArrays(nextConversations),
      };
    }),
  reconcileGroupMembershipEvent: (event) =>
    set((state) => ({
      conversations: state.conversations.map((conversation) => {
        if (conversation.id !== event.payload.conversationId) return conversation;
        if (event.type === 'chat.member.role_updated') {
          return {
            ...conversation,
            memberRoles: { ...conversation.memberRoles, [event.payload.memberUserId]: event.payload.newRole },
          };
        }
        if (event.type === 'chat.group.ownership_transferred') {
          const previousOwnerId = conversation.ownerId;
          return {
            ...conversation,
            ownerId: event.payload.newOwnerId,
            memberRoles: {
              ...conversation.memberRoles,
              ...(previousOwnerId ? { [previousOwnerId]: 'admin' as const } : {}),
              [event.payload.newOwnerId]: 'owner' as const,
            },
          };
        }
        const memberId = event.type === 'chat.member.removed'
          ? event.payload.memberUserId
          : event.payload.actorUserId;
        return {
          ...conversation,
          participantIds: (conversation.participantIds ?? []).filter((id) => id !== memberId),
          participantProfiles: conversation.participantProfiles?.filter((profile) => profile.id !== memberId),
          memberRoles: Object.fromEntries(
            Object.entries(conversation.memberRoles ?? {}).filter(([id]) => id !== memberId),
          ),
        };
      }),
    })),
  markConversationRead: (id) => {
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === id ? { ...c, unread: false, markedUnread: false } : c
      ),
    }));
    // P0.7: Fire-and-forget read-receipt to the backend. Don't block the UI
    // and don't surface errors — the next sync reconciles authoritative state.
    void fetchJson<{ ok: true }>(
      '/chat/conversations/' + encodeURIComponent(id) + '/read',
      { method: 'POST' }
    ).catch(() => {
      /* best-effort: ignore — next sync reconciles */
    });
  },
  toggleConversationUnread: (id) => {
    const convo = get().conversations.find((c) => c.id === id);
    const wasUnread = convo ? convo.unread : false;
    const nextUnread = !wasUnread;
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === id ? { ...c, unread: nextUnread, markedUnread: nextUnread } : c
      ),
    }));
    return setConversationUnreadOnApi(id, nextUnread).catch((error) => {
      set((state) => ({
        conversations: state.conversations.map((c) =>
          c.id === id ? { ...c, unread: wasUnread, markedUnread: wasUnread } : c
        ),
      }));
      throw error;
    });
  },
  archiveConversation: (id) =>
    set((state) => ({
      conversations: state.conversations.filter((c) => c.id !== id),
    })),
  deleteConversation: (id) =>
    set((state) => ({
      conversations: state.conversations.filter((c) => c.id !== id),
      // Clean up auxiliary per-conversation state so deleted conversations
      // don't linger in the muted/archived/request lists and inflate badges.
      mutedConversationIds: state.mutedConversationIds.filter((mid) => mid !== id),
      archivedConversationIds: state.archivedConversationIds.filter((aid) => aid !== id),
      messageRequests: state.messageRequests.filter((rid) => rid !== id),
    })),
  toggleConversationPinned: (id) => {
    const convo = get().conversations.find((c) => c.id === id);
    const wasPinned = convo ? Boolean(convo.isPinned) : false;
    const nextPinned = !wasPinned;
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === id ? { ...c, isPinned: nextPinned } : c
      ),
    }));
    return pinConversationOnApi(id, nextPinned).catch((error) => {
      set((state) => ({
        conversations: state.conversations.map((c) =>
          c.id === id ? { ...c, isPinned: wasPinned } : c
        ),
      }));
      throw error;
    });
  },
  setConversationDraft: (conversationId, draft) =>
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === conversationId ? { ...c, draftText: draft || undefined } : c
      ),
    })),
  createGroupConversation: ({ title, memberIds, creatorId }) => {
    const creator = creatorId ?? get().currentUser?.id ?? 'me';
    const uniqueMemberIds = [...new Set([creator, ...memberIds])].filter((id) => id.trim().length > 0);
    const groupTitle = title.trim() || 'New Group';
    const conversationId = makeStableId('g');

    const createdMessage: ConversationMessage = {
      id: `msg_${Date.now()}`,
      senderId: 'system',
      isSystem: true,
      systemTitle: 'Group created',
      text: `${groupTitle} was created.`,
      timestamp: 'just now',
      type: 'system',
      sender: 'system',
    };

    const nextConversation: Conversation = {
      id: conversationId,
      type: 'group',
      title: groupTitle,
      ownerId: creator,
      participantIds: uniqueMemberIds,
      botIds: [],
      lastMessage: createdMessage.text ?? 'Group created',
      lastMessageTime: createdMessage.timestamp,
      unread: false,
      messages: [createdMessage],
    };

    set((state) => ({
      conversations: [nextConversation, ...state.conversations],
    }));

    return conversationId;
  },
  deployBotToConversation: (conversationId, botId) =>
    set((state) => ({
      conversations: state.conversations.map((conversation) => {
        if (conversation.id !== conversationId || conversation.type !== 'group') {
          return conversation;
        }

        const existingBotIds = conversation.botIds ?? [];
        if (existingBotIds.includes(botId)) {
          return conversation;
        }

        const allBots = [...state.availableChatBots, ...state.customBots];
        const bot = allBots.find((item) => item.id === botId);
        const deployedText = bot
          ? `${bot.name} deployed. Try ${bot.commandHint}`
          : 'An agent was connected to this group.';

        const deployedMessage: ConversationMessage = {
          id: makeStableId('msg'),
          senderId: 'system',
          isSystem: true,
          systemTitle: 'Agent deployed',
          text: deployedText,
          timestamp: 'just now',
          type: 'system',
          sender: 'system',
        };

        return {
          ...conversation,
          botIds: [...existingBotIds, botId],
          lastMessage: deployedMessage.text ?? conversation.lastMessage,
          lastMessageTime: deployedMessage.timestamp,
          messages: [...conversation.messages, deployedMessage],
        };
      }),
    })),
  undeployBotFromConversation: (conversationId, botId) =>
    set((state) => ({
      conversations: state.conversations.map((conversation) => {
        if (conversation.id !== conversationId || conversation.type !== 'group') {
          return conversation;
        }

        const nextBotIds = (conversation.botIds ?? []).filter((id) => id !== botId);
        if (nextBotIds.length === (conversation.botIds ?? []).length) {
          return conversation;
        }

        const allBots = [...state.availableChatBots, ...state.customBots];
        const bot = allBots.find((item) => item.id === botId);
        const removedText = bot
          ? `${bot.name} removed from the group.`
          : 'An agent was removed from this group.';

        const removedMessage: ConversationMessage = {
          id: makeStableId('msg'),
          senderId: 'system',
          isSystem: true,
          systemTitle: 'Agent removed',
          text: removedText,
          timestamp: 'just now',
          type: 'system',
          sender: 'system',
        };

        return {
          ...conversation,
          botIds: nextBotIds,
          lastMessage: removedMessage.text ?? conversation.lastMessage,
          lastMessageTime: removedMessage.timestamp,
          messages: [...conversation.messages, removedMessage],
        };
      }),
    })),
  appendConversationMessage: (conversationId, message) =>
    set((state) => ({
      conversations: state.conversations.map((conversation) => {
        if (conversation.id !== conversationId) {
          return conversation;
        }

        // `text` is '' (not undefined) for media/voice-only payloads — a
        // truthy check is required to reach the media fallbacks.
        const nextLastMessage = message.text
          || (message.mediaType === 'image' ? '📷 Photo' : message.mediaType === 'video' ? '🎥 Video' : undefined)
          || (message.type === 'voice' || message.voiceUri ? '🎤 Voice message' : undefined)
          || message.systemTitle
          || (message.offerPrice ? `Offer ${message.offerPrice}` : 'New message');

        return {
          ...conversation,
          lastMessage: nextLastMessage,
          lastMessageTime: message.timestamp,
          messages: [...conversation.messages, message],
        };
      }),
    })),
  replaceConversationMessages: (conversationId, messages) =>
    set((state) => ({
      conversations: state.conversations.map((conversation) => {
        if (conversation.id !== conversationId) {
          return conversation;
        }

        if (!messages.length) {
          return conversation;
        }

        const latestMessage = messages[messages.length - 1];
        const nextLastMessage = latestMessage.text
          || (latestMessage.mediaType === 'image' ? '📷 Photo' : latestMessage.mediaType === 'video' ? '🎥 Video' : undefined)
          || (latestMessage.type === 'voice' || latestMessage.voiceUri ? '🎤 Voice message' : undefined)
          || latestMessage.systemTitle
          || (latestMessage.offerPrice ? `Offer ${latestMessage.offerPrice}` : conversation.lastMessage);

        return {
          ...conversation,
          messages,
          lastMessage: nextLastMessage,
          lastMessageTime: latestMessage.timestamp,
        };
      }),
    })),
  patchConversationMessage: (conversationId, match, patch) =>
    set((state) => ({
      conversations: state.conversations.map((conversation) => {
        if (conversation.id !== conversationId) {
          return conversation;
        }
        let touched = false;
        const nextMessages = conversation.messages.map((msg) => {
          const hit =
            (match.id && msg.id === match.id) ||
            (match.clientMessageId && msg.clientMessageId === match.clientMessageId);
          if (!hit) return msg;
          touched = true;
          return { ...msg, ...patch };
        });
        return touched ? { ...conversation, messages: nextMessages } : conversation;
      }),
    })),
  removeConversationMessage: (conversationId, messageId) =>
    set((state) => ({
      conversations: state.conversations.map((conversation) => {
        if (conversation.id !== conversationId) {
          return conversation;
        }
        const nextMessages = conversation.messages.filter((msg) => msg.id !== messageId);
        return nextMessages.length === conversation.messages.length
          ? conversation
          : { ...conversation, messages: nextMessages };
      }),
    })),
  blockedUsers: [],
  // Set-semantics only — mutation paths know the direction they committed
  // paths know the direction they committed server-side; a blind toggle can
  // invert state when the local set diverged from the server (cross-device
  // writes, hydration lag).
  addBlockedUser: (userId) =>
    set((state) =>
      state.blockedUsers.includes(userId)
        ? {}
        : { blockedUsers: [...state.blockedUsers, userId] }),
  removeBlockedUser: (userId) =>
    set((state) => ({ blockedUsers: state.blockedUsers.filter((id) => id !== userId) })),
  isBlockedUser: (userId) => get().blockedUsers.includes(userId),
  setBlockedUsers: (userIds) => set({ blockedUsers: userIds }),
  hydrateBlockedUsers: async () => {
    try {
      const entries = await getBlockedUsers();
      set({ blockedUsers: entries.map((e) => e.userId) });
    } catch {
      // Best-effort — block list hydration must not block app usage.
    }
  },
  mutedUsers: [],
  // Set-semantics only — mutation paths know the operation they just
  // committed server-side, so they add/remove explicitly. A blind toggle
  // would invert state when the local set has diverged (e.g. restrict was
  // applied on another device and hydration hasn't caught up).
  addMutedUser: (userId) =>
    set((state) =>
      state.mutedUsers.includes(userId)
        ? {}
        : { mutedUsers: [...state.mutedUsers, userId] }),
  removeMutedUser: (userId) =>
    set((state) => ({ mutedUsers: state.mutedUsers.filter((id) => id !== userId) })),
  isMutedUser: (userId) => get().mutedUsers.includes(userId),
  setMutedUsers: (userIds) => set({ mutedUsers: userIds }),
  hydrateMutedUsers: async () => {
    try {
      const entries = await getMutedUsers();
      set({ mutedUsers: entries.map((e) => e.id) });
    } catch {
      // Best-effort — mute list hydration must not block app usage.
    }
  },
  restrictedUsers: [],
  isRestrictedUser: (userId) => get().restrictedUsers.includes(userId),
  addRestrictedUser: (userId) =>
    set((state) =>
      state.restrictedUsers.includes(userId)
        ? {}
        : { restrictedUsers: [...state.restrictedUsers, userId] }),
  removeRestrictedUser: (userId) =>
    set((state) => ({ restrictedUsers: state.restrictedUsers.filter((id) => id !== userId) })),
  setRestrictedUsers: (userIds) => set({ restrictedUsers: userIds }),
  hydrateRestrictedUsers: async () => {
    try {
      const entries = await getRestrictedUsers();
      set({ restrictedUsers: entries.map((e) => e.id) });
    } catch {
      // Best-effort — restrict list hydration must not block app usage.
    }
  },
  mutedConversationIds: [],
  toggleMutedConversation: (id) => {
    const wasMuted = get().mutedConversationIds.includes(id);
    // Optimistic update — flip local state immediately for snappy UX. Also
    // mirror the flag onto the conversation object so the derived arrays
    // (P0.12) stay consistent with the local toggle.
    set((state) => ({
      mutedConversationIds: wasMuted
        ? state.mutedConversationIds.filter((mid) => mid !== id)
        : [...state.mutedConversationIds, id],
      conversations: state.conversations.map((c) =>
        c.id === id ? { ...c, isMuted: !wasMuted } : c
      ),
    }));
    return (wasMuted ? unmuteConversationOnApi(id) : muteConversationOnApi(id)).catch(
      (error) => {
        // Rollback on failure so the UI tells the truth (§11).
        set((state) => ({
          mutedConversationIds: wasMuted
            ? [...state.mutedConversationIds, id]
            : state.mutedConversationIds.filter((mid) => mid !== id),
          conversations: state.conversations.map((c) =>
            c.id === id ? { ...c, isMuted: wasMuted } : c
          ),
        }));
        throw error;
      }
    );
  },
  isMutedConversation: (id) => get().mutedConversationIds.includes(id),
  setConversationRestricted: (id, restricted) =>
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === id ? { ...c, isRestricted: restricted, isAuthorRestricted: restricted } : c
      ),
    })),
  setConversationBlocked: (id, blocked) =>
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === id ? { ...c, isBlocked: blocked } : c
      ),
    })),
  setUserModerationInConversations: (userId, patch) =>
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.type === 'dm' && c.participantIds?.includes(userId)
          ? {
              ...c,
              ...(patch.isBlocked !== undefined ? { isBlocked: patch.isBlocked } : {}),
              ...(patch.isRestricted !== undefined
                ? { isRestricted: patch.isRestricted, isAuthorRestricted: patch.isRestricted }
                : {}),
              ...(patch.isAuthorMuted !== undefined ? { isAuthorMuted: patch.isAuthorMuted } : {}),
            }
          : c
      ),
    })),
  readReceiptsEnabled: true,
  setReadReceiptsEnabled: (v) => {
    const previous = get().readReceiptsEnabled;
    set({ readReceiptsEnabled: v });
    return updateChatPrivacy({ readReceiptsEnabled: v })
      .then(() => undefined)
      .catch((error) => {
        // Revert optimistic state so the UI tells the truth (§11): the setting
        // did not persist server-side. The toggle will visually snap back.
        set({ readReceiptsEnabled: previous });
        throw error;
      });
  },
  allowMessagesFrom: 'everyone',
  setAllowMessagesFrom: (v) => {
    const previous = get().allowMessagesFrom;
    set({ allowMessagesFrom: v });
    return updateChatPrivacy({ allowMessagesFrom: v })
      .then(() => undefined)
      .catch((error) => {
        // Revert optimistic state so the UI tells the truth (§11).
        set({ allowMessagesFrom: previous });
        throw error;
      });
  },
  archivedConversationIds: [],
  toggleArchivedConversation: (id) => {
    const wasArchived = get().archivedConversationIds.includes(id);
    // Optimistic update — flip local state immediately for snappy UX. Also
    // mirror the flag onto the conversation object so the derived arrays
    // (P0.12) stay consistent with the local toggle.
    set((state) => ({
      archivedConversationIds: wasArchived
        ? state.archivedConversationIds.filter((aid) => aid !== id)
        : [...state.archivedConversationIds, id],
      conversations: state.conversations.map((c) =>
        c.id === id ? { ...c, isArchived: !wasArchived } : c
      ),
    }));
    return (wasArchived ? unarchiveConversationOnApi(id) : archiveConversationOnApi(id)).catch(
      (error) => {
        // Rollback on failure so the UI tells the truth (§11).
        set((state) => ({
          archivedConversationIds: wasArchived
            ? [...state.archivedConversationIds, id]
            : state.archivedConversationIds.filter((aid) => aid !== id),
          conversations: state.conversations.map((c) =>
            c.id === id ? { ...c, isArchived: wasArchived } : c
          ),
        }));
        throw error;
      }
    );
  },
  isArchivedConversation: (id) => get().archivedConversationIds.includes(id),
  messageRequests: [],
  acceptMessageRequest: (id) => {
    const wasRequest = get().messageRequests.includes(id);
    // Optimistic update — remove from the pending requests list immediately.
    // Also mirror the status onto the conversation object so the derived
    // arrays (P0.12) stay consistent.
    if (wasRequest) {
      set((state) => ({
        messageRequests: state.messageRequests.filter((rid) => rid !== id),
        conversations: state.conversations.map((c) =>
          c.id === id ? { ...c, requestStatus: 'accepted' } : c
        ),
      }));
    }
    return acceptMessageRequestOnApi(id).catch((error) => {
      // Rollback on failure so the UI tells the truth (§11).
      if (wasRequest) {
        set((state) => ({
          messageRequests: [...state.messageRequests, id],
          conversations: state.conversations.map((c) =>
            c.id === id ? { ...c, requestStatus: 'pending' } : c
          ),
        }));
      }
      throw error;
    });
  },
  declineMessageRequest: (id) => {
    const wasRequest = get().messageRequests.includes(id);
    const previousConversation = get().conversations.find((c) => c.id === id) ?? null;
    // Optimistic update — drop the request and the conversation immediately.
    set((state) => ({
      messageRequests: state.messageRequests.filter((rid) => rid !== id),
      conversations: state.conversations.filter((c) => c.id !== id),
    }));
    return declineMessageRequestOnApi(id).catch((error) => {
      // Rollback on failure so the UI tells the truth (§11).
      set((state) => ({
        messageRequests: wasRequest ? [...state.messageRequests, id] : state.messageRequests,
        conversations: previousConversation
          ? [previousConversation, ...state.conversations]
          : state.conversations,
      }));
      throw error;
    });
  },
  isMessageRequest: (id) => get().messageRequests.includes(id),
  offersInChatEnabled: true,
  setOffersInChatEnabled: (v) => {
    const previous = get().offersInChatEnabled;
    set({ offersInChatEnabled: v });
    return updateChatPrivacy({ offersInChatEnabled: v })
      .then(() => undefined)
      .catch((error) => {
        set({ offersInChatEnabled: previous });
        throw error;
      });
  },
  orderUpdatesInChatEnabled: true,
  setOrderUpdatesInChatEnabled: (v) => {
    const previous = get().orderUpdatesInChatEnabled;
    set({ orderUpdatesInChatEnabled: v });
    return updateChatPrivacy({ orderUpdatesInChatEnabled: v })
      .then(() => undefined)
      .catch((error) => {
        set({ orderUpdatesInChatEnabled: previous });
        throw error;
      });
  },
  hydrateChatPrivacy: async () => {
    try {
      const prefs = await fetchChatPrivacy();
      // Server is the source of truth — overwrite all four fields so a
      // stale persisted snapshot can't outvote what is actually saved.
      set({
        readReceiptsEnabled: prefs.readReceiptsEnabled,
        allowMessagesFrom: prefs.allowMessagesFrom,
        offersInChatEnabled: prefs.offersInChatEnabled,
        orderUpdatesInChatEnabled: prefs.orderUpdatesInChatEnabled,
      });
    } catch {
      // Best-effort — leave persisted/defaults in place when offline.
    }
  },
  sellerQuickReplies: [],
  addSellerQuickReply: (reply) => set((state) => ({
    sellerQuickReplies: [...state.sellerQuickReplies, reply],
  })),
  updateSellerQuickReply: (index, reply) => set((state) => ({
    sellerQuickReplies: state.sellerQuickReplies.map((r, i) => i === index ? reply : r),
  })),
  removeSellerQuickReply: (index) => set((state) => ({
    sellerQuickReplies: state.sellerQuickReplies.filter((_, i) => i !== index),
  })),
  buyerQuickReplies: [],
  quickRepliesLoaded: false,
  quickRepliesLoadFailed: false,
  addBuyerQuickReply: (reply) => set((state) => ({
    buyerQuickReplies: [...state.buyerQuickReplies, reply],
  })),
  updateBuyerQuickReply: (index, reply) => set((state) => ({
    buyerQuickReplies: state.buyerQuickReplies.map((r, i) => i === index ? reply : r),
  })),
  removeBuyerQuickReply: (index) => set((state) => ({
    buyerQuickReplies: state.buyerQuickReplies.filter((_, i) => i !== index),
  })),
  loadQuickRepliesFromApi: async () => {
    try {
      const apiReplies = await fetchQuickRepliesFromApi();
      // sortOrder is the server's display contract — honour it rather than
      // trusting array order, so the rendered list always matches the order
      // the composer quick-reply rail will show.
      const ordered = [...apiReplies].sort((a, b) => a.sortOrder - b.sortOrder);
      const sellerReplies: QuickReply[] = [];
      const buyerReplies: QuickReply[] = [];
      for (const r of ordered) {
        const reply: QuickReply = { id: r.id, title: r.title, message: r.body };
        if (r.role === 'seller') sellerReplies.push(reply);
        else buyerReplies.push(reply);
      }
      // Server is the source of truth — replace wholesale, including empty lists.
      set({
        sellerQuickReplies: sellerReplies,
        buyerQuickReplies: buyerReplies,
        quickRepliesLoaded: true,
        quickRepliesLoadFailed: false,
      });
    } catch {
      set({ quickRepliesLoadFailed: true });
      throw new Error('Quick replies could not be loaded');
    }
  },
  addQuickReplyOnApi: async (role, title, message) => {
    const created = await createQuickReplyOnApi({ role, title, body: message });
    const reply: QuickReply = { id: created.id, title: created.title, message: created.body };
    if (role === 'seller') {
      get().addSellerQuickReply(reply);
    } else {
      get().addBuyerQuickReply(reply);
    }
    return reply;
  },
  updateQuickReplyOnApi: async (role, index, title, message) => {
    const replies = role === 'seller' ? get().sellerQuickReplies : get().buyerQuickReplies;
    const existing = replies[index];
    if (!existing) throw new Error('Quick reply not found');
    await updateQuickReplyOnApi(existing.id, { title, body: message });
    const reply: QuickReply = { ...existing, title, message };
    if (role === 'seller') {
      get().updateSellerQuickReply(index, reply);
    } else {
      get().updateBuyerQuickReply(index, reply);
    }
  },
  removeQuickReplyOnApi: async (role, index) => {
    const replies = role === 'seller' ? get().sellerQuickReplies : get().buyerQuickReplies;
    const existing = replies[index];
    if (!existing) throw new Error('Quick reply not found');
    await deleteQuickReplyOnApi(existing.id);
    if (role === 'seller') {
      get().removeSellerQuickReply(index);
    } else {
      get().removeBuyerQuickReply(index);
    }
  },
  supportTickets: [],
  createSupportTicket: (ticket) => {
    const id = makeStableId('ticket', 9);
    const now = Date.now();
    set((state) => ({
      supportTickets: [
        ...state.supportTickets,
        { ...ticket, id, status: 'open', createdAt: now, updatedAt: now },
      ],
    }));
    return id;
  },
  createSupportTicketOnApi: async (ticket) => {
    const apiTicket = await createSupportTicketOnApi(
      ticket.orderId,
      ticket.topicId,
      ticket.topicLabel,
      ticket.details,
      ticket.evidenceMediaUrls
    );
    set((state) => ({
      supportTickets: [
        ...state.supportTickets,
        {
          ...ticket,
          id: apiTicket.id,
          status: apiTicket.status as SupportTicket['status'],
          evidenceMediaUrls: apiTicket.evidenceMediaUrls,
          createdAt: new Date(apiTicket.createdAt).getTime(),
          updatedAt: new Date(apiTicket.updatedAt).getTime(),
        },
      ],
    }));
    return apiTicket.id;
  },
  loadSupportTicketsFromApi: async () => {
    const tickets = await listSupportTicketsFromApi();
    set(() => ({
      supportTickets: tickets.map((t) => ({
        id: t.id,
        orderId: t.orderId,
        topicId: t.topicId,
        topicLabel: t.topicLabel,
        details: t.details,
        status: t.status as SupportTicket['status'],
        evidenceMediaUrls: t.evidenceMediaUrls,
        createdAt: new Date(t.createdAt).getTime(),
        updatedAt: new Date(t.updatedAt).getTime(),
      })),
    }));
  },
  loadSupportTicketsForOrderFromApi: async (orderId) => {
    const tickets = await listSupportTicketsForOrderFromApi(orderId);
    set((state) => {
      const existingOther = state.supportTickets.filter((t) => t.orderId !== orderId);
      const incoming = tickets.map((t) => ({
        id: t.id,
        orderId: t.orderId,
        topicId: t.topicId,
        topicLabel: t.topicLabel,
        details: t.details,
        status: t.status as SupportTicket['status'],
        evidenceMediaUrls: t.evidenceMediaUrls,
        createdAt: new Date(t.createdAt).getTime(),
        updatedAt: new Date(t.updatedAt).getTime(),
      }));
      return { supportTickets: [...existingOther, ...incoming] };
    });
  },
  updateSupportTicketStatus: async (id, status) => {
    await updateSupportTicketStatusOnApi(id, status);
    set((state) => ({
      supportTickets: state.supportTickets.map((t) =>
        t.id === id ? { ...t, status, updatedAt: Date.now() } : t
      ),
    }));
  },
  getSupportTicketsForOrder: (orderId) =>
    get().supportTickets.filter((t) => t.orderId === orderId),
  enabledBotIds: [],
  toggleEnabledBot: (botId) =>
    set((state) => {
      const isEnabled = state.enabledBotIds.includes(botId);
      return {
        enabledBotIds: isEnabled
          ? state.enabledBotIds.filter((id) => id !== botId)
          : [...state.enabledBotIds, botId],
      };
    }),
  isBotEnabled: (botId) => get().enabledBotIds.includes(botId),

  customBots: [],
  createCustomBot: async (bot) => {
    const result = await createCustomBotOnApi({
      name: bot.name,
      slug: bot.slug,
      description: bot.description,
      commandHint: bot.commandHint,
      category: bot.category,
      permissions: bot.permissions,
      icon: bot.icon,
      isDraft: bot.isDraft,
      agentConfig: bot.agentConfig,
      providerConnectionId: bot.providerConnectionId ?? undefined,
    });

    const newBot: ChatBot = {
      ...bot,
      id: result.id,
      type: 'custom',
      creatorId: get().currentUser?.id ?? 'me',
      ownerId: get().currentUser?.id ?? 'me',
      status: result.status as ChatBot['status'],
      runtimeMode: result.runtimeMode,
    };

    set((state) => ({
      customBots: [...state.customBots, newBot],
      enabledBotIds: [...state.enabledBotIds, result.id],
    }));

    return result.id;
  },
  updateCustomBot: async (botId, updates) => {
    await updateCustomBotOnApi(botId, {
      name: updates.name,
      description: updates.description,
      commandHint: updates.commandHint,
      category: updates.category,
      permissions: updates.permissions,
      icon: updates.icon,
      isDraft: updates.isDraft,
      status: updates.status,
      runtimeMode: updates.runtimeMode,
      agentConfig: updates.agentConfig,
      ...(updates.providerConnectionId !== undefined
        ? { providerConnectionId: updates.providerConnectionId }
        : {}),
    });

    set((state) => ({
      customBots: state.customBots.map((b) =>
        b.id === botId && b.type === 'custom' ? { ...b, ...updates } : b
      ),
    }));
  },
  deleteCustomBot: async (botId) => {
    await deleteCustomBotOnApi(botId);

    set((state) => ({
      customBots: state.customBots.filter((b) => b.id !== botId),
      enabledBotIds: state.enabledBotIds.filter((id) => id !== botId),
      conversations: state.conversations.map((c) =>
        c.botIds?.includes(botId)
          ? { ...c, botIds: c.botIds.filter((id) => id !== botId) }
          : c
      ),
    }));
  },
  loadBotsFromApi: async () => {
    try {
      const [systemBots, customBots] = await Promise.all([
        fetchChatBotsFromApi(),
        fetchCustomBotsFromApi(),
      ]);

      set(() => ({
        availableChatBots: systemBots,
        customBots,
      }));
    } catch {
      // If API fails, keep existing persisted state as fallback
    }
  },
  providerConnections: [],
  loadProviderConnections: async () => {
    try {
      const connections = await fetchConnectionsFromApi();
      set({ providerConnections: connections });
    } catch {
      // Non-fatal
    }
  },
  createProviderConnection: async (input) => {
    const result = await createConnectionFromApi(input);
    set((state) => ({
      providerConnections: [...state.providerConnections, result.connection],
    }));
  },
  deleteProviderConnection: async (connectionId) => {
    const result = await deleteConnectionFromApi(connectionId);
    set((state) => ({
      providerConnections: state.providerConnections.filter((c) => c.id !== connectionId),
    }));
    return result.affectedAgents;
  },
  reverifyProviderConnection: async (connectionId) => {
    const result = await reverifyConnectionFromApi(connectionId);
    set((state) => ({
      providerConnections: state.providerConnections.map((c) =>
        c.id === connectionId ? result.connection : c
      ),
    }));
  },
  agentRuns: [],
  loadAgentRuns: async (params) => {
    try {
      const runs = await fetchAgentRunsFromApi(params);
      set({ agentRuns: runs });
    } catch {
      // Non-fatal
    }
  },
  cancelAgentRun: async (runId) => {
    await cancelAgentRunFromApi(runId);
    set((state) => ({
      agentRuns: state.agentRuns.map((r) =>
        r.id === runId ? { ...r, status: 'cancelled' as const } : r
      ),
    }));
  },
  playgroundResult: null,
  playgroundLoading: false,
  runPlayground: async (botId, message, conversationContext) => {
    set({ playgroundLoading: true });
    try {
      const result = await runPlaygroundFromApi(botId, message, conversationContext);
      set({ playgroundResult: result, playgroundLoading: false });
    } catch (error) {
      set({ playgroundLoading: false });
      throw error;
    }
  },
  clearPlayground: () => {
    set({ playgroundResult: null });
  },
  pendingApprovals: [],
  loadPendingApprovals: async () => {
    try {
      const approvals = await fetchPendingApprovalsFromApi();
      set({ pendingApprovals: approvals });
    } catch {
      // Non-fatal
    }
  },
  approveRequest: async (approvalId, editedArguments) => {
    await approveRequestFromApi(approvalId, editedArguments);
    set((state) => ({
      pendingApprovals: state.pendingApprovals.filter((a) => a.id !== approvalId),
    }));
  },
  rejectRequest: async (approvalId) => {
    await rejectRequestFromApi(approvalId);
    set((state) => ({
      pendingApprovals: state.pendingApprovals.filter((a) => a.id !== approvalId),
    }));
  },
  botVersions: {},
  publishBot: async (botId, publishNotes) => {
    const result = await publishBotFromApi(botId, publishNotes);
    // Update the bot's draft status in the store
    set((state) => ({
      customBots: state.customBots.map((b) =>
        b.id === botId ? { ...b, isDraft: false } : b
      ),
    }));
    // Reload versions
    await get().loadBotVersions(botId);
    return { versionId: result.versionId, versionNumber: result.versionNumber };
  },
  loadBotVersions: async (botId) => {
    try {
      const versions = await fetchBotVersionsFromApi(botId);
      set((state) => ({
        botVersions: {
          ...state.botVersions,
          [botId]: versions,
        },
      }));
    } catch {
      // Non-fatal
    }
  },
  rollbackBot: async (botId, versionId) => {
    await rollbackBotFromApi(botId, versionId);
    // Reload the bot and its versions
    await get().loadBotsFromApi();
    await get().loadBotVersions(botId);
  },
  conversationDeployments: {},
  loadConversationDeployments: async (conversationId) => {
    try {
      const deployments = await fetchConversationDeploymentsFromApi(conversationId);
      set((state) => ({
        conversationDeployments: {
          ...state.conversationDeployments,
          [conversationId]: deployments,
        },
      }));
    } catch {
      // Non-fatal — keep existing state
    }
  },
  clearConversationDeployments: (conversationId) => {
    set((state) => {
      const next = { ...state.conversationDeployments };
      delete next[conversationId];
      return { conversationDeployments: next };
    });
  },

  addMessageReaction: (conversationId, messageId, reaction) => {
    set((state) => ({
      conversations: state.conversations.map((conversation) => {
        if (conversation.id !== conversationId) return conversation;
        return {
          ...conversation,
          messages: conversation.messages.map((msg) => {
            if (msg.id !== messageId) return msg;
            const reactions = msg.reactions ? [...msg.reactions] : [];
            const existing = reactions.find((r) => r.emoji === reaction);
            const currentUserId = state.currentUser?.id ?? 'me';
            if (existing) {
              if (!existing.userIds.includes(currentUserId)) {
                existing.userIds.push(currentUserId);
              }
            } else {
              reactions.push({ emoji: reaction, userIds: [currentUserId] });
            }
            return { ...msg, reactions };
          }),
        };
      }),
    }));
    // P0.9: Persist the reaction to the backend. Fire-and-forget — on error
    // we log but do NOT roll back the optimistic mutation; the next sync
    // reconciles authoritative state.
    void addMessageReactionOnApi(conversationId, messageId, reaction).catch((error) => {
      console.warn('[store] addMessageReaction API failed', { conversationId, messageId, reaction, error });
    });
  },
  removeMessageReaction: (conversationId, messageId, reaction) => {
    set((state) => ({
      conversations: state.conversations.map((conversation) => {
        if (conversation.id !== conversationId) return conversation;
        return {
          ...conversation,
          messages: conversation.messages.map((msg) => {
            if (msg.id !== messageId || !msg.reactions) return msg;
            const currentUserId = state.currentUser?.id ?? 'me';
            return {
              ...msg,
              reactions: msg.reactions
                .map((r) =>
                  r.emoji === reaction
                    ? { ...r, userIds: r.userIds.filter((id) => id !== currentUserId) }
                    : r
                )
                .filter((r) => r.userIds.length > 0),
            };
          }),
        };
      }),
    }));
    // P0.9: Persist the removal to the backend. Fire-and-forget — on error
    // we log but do NOT roll back the optimistic mutation; the next sync
    // reconciles authoritative state.
    void removeMessageReactionOnApi(conversationId, messageId, reaction).catch((error) => {
      console.warn('[store] removeMessageReaction API failed', { conversationId, messageId, reaction, error });
    });
  },

  userAvatar: null,
  userCover: null,
  profileMediaOverrides: {},
  hydrateProfileMediaOverrides: (overrides) =>
    set({
      profileMediaOverrides: overrides,
    }),
  setProfileMediaOverride: (userId, updates) =>
    set((state) => {
      const normalizedUserId = userId.trim();
      if (!normalizedUserId) {
        return state;
      }

      const existing = state.profileMediaOverrides[normalizedUserId] ?? {
        avatar: null,
        cover: null,
      };

      return {
        profileMediaOverrides: {
          ...state.profileMediaOverrides,
          [normalizedUserId]: {
            ...existing,
            ...updates,
          },
        },
      };
    }),
  updateUserAvatar: (uri) =>
    set((state) => {
      const userId = state.currentUser?.id;
      if (!userId) {
        return { userAvatar: uri };
      }
      const nextOverrides = { ...state.profileMediaOverrides };
      const existing = nextOverrides[userId] ?? { avatar: null, cover: null };
      nextOverrides[userId] = { ...existing, avatar: uri };
      return {
        userAvatar: uri,
        profileMediaOverrides: nextOverrides,
      };
    }),

  userLooks: [],
  addUserLook: (look) => {
    const id = makeStableId('look');
    const now = Date.now();
    set((state) => ({
      userLooks: [{ ...look, id, createdAt: now }, ...state.userLooks],
    }));
    return id;
  },
  removeUserLook: (id) =>
    set((state) => ({
      userLooks: state.userLooks.filter((l) => l.id !== id),
    })),
  toggleUserLookLike: (lookId) =>
    set((state) => {
      const likedSet = new Set<string>(state.__likedLooks ?? []);
      if (likedSet.has(lookId)) {
        likedSet.delete(lookId);
      } else {
        likedSet.add(lookId);
      }
      return { __likedLooks: Array.from(likedSet) };
    }),
  isUserLookLiked: (lookId) => {
    const likedSet = new Set<string>(get().__likedLooks ?? []);
    return likedSet.has(lookId);
  },

  updateUserCover: (uri) =>
    set((state) => {
      const userId = state.currentUser?.id;
      if (!userId) {
        return { userCover: uri };
      }
      const nextOverrides = { ...state.profileMediaOverrides };
      const existing = nextOverrides[userId] ?? { avatar: null, cover: null };
      nextOverrides[userId] = { ...existing, cover: uri };
      return {
        userCover: uri,
        profileMediaOverrides: nextOverrides,
      };
    }),

  outfits: [],
  addOutfit: (outfit) =>
    set((state) => ({
      outfits: [outfit, ...state.outfits],
    })),
  removeOutfit: (id) =>
    set((state) => ({
      outfits: state.outfits.filter((o) => o.id !== id),
    })),

  createSheetVisible: false,
  setCreateSheetVisible: (visible) => set({ createSheetVisible: visible }),
}),
    {
      name: 'thryftverse-store',
      storage: createJSONStorage(() => ({
        getItem: (name: string): string | null => {
          const raw = appStorage.getString(name);
          return raw === undefined ? null : raw;
        },
        setItem: (name: string, value: string): void => {
          appStorage.set(name, value);
        },
        removeItem: (name: string): void => {
          appStorage.remove(name);
        },
      })),
      version: 4,
      migrate: (persistedState, version) => {
        let state = { ...(persistedState as Partial<StoreState>) };
        if (version < 2 && ENABLE_RUNTIME_MOCKS && state.conversations) {
          state = {
            ...state,
            conversations: state.conversations.map((conversation) => {
              if (conversation.participantProfiles?.length) return conversation;
              const canonicalMock = MOCK_CONVERSATIONS.find((item) => item.id === conversation.id);
              return canonicalMock?.participantProfiles?.length
                ? { ...conversation, participantProfiles: canonicalMock.participantProfiles }
                : conversation;
            }),
          };
        }
        if (version < 3) {
          delete state.savedPaymentMethod;
        }
        // v4: migrate quick replies from string[] to QuickReply[]
        if (version < 4) {
          const migrateReplies = (replies: unknown): QuickReply[] => {
            if (!Array.isArray(replies)) return [];
            return replies.map((item, i) => {
              if (typeof item === 'string') {
                return { id: `qr-migrated-${i}-${Date.now()}`, title: item.slice(0, 30), message: item };
              }
              return item as QuickReply;
            });
          };
          state = {
            ...state,
            sellerQuickReplies: migrateReplies(state.sellerQuickReplies),
            buyerQuickReplies: migrateReplies(state.buyerQuickReplies),
          };
        }
        return state;
      },
      partialize: (state) => ({
        // Only persist user-critical data, not transient UI state
        hasCompletedOnboarding: state.hasCompletedOnboarding,
        wishlist: state.wishlist,
        savedProducts: state.savedProducts,
        collections: state.collections,
        hasSeenSaveToListHint: state.hasSeenSaveToListHint,
        seenPosterIds: state.seenPosterIds,
        savedPosterStoryIds: state.savedPosterStoryIds,
        customPosters: state.customPosters,
        conversations: state.conversations,
        savedSearches: state.savedSearches,
        savedAddress: state.savedAddress,
        // Provider-backed payment methods are rehydrated after authentication.
        // Persisting this projection could resurrect a detached legacy card.
        twoFactorEnabled: state.twoFactorEnabled,
        notificationCount: state.notificationCount,
        userAvatar: state.userAvatar,
        userCover: state.userCover,
        profileMediaOverrides: state.profileMediaOverrides,
        sellDraft: state.sellDraft,
        accountPreferences: state.accountPreferences,
        paymentPreferences: state.paymentPreferences,
        postagePreferences: state.postagePreferences,
        personalisationPreferences: state.personalisationPreferences,
        personalisationPendingSync: state.personalisationPendingSync,
        blockedUsers: state.blockedUsers,
        mutedUsers: state.mutedUsers,
        restrictedUsers: state.restrictedUsers,
        coOwnWatchlist: state.coOwnWatchlist,
        mutedConversationIds: state.mutedConversationIds,
        readReceiptsEnabled: state.readReceiptsEnabled,
        allowMessagesFrom: state.allowMessagesFrom,
        archivedConversationIds: state.archivedConversationIds,
        messageRequests: state.messageRequests,
        offersInChatEnabled: state.offersInChatEnabled,
        orderUpdatesInChatEnabled: state.orderUpdatesInChatEnabled,
        sellerQuickReplies: state.sellerQuickReplies,
        buyerQuickReplies: state.buyerQuickReplies,
        enabledBotIds: state.enabledBotIds,
        customBots: state.customBots,
        supportTickets: state.supportTickets,
        outfits: state.outfits,
      }),
    },
  ),
);

/**
 * Guest mode selector — returns true when the user is not authenticated
 * (no currentUser and isAuthenticated is false). Used by the tab navigator,
 * HomeScreen, SellScreen, and other surfaces to gate account-bound actions
 * behind the soft signup wall while allowing browse-only access.
 */
export function useIsGuest(): boolean {
  return useStore((s) => !s.currentUser && !s.isAuthenticated);
}
