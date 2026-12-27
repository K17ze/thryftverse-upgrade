import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { Poster } from '../data/posters';
import type { AuctionMarketItem, CoOwnAsset } from '../data/tradeHub';
import type { ChatBot, Conversation, Message as ConversationMessage, ConversationBotDeployment } from '../domain';
import type { ListingCondition } from '../contracts/taxonomy';
import type { Listing } from '../services/listingsApi';
import { MOCK_CHAT_BOTS, MOCK_CONVERSATIONS } from '../data/mockData';
import { ENABLE_RUNTIME_MOCKS, MOCK_MODE } from '../constants/runtimeFlags';
import {
  getStorePersistenceName,
  mergePersistedStoreState,
  transitionOwnerScopedPrivateState,
  type AccountPrivateState,
} from './storePersistence';
import { getAccountScope, isAccountScopeCurrent, setAccountScope, subscribeAccountScope, type AccountScope } from '../lib/accountScope';
import { makeStableId } from '../utils/createStableId';
import { savedSearchFilterSignature, savedSearchIdentityKey, savedSearchQueryKey } from '../utils/savedSearchIdentity';
import { setSentryUser } from '../platform/monitoring/sentry';
import { identifyUser, resetIdentity, track } from '../analytics';
import { appStorage } from '../storage/mmkv';
import { updateUserAccountPreferences, fetchAccountPreferences, updateUserPostagePreferences, fetchPostagePreferences, updateUserPersonalisation, fetchUserPersonalisation, updateChatPrivacy, fetchChatPrivacy, fetchMutedWords, updateMutedWords } from '../services/accountApi';
import { addToCoOwnWatchlist, removeFromCoOwnWatchlist, fetchCoOwnWatchlist } from '../services/marketApi';
import {
  listSavedSearches as listSavedSearchesFromApi,
  upsertSavedSearch as upsertSavedSearchOnApi,
  setSavedSearchAlertsEnabled as setSavedSearchAlertsEnabledOnApi,
  setSavedSearchPinned as setSavedSearchPinnedOnApi,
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
  reorderCollectionItems,
  updateCollection as updateCollectionOnApi,
  deleteCollectionOnApi,
} from '../services/collectionsApi';
import { fetchSavedList, fetchWishlistMembership, setSavedListItem, writeWishlistMembership, type SavedListResult } from '../services/savedListsApi';
import { trackListingInteraction, type ListingReturnPolicyInput } from '../services/listingsApi';
import { parseApiError } from '../lib/apiClient';
import { OFFLINE_WRITE_QUEUED_CODE, useOfflineQueue } from '../lib/offlineQueue';
import { namespaceT } from '../i18n/i18n';
import { upsertSupportTicket } from './supportTicketCache';

// Saved-search network mutations and hydration are ordered per account-scope
// generation. A hydration that overlaps an optimistic change must not publish
// its older snapshot, including when that hydration starts after the change.
let savedSearchHydrationRequestId = 0;
const savedSearchMutationStateByGeneration = new Map<number, {
  version: number;
  pending: number;
  hydrations: number;
}>();
const savedSearchWriteQueues = new Map<string, Promise<void>>();
const savedSearchCanonicalIds = new Map<string, string>();
const savedSearchIntentVersionByKey = new Map<string, number>();
const savedSearchConfirmedAlertsByKey = new Map<string, boolean>();

// These maps only describe the active account generation. Clear them when
// ownership changes so old canonical IDs and per-search state cannot linger.
subscribeAccountScope(({ generation }) => {
  for (const map of [savedSearchWriteQueues, savedSearchCanonicalIds,
    savedSearchIntentVersionByKey, savedSearchConfirmedAlertsByKey]) {
    for (const key of map.keys()) {
      if (Number(key.slice(0, key.indexOf(':'))) !== generation) map.delete(key);
    }
  }
});

function savedSearchQueueKey(generation: number, identity: string): string {
  return `${generation}:${identity}`;
}

function enqueueSavedSearchWrite<T>(
  generation: number,
  identity: string,
  write: () => Promise<T>,
): Promise<T> {
  const key = savedSearchQueueKey(generation, identity);
  const prior = savedSearchWriteQueues.get(key) ?? Promise.resolve();
  const result = prior.catch(() => undefined).then(write);
  const tail = result.then(() => undefined, () => undefined);
  savedSearchWriteQueues.set(key, tail);
  void tail.finally(() => {
    if (savedSearchWriteQueues.get(key) === tail) savedSearchWriteQueues.delete(key);
  });
  return result;
}

function savedSearchCanonicalId(generation: number, identity: string, fallback: string): string {
  return savedSearchCanonicalIds.get(savedSearchQueueKey(generation, identity)) ?? fallback;
}

function rememberSavedSearchCanonicalId(generation: number, identity: string, id: string): void {
  savedSearchCanonicalIds.set(savedSearchQueueKey(generation, identity), id);
}

function beginSavedSearchIntent(generation: number, identity: string): number {
  const key = savedSearchQueueKey(generation, identity);
  const version = (savedSearchIntentVersionByKey.get(key) ?? 0) + 1;
  savedSearchIntentVersionByKey.set(key, version);
  return version;
}

function isLatestSavedSearchIntent(generation: number, identity: string, version: number): boolean {
  return currentSavedSearchIntentVersion(generation, identity) === version;
}

function currentSavedSearchIntentVersion(generation: number, identity: string): number {
  return savedSearchIntentVersionByKey.get(savedSearchQueueKey(generation, identity)) ?? 0;
}

function isUnknownSavedSearchOutcome(error: unknown): boolean {
  const parsed = parseApiError(error);
  if (parsed.code === OFFLINE_WRITE_QUEUED_CODE) return false;
  if (error instanceof Error && 'details' in error) {
    const details = error.details;
    if (typeof details === 'object' && details !== null &&
        (details as { status?: unknown }).status === 'unknown') return true;
  }
  return parsed.status === 408 || (parsed.status !== undefined && parsed.status >= 500);
}

function queuedSavedSearchWriteIds(
  ownerId: string | null,
  generation: number,
  identity: string,
  searchId: string,
): string[] {
  if (!ownerId) return [];
  const canonicalId = savedSearchCanonicalId(generation, identity, searchId);
  return useOfflineQueue.getState().queue.filter((request) => {
    if (request.ownerId !== ownerId || !request.url.includes('/users/me/saved-searches')) return false;
    const body = typeof request.options.body === 'string' ? request.options.body : '';
    if (body) {
      try {
        const payload = JSON.parse(body) as { query?: unknown; filters?: unknown };
        if (typeof payload.query === 'string' && typeof payload.filters === 'object' && payload.filters !== null &&
            savedSearchIdentityKey(payload.query, payload.filters as SavedSearch['filters']) === identity) return true;
      } catch {
        // Fall through to the ID-based PATCH/DELETE match.
      }
    }
    const encodedId = request.url.split('/users/me/saved-searches/')[1]?.split(/[?#]/, 1)[0];
    if (!encodedId) return false;
    let queuedId = encodedId;
    try { queuedId = decodeURIComponent(encodedId); } catch { /* retain original path segment */ }
    return queuedId === searchId || queuedId === canonicalId;
  }).map((request) => request.id);
}

function hasQueuedSavedSearchWrite(
  ownerId: string | null,
  generation: number,
  identity: string,
  searchId: string,
): boolean {
  return queuedSavedSearchWriteIds(ownerId, generation, identity, searchId).length > 0;
}

function rememberSavedSearchAlerts(generation: number, identity: string, enabled: boolean): void {
  savedSearchConfirmedAlertsByKey.set(savedSearchQueueKey(generation, identity), enabled);
}

function savedSearchMutationState(generation: number) {
  let state = savedSearchMutationStateByGeneration.get(generation);
  if (!state) {
    state = { version: 0, pending: 0, hydrations: 0 };
    savedSearchMutationStateByGeneration.set(generation, state);
  }
  return state;
}

function beginSavedSearchMutation(generation: number): void {
  const state = savedSearchMutationState(generation);
  state.version += 1;
  state.pending += 1;
}

function finishSavedSearchMutation(generation: number): void {
  const state = savedSearchMutationState(generation);
  state.version += 1;
  state.pending = Math.max(0, state.pending - 1);
  if (state.pending === 0 && state.hydrations === 0) {
    savedSearchMutationStateByGeneration.delete(generation);
  }
}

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

export interface DraftListing {
  /** Taxonomy NODE ID for the root category (e.g. 'women'), NOT the display
   *  name. Older drafts may hold a display name here — the restore path
   *  (readSellDraft via useSellDraftPersistence) normalizes names to ids so
   *  the form always carries the id contract. */
  categoryId?: string;
  /** Taxonomy NODE ID for the category leaf (e.g. 'women-shoes'). Same
   *  id-contract and name normalization as `categoryId`. */
  subcategoryId?: string;
  brand?: string;
  size?: string;
  condition?: string;
  title?: string;
  description?: string;
  price?: string;
  originalPrice?: string;
  /** Legacy pre-mediaDraftItems URI list. Still written (derived from
   *  mediaDraftItems) so older restore paths keep working; the canonical
   *  restore prefers `mediaDraftItems` records. */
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
  /** Seller offer opt-out (migration 378) — false closes the Make-offer
   *  path on the published listing. Persisted so a resumed draft restores
   *  the seller's choice verbatim. */
  acceptsOffers?: boolean;
  /** Eco badges authored in the enhance section — a real listings column
   *  published verbatim on create/patch. */
  sustainabilityTags?: string[];
  /** Seller-declared material composition + parcel weight (kg) — real
   *  listings columns the create contract accepts; absent/'' = not authored.
   *  Round-trip through the draft so a restored draft re-shows them. */
  materialComposition?: string;
  weightKg?: string;
  listingMode?: 'sell_now' | 'co_own' | 'auction';
  shippingMethod?: 'standard' | 'express' | null;
  shippingPayer?: 'buyer' | 'seller' | null;
  /** Seller-declared postage cost in pounds (migration 424) — raw input
   *  string so the field round-trips exactly; absent/'' = not declared. */
  shippingCostText?: string;
  startingBid?: string;
  reservePrice?: string;
  auctionDurationHours?: number;
  coOwnEnabled?: boolean;
  shareCountInput?: string;
  sharePriceInput?: string;
  offeringWindowHours?: number;
  authPhotos?: string[];
  /** Structured per-category specifics authored in the item-specifics
   *  section (eBay Essential/Optional grammar). Registry-validated map —
   *  keys/constraints come from services/categoryAttributes.ts; the same
   *  map goes verbatim onto listings.attributes on create/patch. */
  attributes?: Record<string, string | number | boolean>;
  /** Seller-chosen go-live instant (ISO-8601) from the schedule-listing
   *  row. Absent = publish immediately. Wire contract: `scheduledAt` →
   *  listings.scheduled_at + status 'scheduled' (migration 393, GAP). */
  scheduledAt?: string;
  /** The seller's stated handling time for this item, in business days.
   *  Written by the sell draft lane (hooks/sell/listingDraftModel.ts);
   *  absent = no statement, so the published listing makes no dispatch claim.
   *  Wire contract: shipping_options.dispatchDays (migration 395). */
  dispatchDays?: number;
  /** The seller's stated delivery expectation for this item, in days.
   *  Absent = no estimate published: this app does not state a shipping
   *  speed on a seller's behalf. Wire contract: the estimatedDays of the
   *  shipping_options service (migration 395). */
  deliveryEstimate?: number;
  /** In-person collection offered for this item. Wire contract:
   *  shipping_options.localPickup. */
  localPickup?: boolean;
  /** Per-listing return policy the seller authored (migration 395). Absent =
   *  the listing keeps the platform policy on the PDP. Same type as the wire
   *  contract — a refusal is already the complete value. */
  returnPolicy?: ListingReturnPolicyInput;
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
  /** Declared colour (migration 418) — serializes to `colours` CSV on
   *  GET /listings and /search/listings (exact match against the
   *  listings.colour projection). Empty = no constraint. */
  colours: string[];
  /** Declared material — serializes to `materials` CSV, same grammar. */
  materials: string[];
  condition: BrowseConditionOption;
  /** Price range filter in GBP. null means no constraint on that bound. */
  priceMin: number | null;
  priceMax: number | null;
  /** "Open to offers" facet — serializes to `acceptsOffers=1` on
   *  GET /listings and /search/listings (migration 378). */
  openToOffers: boolean;
  /** "Free delivery" refinement — serializes to `freeDelivery=1` on
   *  GET /listings and /search/listings: seller-covered postage only
   *  (`shipping_payer = 'seller'`, the same fact the tile's postage claim
   *  reads). Server-side over the whole catalogue, not a loaded-page narrow. */
  freeDelivery: boolean;
  /** Seller-rating floor (0–5) — serializes to `minSellerRating` on
   *  GET /search/listings (and /listings). null = no floor. The floor is
   *  strict: a seller with no rating is excluded even at floor 0, because
   *  "no rating" is not a good rating. */
  minSellerRating: number | null;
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
    priceMin?: number;
    priceMax?: number;
    category?: string;
    categories?: string[];
    conditions?: string[];
    includeSold?: boolean;
    /** Declared colour/material (migration 418) — persisted so a replay
     *  (and the server alert matcher) applies the same constraint the
     *  buyer saved. Absent on rows saved before the wave. */
    colours?: string[];
    materials?: string[];
    /** "Open to offers" facet — persisted so a replay (and the server alert
     *  matcher) applies the same constraint the buyer saved. */
    openToOffers?: boolean;
    /** "Free delivery" refinement — persisted so a replay (and the server
     *  alert matcher) applies the same seller-covered-postage constraint the
     *  buyer saved. Absent on rows saved before the wave. */
    freeDelivery?: boolean;
    /** Seller-rating floor (0-5). Null/absent = no floor. Unrated sellers are
     *  excluded at every floor, matching the browse and search routes. */
    minSellerRating?: number | null;
    [key: string]: unknown;
  };
  alertsEnabled: boolean;
  /** Remote confirmation state for the local cache row. */
  syncStatus?: 'pending' | 'confirmed' | 'queued' | 'failed' | 'unknown';
  /** Which local mutation needs reconciliation, when one is outstanding. */
  pendingAction?: 'save' | 'alerts' | 'pin' | 'delete';
  /** Migration 432 (eBay PinSearchMutation grammar, OBSERVED via REA) — the
   *  buyer keeps the searches they run most at the top. Server-authoritative
   *  like every other flag here: optimistic locally, rolled back on failure,
   *  queued when offline. Absent/false = not pinned (pre-migration rows). */
  isPinned?: boolean;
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

// Collection for organizing saved items (like boards)
export function isDeviceCollectionId(id: string): boolean {
  return /^collection_\d+_[A-Za-z0-9]+$/.test(id);
}

export interface Collection {
  id: string;
  name: string;
  description?: string | null;
  itemIds: string[];
  coverImage?: string;
  coverImages?: string[];
  isPrivate?: boolean;
  /** Migration 434 — archive stamp (ms). Set only on rows in
   *  `archivedCollections`; absent on active ones. */
  archivedAt?: number;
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

/** A bagged listing snapshot — the local-first cart's unit of account.
 *  The bag stores the display-essential fields captured at add-time so it
 *  renders without re-fetching each listing; checkout re-validates price and
 *  availability against the live listing, so a stale snapshot never becomes a
 *  fabricated charge. `priceGbp` is GBP major units — the canonical storage
 *  currency (see useFormattedPrice.formatFromFiat). */
export interface CartItemSnapshot {
  listingId: string;
  title: string;
  brand: string | null;
  size: string | null;
  /** Item price in GBP major units. */
  priceGbp: number;
  imageUri: string | null;
  sellerId: string | null;
  /** Units still purchasable when the payload carries it; null = unknown. */
  quantityAvailable: number | null;
  /** ISO timestamp of when the item was added to the bag. */
  addedAt: string;
}

interface StoreState {
  privateStateByOwnerId: Record<string, AccountPrivateState>;
  privateStateActiveOwnerId: string | null;
  unattributedLegacyPrivateState: AccountPrivateState;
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
  /**
   * The resolved outcome of a bid whose session died mid-action
   * (services/bidIntentStore). Set once, by the fire-and-forget resolution
   * that runs on login (fresh sign-in or session restore) — proven
   * outcomes only ('placed' / 'not_placed'); an unprovable lookup stays
   * silent and the record retires on its TTL. A mounted consumer (the
   * app-level notice) presents it once and clears it.
   */
  bidIntentOutcomeNotice: { outcome: 'placed' | 'not_placed'; auctionTitle: string } | null;
  clearBidIntentOutcomeNotice: () => void;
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
  wishlistIntents: WishlistIntent[];
  toggleWishlist: (id: string) => Promise<WishlistChangeResult>;
  setWishlisted: (id: string, present: boolean) => Promise<WishlistChangeResult>;
  syncWishlistChanges: (includeConflicts?: boolean) => Promise<void>;
  dismissWishlistConflicts: () => void;
  hydrateWishlist: () => Promise<SavedListResult>;
  isWishlisted: (id: string) => boolean;
  savedProducts: string[];
  toggleSavedProduct: (id: string) => void;
  setSavedProduct: (id: string, saved: boolean) => Promise<{ persisted: boolean }>;
  getSavedProductRevision: () => number;
  commitSavedProductsFromHydration: (itemIds: string[], expectedRevision: number, scope: AccountScope) => boolean;
  isSavedProduct: (id: string) => boolean;
  // ── Bag (local-first cart) ──
  cartItems: CartItemSnapshot[];
  addToCart: (listing: Listing) => void;
  removeFromCart: (listingId: string) => void;
  clearCart: () => void;
  isInCart: (listingId: string) => boolean;
  /** Pull the server-canonical wishlist + saved id lists (post-login and
   *  Closet mount). Local-only entries for this device are preserved via a
   *  merge so an offline save never vanishes on hydrate. */
  hydrateSavedLists: () => Promise<{ saved: SavedListResult; wishlist: SavedListResult } | undefined>;
  // Collections (replaces simple saved)
  collections: Collection[];
  /** Migration 434 — archived collections (Pinterest archive_board grammar,
   *  OBSERVED via REA). The default list excludes them; this is the archive
   *  view's source and the unarchive action's lookup. */
  archivedCollections: Collection[];
  createCollection: (name: string, description?: string, isPrivate?: boolean) => string;
  createCollectionOnApi: (name: string, description?: string, isPrivate?: boolean) => Promise<string>;
  loadCollectionsFromApi: (options?: { fresh?: boolean }) => Promise<void>;
  /** Migration 434 — the archive view's read (Pinterest archive_board grammar).
   *  Separate from the active list load on purpose: the active load's single-
   *  read contract (pinned by productSavePersistence.test.ts) stays intact,
   *  and a failed archive read never raises the collections sync error the
   *  active lane owns — it leaves the last known archive list in place. */
  loadArchivedCollectionsFromApi: () => Promise<void>;
  deleteCollection: (id: string) => void;
  deleteCollectionOnApi: (id: string) => Promise<void>;
  renameCollection: (id: string, name: string) => void;
  updateCollectionOnApi: (id: string, fields: { name?: string; description?: string | null; isPrivate?: boolean; archived?: boolean }) => Promise<void>;
  /** Migration 434 — archive/unarchive a collection. The server stamps/clears
   *  `archived_at`; locally the row moves between the two lists so the grids
   *  never show a collection in both states. */
  archiveCollectionOnApi: (id: string) => Promise<void>;
  unarchiveCollectionOnApi: (id: string) => Promise<void>;
  addToCollection: (collectionId: string, itemId: string) => void;
  addToCollectionOnApi: (collectionId: string, itemId: string) => Promise<void>;
  removeFromCollection: (collectionId: string, itemId: string) => void;
  removeFromCollectionOnApi: (collectionId: string, itemId: string) => Promise<void>;
  reorderCollectionOnApi: (collectionId: string, itemIds: string[]) => Promise<void>;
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
  addSavedSearch: (search: Omit<SavedSearch, 'id' | 'createdAt' | 'syncStatus'>) => Promise<{ status: 'confirmed' | 'queued' | 'failed' | 'unknown'; error?: unknown }>;
  /** Optimistic remove — rolls back and rejects when the server delete
   *  fails so local state can never diverge from the persisted row. */
  removeSavedSearch: (id: string) => Promise<{ status: 'confirmed' | 'queued' | 'unknown' }>;
  /** Optimistic toggle — rolls back and rejects on server failure. */
  toggleSavedSearchAlerts: (id: string) => Promise<{ status: 'confirmed' | 'queued' | 'unknown' }>;
  /** Optimistic pin/unpin (migration 432) — same offline discipline as the
   *  alerts toggle: optimistic locally, rolled back on server failure,
   *  queued when offline, and the pin write never touches the alert state. */
  toggleSavedSearchPin: (id: string) => Promise<{ status: 'confirmed' | 'queued' | 'unknown' }>;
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
  /**
   * Applies updates optimistically, then persists them server-side. The
   * rejection is handed back to the surface that asked: a settings switch that
   * flipped and flipped back is only honest if the reader is told why, and the
   * three ways a write fails — never sent, answered too late to know, refused —
   * need three different answers. Resolves quietly when the answer arrives after
   * the reader has left this account: that write belongs to a session that no
   * longer exists, and neither the new account's state nor this screen should
   * react to it.
   */
  updateAccountPreferences: (updates: Partial<AccountPreferences>) => Promise<void>;
  /** Rehydrate server-canonical account preferences (holidayMode etc.) —
   *  called at login so a stale locally-persisted flag can't diverge from
   *  the server truth that commerce gates on. */
  hydrateAccountPreferences: () => Promise<void>;
  paymentPreferences: PaymentPreferences;
  updatePaymentPreferences: (updates: Partial<PaymentPreferences>) => void;
  postagePreferences: PostagePreferences;
  updatePostagePreferences: (updates: Partial<PostagePreferences>) => Promise<void>;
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
   *  Authenticated writes persist server-side, and a refusal is handed back to
   *  the surface that asked after restoring the previous preferences, so the
   *  reader is told whether the write was never sent, unconfirmed, or refused.
   *  A late answer for an account the reader has left resolves quietly — it
   *  must not touch the current account's settings. */
  updatePersonalisationPreferences: (updates: Partial<PersonalisationPreferences>) => Promise<void>;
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
  createSupportTicketOnApi: (ticket: Omit<SupportTicket, 'id' | 'status' | 'createdAt' | 'updatedAt'>, idempotencyKey?: string) => Promise<string>;
  loadSupportTicketsFromApi: () => Promise<void>;
  loadSupportTicketsForOrderFromApi: (orderId: string) => Promise<void>;
  updateSupportTicketStatus: (id: string, status: SupportTicket['status']) => Promise<SupportTicket>;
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
  // Receiver-side muted words (wave 98). Server-authoritative per-account
  // list; the thread fold, the inbox preview suppression and the push
  // preview check all read this one list.
  mutedWords: string[];
  /** Pull the server list. Best-effort on login; the management screen
   *  surfaces a failure honestly. */
  loadMutedWords: () => Promise<void>;
  /** Optimistic add + server persist + rollback. Rejects after rollback so
   *  callers can toast. */
  addMutedWord: (word: string) => Promise<void>;
  /** Optimistic remove + server persist + rollback. */
  removeMutedWord: (word: string) => Promise<void>;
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

function resetTransientPrivateState(): Pick<StoreState,
  | 'savedPaymentMethod' | 'customAuctions' | 'customCoOwns' | 'coOwnRuntime' | 'coOwnCompliance'
  | 'marketLedger' | 'coOwnWatchStatus' | 'conversationsLoaded' | 'availableChatBots'
  | 'quickRepliesLoaded' | 'quickRepliesLoadFailed' | 'providerConnections' | 'agentRuns'
  | 'playgroundResult' | 'playgroundLoading' | 'pendingApprovals' | 'botVersions'
  | 'conversationDeployments'
> {
  return {
    savedPaymentMethod: null,
    customAuctions: [],
    customCoOwns: [],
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
    marketLedger: [],
    coOwnWatchStatus: {},
    conversationsLoaded: ENABLE_RUNTIME_MOCKS,
    availableChatBots: ENABLE_RUNTIME_MOCKS ? MOCK_CHAT_BOTS : [],
    quickRepliesLoaded: false,
    quickRepliesLoadFailed: false,
    providerConnections: [],
    agentRuns: [],
    playgroundResult: null,
    playgroundLoading: false,
    pendingApprovals: [],
    botVersions: {},
    conversationDeployments: {},
  };
}

let savedProductWrite: Promise<void> = Promise.resolve();
let savedProductRevision = 0;
let savedProductWritesPending = 0;
let collectionsRead: {
  accountId: string | undefined;
  scope: ReturnType<typeof getAccountScope>;
  request: Promise<void>;
} | undefined;
const wishlistWriteQueues = new Map<number, Promise<void>>();

interface WishlistIntent {
  id: string;
  listingId: string;
  present: boolean;
  expectedRevision?: string;
  conflict?: boolean;
}

export interface WishlistChangeResult {
  state: 'confirmed' | 'pending' | 'conflict' | 'local' | 'superseded' | 'unavailable';
  present: boolean;
}

function enqueueWishlistWork<T>(generation: number, work: () => Promise<T>): Promise<T> {
  const prior = wishlistWriteQueues.get(generation) ?? Promise.resolve();
  const result = prior.catch(() => undefined).then(work);
  const tail = result.then(() => undefined, () => undefined);
  wishlistWriteQueues.set(generation, tail);
  void tail.finally(() => {
    if (wishlistWriteQueues.get(generation) === tail) wishlistWriteQueues.delete(generation);
  });
  return result;
}

function applyWishlistIntent(ids: string[], { listingId, present }: Pick<WishlistIntent, 'listingId' | 'present'>): string[] {
  if (present) return ids.includes(listingId) ? ids : [listingId, ...ids];
  return ids.filter((id) => id !== listingId);
}

function isWishlistOwner(scope: ReturnType<typeof getAccountScope>): boolean {
  const state = useStore.getState();
  return !!scope.ownerId && isAccountScopeCurrent(scope) && state.isAuthenticated && state.currentUser?.id === scope.ownerId;
}

function commitWishlist(ids: string[], intents: WishlistIntent[]): void {
  useStore.setState({ wishlist: ids, wishlistIntents: intents });
  queryClient.setQueryData<string[]>(queryKeys.wishlist.items, ids);
}

async function submitWishlistIntent(
  scope: ReturnType<typeof getAccountScope>, intentId: string, includeConflicts: boolean,
): Promise<WishlistChangeResult> {
  const current = () => isWishlistOwner(scope)
    ? useStore.getState().wishlistIntents.find((intent) => intent.id === intentId)
    : undefined;
  const intent = current();
  if (!intent) return { state: 'superseded', present: false };
  const { listingId, present } = intent;
  const result = (state: WishlistChangeResult['state']): WishlistChangeResult => ({ state, present });
  if (intent.conflict && !includeConflicts) return result('conflict');

  function updateIntent(next: WishlistIntent | null, membership?: boolean): void {
    const state = useStore.getState();
    const intents = next
      ? state.wishlistIntents.map((entry) => entry.id === intentId ? next : entry)
      : state.wishlistIntents.filter((entry) => entry.id !== intentId);
    const ids = membership === undefined ? state.wishlist : applyWishlistIntent(state.wishlist, { listingId, present: membership });
    commitWishlist(ids, intents);
  }

  try {
    // Persist the precondition before sending. An interrupted response can
    // be retried against the same revision without overwriting a newer write.
    const expectedRevision = intent.conflict || intent.expectedRevision === undefined
      ? (await fetchWishlistMembership(listingId, scope)).revision
      : intent.expectedRevision;
    if (!current()) return result('superseded');
    updateIntent({ ...intent, expectedRevision, conflict: false }, present);
    const response = await writeWishlistMembership(listingId, { present, expectedRevision }, scope);
    if (!current()) return result('superseded');
    if (response.conflict && response.item.present !== present) {
      // Preserve the desired change for explicit review. A reconnect alone
      // cannot rebase this older intent over another device's confirmed write.
      updateIntent({ ...intent, expectedRevision, conflict: true }, response.item.present);
      return result('conflict');
    }
    updateIntent(null, response.item.present);
    return result('confirmed');
  } catch (error) {
    if (!current()) return result('superseded');
    if (parseApiError(error).code === 'WISHLIST_LISTING_NOT_FOUND') {
      updateIntent(null, false);
      return result('unavailable');
    }
    return result('pending');
  }
}
let authStoreGeneration = 0;
export function getAuthStoreGeneration() { return authStoreGeneration; }
let authSnapshotWriteQueue: Promise<void> = Promise.resolve();

function assertAccountScopeCurrent(scope: ReturnType<typeof getAccountScope>): void {
  if (!isAccountScopeCurrent(scope)) {
    throw new Error(namespaceT('common')('errors.sessionChangedRetry'));
  }
}

function persistLocalAuthSnapshot(
  currentUser: User | null,
  twoFactorEnabled: boolean,
  expectedGeneration: number,
) {
  const write = authSnapshotWriteQueue.then(async () => {
    if (authStoreGeneration !== expectedGeneration) return;
    const {
      clearStoredAuthSnapshot,
      setStoredAuthSnapshot,
    } = await import('../preferences/authSnapshot');
    if (authStoreGeneration !== expectedGeneration) return;

    if (!currentUser) {
      await clearStoredAuthSnapshot();
      return;
    }

    await setStoredAuthSnapshot({ user: currentUser, twoFactorEnabled });
  });
  authSnapshotWriteQueue = write.catch(() => undefined);
  return authSnapshotWriteQueue;
}

export const useStore = create<StoreState>()(
  persist(
    (set, get) => ({
  currentUser: null, // Note: For a real app, load this from secure storage initially
  privateStateByOwnerId: {},
  privateStateActiveOwnerId: null,
  unattributedLegacyPrivateState: {},
  isAuthenticated: false,
  sessionExpiredNotice: false,
  clearSessionExpiredNotice: () => set({ sessionExpiredNotice: false }),
  bidIntentOutcomeNotice: null,
  clearBidIntentOutcomeNotice: () => set({ bidIntentOutcomeNotice: null }),
  biometricLoginPending: false,
  setBiometricLoginPending: (value) => set({ biometricLoginPending: value }),
  hasCompletedOnboarding: false,
  setHasCompletedOnboarding: (value) => set({ hasCompletedOnboarding: value }),
  login: (user) => {
    authStoreGeneration += 1;
    const previousOwnerId = get().currentUser?.id;
    const ownerChanged = previousOwnerId !== null && previousOwnerId !== user.id;
    if (ownerChanged) {
      clearUserScopedQueryCache();
    }
    const ownerState = transitionOwnerScopedPrivateState(get(), user.id);
    setAccountScope(user.id);
    set({ ...ownerState, ...(ownerChanged ? resetTransientPrivateState() : {}), currentUser: user, isAuthenticated: true });
    persistLocalAuthSnapshot(user, get().twoFactorEnabled, authStoreGeneration);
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
    // Muted words hydrate with it: the inbox preview suppression and the
    // thread fold read the server list, not a default.
    get().loadMutedWords().catch(() => undefined);
    // U05: Reconcile watchlist with server on login so cross-device
    // changes and account-isolated state are reflected.
    get().hydrateCoOwnWatchlist().catch(() => undefined);
    // Saved searches: pull the server-canonical list and backfill any
    // local-only entries so the server-side matcher covers this account.
    get().hydrateSavedSearches().catch(() => undefined);
    // Saved lists: same adoption pattern — local-only saves (made while
    // logged out or offline) are pushed up so the account owns them.
    get().hydrateSavedLists().catch(() => undefined);
    void get().syncWishlistChanges();
    // Account preferences: holidayMode is persisted locally but the
    // server is authoritative — rehydrate so a stale cached flag can't
    // keep the shop visually paused (or unpaused) after relogin.
    get().hydrateAccountPreferences().catch(() => undefined);
    // Personalisation: guest choices made during onboarding are pushed up
    // when pending; otherwise the account's saved values hydrate over the
    // local defaults.
    get().syncPersonalisationPreferences().catch(() => undefined);
    // Bid-intent recovery (session death mid-action): a bid POST whose
    // response was lost to a dead session left an unresolved record.
    // Resolve it through the existing lookup-by-key idempotency path —
    // fire-and-forget, never blocking the login, dynamic import to keep
    // the store free of a service-layer import cycle. Proven outcomes
    // ('placed' / 'not_placed') raise the one-shot notice; an unprovable
    // lookup stays silent and the record retires on its TTL.
    void import('../services/bidIntentStore')
      .then(({ resolveUnresolvedBidIntent }) => resolveUnresolvedBidIntent(user.id))
      .then((resolution) => {
        if (!resolution || resolution.outcome === 'unknown') {
          return;
        }
        // Only raise the notice while the resolving account is still the
        // signed-in one — a fast account switch must never toast the
        // previous account's bid outcome at the new user.
        if (get().currentUser?.id !== user.id) {
          return;
        }
        set({
          bidIntentOutcomeNotice: {
            outcome: resolution.outcome,
            auctionTitle: resolution.auctionTitle,
          },
        });
      })
      .catch(() => undefined);
  },
  logout: (opts) => {
    authStoreGeneration += 1;
    setAccountScope(null);
    const ownerState = transitionOwnerScopedPrivateState(get(), null);
    set({ ...ownerState, ...resetTransientPrivateState(), currentUser: null, isAuthenticated: false, twoFactorEnabled: false, biometricLoginPending: false, blockedUsers: [], mutedUsers: [], restrictedUsers: [], coOwnWatchlist: [], coOwnWatchStatus: {}, sessionExpiredNotice: opts?.sessionExpired === true });
    persistLocalAuthSnapshot(null, false, authStoreGeneration);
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
    const ownerId = get().currentUser?.id;
    const generation = authStoreGeneration;
    if (!ownerId || !get().isAuthenticated) return;

    try {
      const profile = await fetchMyProfileFromApi();
      if (
        authStoreGeneration !== generation ||
        !get().isAuthenticated ||
        get().currentUser?.id !== ownerId
      ) return;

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
  wishlistIntents: [],
  toggleWishlist: (id) => get().setWishlisted(id, !get().wishlist.includes(id)),
  setWishlisted: (id, present) => {
    const scope = getAccountScope();
    if (!id) return Promise.resolve({ state: 'unavailable', present: false });
    const { wishlist, wishlistIntents, isAuthenticated } = get();
    if (wishlist.includes(id) === present) return Promise.resolve({ state: 'superseded', present });
    const intent: WishlistIntent = { id: makeStableId('wishlist'), listingId: id, present };
    const next = applyWishlistIntent(wishlist, intent);
    if (!isAuthenticated) {
      commitWishlist(next, wishlistIntents);
      return Promise.resolve({ state: 'local', present: intent.present });
    }
    if (!isWishlistOwner(scope)) return Promise.resolve({ state: 'superseded', present: intent.present });
    commitWishlist(next, [...wishlistIntents.filter((entry) => entry.listingId !== id), intent]);
    if (intent.present) {
      void trackListingInteraction(id, 'like', { idempotencyKey: `like_${id}` })
        .catch(() => undefined);
    }
    return enqueueWishlistWork(scope.generation, () => submitWishlistIntent(scope, intent.id, false));
  },
  syncWishlistChanges: async (includeConflicts = false) => {
    const scope = getAccountScope();
    if (!isWishlistOwner(scope) || get().wishlistIntents.length === 0) return;
    await enqueueWishlistWork(scope.generation, async () => {
      if (!isWishlistOwner(scope)) return;
      for (const intent of get().wishlistIntents) {
        await submitWishlistIntent(scope, intent.id, includeConflicts);
      }
    });
  },
  dismissWishlistConflicts: () => {
    if (!isWishlistOwner(getAccountScope())) return;
    // A stale request was rejected. The confirmed server membership is
    // already displayed, so only the abandoned conflicting intent is removed.
    set((state) => ({ wishlistIntents: state.wishlistIntents.filter((intent) => !intent.conflict) }));
  },
  hydrateWishlist: async () => {
    const scope = getAccountScope();
    if (!isWishlistOwner(scope)) return { itemIds: get().wishlist, items: [] };
    return enqueueWishlistWork(scope.generation, async () => {
      assertAccountScopeCurrent(scope);
      const snapshot = await fetchSavedList('wishlist', scope);
      assertAccountScopeCurrent(scope);
      const intents = get().wishlistIntents;
      // A cached heart is not a local write. Only the owner-scoped journal
      // can overlay the canonical list, so remote removes stay removed.
      const ids = intents.filter((entry) => !entry.conflict)
        .reduce((items, intent) => applyWishlistIntent(items, intent), snapshot.itemIds);
      commitWishlist(ids, intents);
      return snapshot;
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
    savedProductRevision += 1;
    if (!get().isAuthenticated) {
      set((state) => ({ savedProducts: saved
        ? [...new Set([...state.savedProducts, id])]
        : state.savedProducts.filter((savedId) => savedId !== id) }));
      return Promise.resolve({ persisted: false });
    }
    savedProductWritesPending += 1;
    const scope = getAccountScope();
    const accountId = get().currentUser?.id;
    const write = async () => {
      try {
        const sameAccount = () => isAccountScopeCurrent(scope) && !!accountId && get().isAuthenticated && get().currentUser?.id === accountId;
        if (!sameAccount()) throw new Error(namespaceT('common')('errors.sessionChangedRetry'));
        const itemIds = await setSavedListItem('saved', id, saved ? 'add' : 'remove');
        if (!sameAccount()) throw new Error(namespaceT('common')('errors.sessionChangedRetry'));
        if (itemIds.includes(id) !== saved) throw new Error(namespaceT('common')('errors.savedStateUnconfirmed'));
        set({ savedProducts: itemIds });
        return { persisted: true };
      } finally {
        // Invalidate snapshots that started while this write was pending,
        // including on failure or an ambiguous response.
        savedProductWritesPending = Math.max(0, savedProductWritesPending - 1);
        savedProductRevision += 1;
      }
    };
    // The endpoint returns the entire list. Serialize writes so an older
    // response cannot replace the results of a newer save on another item.
    const operation = savedProductWrite.then(write, write);
    savedProductWrite = operation.then(() => undefined, () => undefined);
    return operation;
  },
  getSavedProductRevision: () => savedProductRevision,
  commitSavedProductsFromHydration: (itemIds, expectedRevision, scope) => {
    if (!isAccountScopeCurrent(scope) || savedProductWritesPending > 0 || savedProductRevision !== expectedRevision) return false;
    set({ savedProducts: itemIds });
    savedProductRevision += 1;
    return true;
  },
  hydrateSavedLists: async () => {
    const scope = getAccountScope();
    if (!scope.ownerId || !get().isAuthenticated) return undefined;
    const revision = savedProductRevision;
    const [wishlistRes, savedRes] = await Promise.all([
      get().hydrateWishlist(),
      fetchSavedList('saved', scope),
    ]);
    if (!isAccountScopeCurrent(scope)) return undefined;
    // Adopt local-only entries one at a time, but only publish the account
    // list after every write has been confirmed by the server. A rejected or
    // queued write is still local intent; unioning it into the canonical list
    // here made a failed adoption look like an account-backed save. Leave the
    // existing local list untouched so the user's data remains available for
    // a later retry.
    const operation = savedProductWrite.then(async () => {
      if (!isAccountScopeCurrent(scope) || savedProductWritesPending > 0 || savedProductRevision !== revision) return false;
      let canonical = savedRes;
      const serverIds = new Set(savedRes.itemIds);
      let adoptedAny = false;
      for (const id of get().savedProducts) {
        if (serverIds.has(id)) continue;
        if (!isAccountScopeCurrent(scope) || savedProductWritesPending > 0 || savedProductRevision !== revision) return false;
        const confirmedIds = await setSavedListItem('saved', id, 'add');
        if (!isAccountScopeCurrent(scope) || savedProductWritesPending > 0 || savedProductRevision !== revision) return false;
        if (!confirmedIds.includes(id)) {
          throw new Error(namespaceT('common')('errors.savedStateUnconfirmed'));
        }
        adoptedAny = true;
        for (const confirmedId of confirmedIds) serverIds.add(confirmedId);
      }
      if (!isAccountScopeCurrent(scope) || savedProductWritesPending > 0 || savedProductRevision !== revision) return false;
      // The POST confirms membership but has no hydrated listing objects.
      // Read once after adoption so the closet gets the canonical full list,
      // including concurrently added server items and the newly adopted item.
      if (adoptedAny) canonical = await fetchSavedList('saved', scope);
      if (!isAccountScopeCurrent(scope) || savedProductWritesPending > 0 || savedProductRevision !== revision) return false;
      const localIds = get().savedProducts;
      if (!localIds.every((id) => canonical.itemIds.includes(id))) {
        throw new Error(namespaceT('common')('errors.savedStateUnconfirmed'));
      }
      const committed = get().commitSavedProductsFromHydration(canonical.itemIds, revision, scope);
      return committed ? canonical : undefined;
    });
    savedProductWrite = operation.then(() => undefined, () => undefined);
    const canonical = await operation;
    return canonical ? { saved: canonical, wishlist: wishlistRes } : undefined;
  },
  // ── Bag (local-first cart) ──
  // A device-local shopping bag: the buyer's intent to purchase, captured as
  // display-essential snapshots. Not backend-synced — checkout re-validates
  // price and availability against each live listing. Account-private:
  // scrubbed on logout, restored per owner on login.
  cartItems: [],
  addToCart: (listing) => {
    const id = listing.id;
    // A unique listing occupies one bag slot — a repeat add never duplicates it.
    if (get().isInCart(id)) return;
    set((state) => ({
      cartItems: [
        ...state.cartItems,
        {
          listingId: id,
          title: listing.title ?? '',
          brand: listing.brand ?? null,
          size: listing.size ?? null,
          priceGbp: listing.price ?? 0,
          imageUri: listing.images?.[0] ?? null,
          sellerId: listing.sellerId ?? null,
          quantityAvailable: listing.quantityAvailable ?? null,
          addedAt: new Date().toISOString(),
        },
      ],
    }));
  },
  removeFromCart: (listingId) =>
    set((state) => ({
      cartItems: state.cartItems.filter((item) => item.listingId !== listingId),
    })),
  clearCart: () => set({ cartItems: [] }),
  isInCart: (listingId) => get().cartItems.some((item) => item.listingId === listingId),
  collections: [],
  archivedCollections: [],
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
    const scope = getAccountScope();
    const accountId = get().currentUser?.id;
    const apiCollection = await createCollectionOnApi(name, description, isPrivate);
    assertAccountScopeCurrent(scope);
    if (!get().isAuthenticated || !accountId || get().currentUser?.id !== accountId) {
      throw new Error(namespaceT('common')('errors.sessionChangedRetry'));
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
  loadCollectionsFromApi: async (options) => {
    const accountId = get().currentUser?.id;
    const accountScope = getAccountScope();
    const assertOwner = () => {
      if (!isAccountScopeCurrent(accountScope) || !get().isAuthenticated || !accountId || get().currentUser?.id !== accountId) {
        throw new Error(namespaceT('common')('errors.sessionChangedRetry'));
      }
    };
    assertOwner();

    if (collectionsRead?.scope === accountScope && collectionsRead.accountId === accountId) {
      if (!options?.fresh) return collectionsRead.request;
      // A read started before an uncertain write cannot confirm its result.
      await collectionsRead.request.catch(() => {});
      assertOwner();
      return get().loadCollectionsFromApi();
    }

    const request = (async () => {
      let before: Collection[];
      let apiCollections: Awaited<ReturnType<typeof listCollectionsFromApi>>;
      do {
        before = get().collections;
        apiCollections = await listCollectionsFromApi();
        assertOwner();
        // A confirmed edit can arrive while the list is in flight. Reread
        // instead of replacing the edited collection with an older snapshot.
      } while (get().collections !== before);

      const remoteIds = new Set(apiCollections.map(collection => collection.id));
      set({
        collections: [
          ...apiCollections.map(c => ({
            id: c.id,
            name: c.name,
            description: c.description ?? undefined,
            isPrivate: c.isPrivate,
            itemIds: c.itemIds,
            coverImages: c.coverImages ?? [],
            createdAt: new Date(c.createdAt).getTime(),
            updatedAt: new Date(c.updatedAt).getTime(),
          })),
          ...before.filter(c => isDeviceCollectionId(c.id) && !remoteIds.has(c.id)),
        ],
      });
    })();
    collectionsRead = { accountId, scope: accountScope, request };
    try {
      await request;
    } finally {
      if (collectionsRead?.request === request) collectionsRead = undefined;
    }
  },
  loadArchivedCollectionsFromApi: async () => {
    const accountId = get().currentUser?.id;
    if (!accountId || !get().isAuthenticated) return;
    const accountScope = getAccountScope();
    try {
      const apiArchived = await listCollectionsFromApi({ archived: true });
      // A fast account switch must never publish the previous account's archive.
      if (!isAccountScopeCurrent(accountScope)) return;
      set({
        archivedCollections: apiArchived.map((c) => ({
          id: c.id,
          name: c.name,
          description: c.description ?? undefined,
          isPrivate: c.isPrivate,
          // The archive stamp is the server's — never a client guess.
          ...(c.archivedAt ? { archivedAt: new Date(c.archivedAt).getTime() } : {}),
          itemIds: c.itemIds,
          coverImages: c.coverImages ?? [],
          createdAt: new Date(c.createdAt).getTime(),
          updatedAt: new Date(c.updatedAt).getTime(),
        })),
      });
    } catch {
      // The archive lane is secondary: a failed read leaves the last known
      // list in place and raises nothing — the collections banner stays about
      // the active list it owns.
    }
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
    const scope = getAccountScope();
    await updateCollectionOnApi(id, fields);
    assertAccountScopeCurrent(scope);
    set((state) => ({
      collections: state.collections.map((c) =>
        c.id === id
          ? { ...c, ...fields, updatedAt: Date.now() }
          : c
      ),
    }));
  },
  deleteCollectionOnApi: async (id) => {
    const scope = getAccountScope();
    await deleteCollectionOnApi(id);
    assertAccountScopeCurrent(scope);
    set((state) => ({
      collections: state.collections.filter((c) => c.id !== id),
    }));
  },
  // Migration 434 — archive/unarchive. The server stamps/clears archived_at;
  // locally the row MOVES between the two lists (never duplicated, never lost)
  // so both grids stay truthful without a refetch. The stamp the server gave
  // is what the archived row carries.
  archiveCollectionOnApi: async (id) => {
    const scope = getAccountScope();
    await updateCollectionOnApi(id, { archived: true });
    assertAccountScopeCurrent(scope);
    set((state) => {
      const moved = state.collections.find((c) => c.id === id);
      if (!moved) return state;
      return {
        collections: state.collections.filter((c) => c.id !== id),
        archivedCollections: [
          { ...moved, archivedAt: Date.now() },
          ...state.archivedCollections.filter((c) => c.id !== id),
        ],
      };
    });
  },
  unarchiveCollectionOnApi: async (id) => {
    const scope = getAccountScope();
    await updateCollectionOnApi(id, { archived: false });
    assertAccountScopeCurrent(scope);
    set((state) => {
      const moved = state.archivedCollections.find((c) => c.id === id);
      if (!moved) return state;
      const restored: Collection = { ...moved };
      delete restored.archivedAt;
      return {
        archivedCollections: state.archivedCollections.filter((c) => c.id !== id),
        collections: [restored, ...state.collections],
      };
    });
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
    const scope = getAccountScope();
    const accountId = get().currentUser?.id;
    await addListingToCollectionOnApi(collectionId, itemId);
    assertAccountScopeCurrent(scope);
    const confirmed = await getCollectionFromApi(collectionId);
    assertAccountScopeCurrent(scope);
    if (!get().isAuthenticated || !accountId || get().currentUser?.id !== accountId) {
      throw new Error(namespaceT('common')('errors.sessionChangedRetry'));
    }
    if (!confirmed.itemIds.includes(itemId)) throw new Error(namespaceT('common')('errors.collectionMembershipUnconfirmed'));
    set((state) => ({
      collections: state.collections.map((c) =>
        c.id === collectionId
          ? { ...c, itemIds: confirmed.itemIds, coverImages: confirmed.coverImages ?? [], updatedAt: new Date(confirmed.updatedAt).getTime() }
          : c
      ),
    }));
  },
  reorderCollectionOnApi: async (collectionId, itemIds) => {
    const scope = getAccountScope();
    const owner = get().currentUser?.id;
    if (!owner || !get().isAuthenticated) throw new Error(namespaceT('common')('errors.signInToReorderCollection'));
    try {
      const confirmed = await reorderCollectionItems(collectionId, itemIds);
      assertAccountScopeCurrent(scope);
      if (get().currentUser?.id !== owner) throw new Error(namespaceT('common')('errors.sessionChanged'));
      set(state => ({collections:state.collections.map(c=>c.id===collectionId ? {...c,itemIds:confirmed.itemIds,updatedAt:new Date(confirmed.updatedAt).getTime()} : c)}));
      if (confirmed.itemIds.join('\0') !== itemIds.join('\0')) throw new Error(namespaceT('common')('errors.collectionChangedElsewhere'));
    } catch (error) {
      if (isAccountScopeCurrent(scope) && get().currentUser?.id === owner) await get().loadCollectionsFromApi().catch(()=>{});
      throw error;
    }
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
    const scope = getAccountScope();
    const accountId = get().currentUser?.id;
    await removeListingFromCollectionOnApi(collectionId, itemId);
    assertAccountScopeCurrent(scope);
    const confirmed = await getCollectionFromApi(collectionId);
    assertAccountScopeCurrent(scope);
    if (!get().isAuthenticated || !accountId || get().currentUser?.id !== accountId) {
      throw new Error(namespaceT('common')('errors.sessionChangedRetry'));
    }
    if (confirmed.itemIds.includes(itemId)) throw new Error(namespaceT('common')('errors.collectionMembershipUnconfirmed'));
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
      return { ok: false, message: namespaceT('common')('errors.kycRequired') };
    }
    if (!c.riskDisclosureAccepted) {
      return { ok: false, message: namespaceT('common')('errors.riskDisclosureRequired') };
    }
    if (!c.stableCoinWalletConnected) {
      return { ok: false, message: namespaceT('common')('errors.stablecoinWalletRequired') };
    }
    if (!c.educationCompleted) {
      return { ok: false, message: namespaceT('common')('errors.coOwnEducationRequired') };
    }
    if (c.dac7Completed === false) {
      return { ok: false, message: namespaceT('common')('errors.dac7Required') };
    }
    return { ok: true };
  },
  buyCoOwnUnits: (asset, buyerId, units) => {
    if (!asset.isOpen) {
      return { ok: false, message: namespaceT('common')('errors.poolClosed') };
    }

    const requestedUnits = Math.floor(units);
    if (!Number.isFinite(requestedUnits) || requestedUnits <= 0) {
      return { ok: false, message: namespaceT('common')('errors.unitsMinOne') };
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
      return { ok: false, message: namespaceT('common')('errors.insufficientUnits') };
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
      return { ok: false, message: namespaceT('common')('errors.poolClosed') };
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
      return { ok: false, message: namespaceT('common')('errors.unitsMinOne') };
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
      return { ok: false, message: namespaceT('common')('errors.insufficientHoldings') };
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
    const scope = getAccountScope();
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
          if (!isAccountScopeCurrent(scope)) return;
          set((state) => ({
            coOwnWatchlist: state.coOwnWatchlist.filter((id) => id !== assetId),
            coOwnWatchStatus: { ...state.coOwnWatchStatus, [assetId]: 'confirmed' },
          }));
        })
        .catch(() => {
          if (!isAccountScopeCurrent(scope)) return;
          // Server failed — keep the asset in the watchlist, mark as failed
          set((state) => ({
            coOwnWatchStatus: { ...state.coOwnWatchStatus, [assetId]: 'failed' },
          }));
        });
    } else {
      // Adding to watchlist — wait for server before adding locally
      addToCoOwnWatchlist(assetId)
        .then(() => {
          if (!isAccountScopeCurrent(scope)) return;
          set((state) => ({
            coOwnWatchlist: [...state.coOwnWatchlist, assetId],
            coOwnWatchStatus: { ...state.coOwnWatchStatus, [assetId]: 'confirmed' },
          }));
        })
        .catch(() => {
          if (!isAccountScopeCurrent(scope)) return;
          // Server failed — asset stays out of the watchlist, mark as failed
          set((state) => ({
            coOwnWatchStatus: { ...state.coOwnWatchStatus, [assetId]: 'failed' },
          }));
        });
    }
  },
  isCoOwnWatched: (assetId) => get().coOwnWatchlist.includes(assetId),
  hydrateCoOwnWatchlist: async () => {
    const scope = getAccountScope();
    if (!scope.ownerId) return;
    try {
      const items = await fetchCoOwnWatchlist(200);
      if (!isAccountScopeCurrent(scope)) return;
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

  // Saved searches render from this local cache; server-backed status is only
  // asserted after the upsert response has been confirmed.
  savedSearches: [],
  addSavedSearch: (search) => {
    const scope = getAccountScope();
    beginSavedSearchMutation(scope.generation);
    // Deduplicate on the FULL selection — normalized query plus every
    // filter facet — matching the server's (user, query + filters) dedupe
    // and the "is saved" checks on the search surfaces. Query-only dedupe
    // used to collapse facet variants into one row: saving "nike"·M then
    // "nike"·L overwrote the first alert while the UI still reported the
    // variant unsaved.
    const normalized = savedSearchQueryKey(search.query);
    const incomingSignature = savedSearchFilterSignature(search.filters);
    const existing = get().savedSearches.find(
      (s) =>
        savedSearchQueryKey(s.query) === normalized &&
        savedSearchFilterSignature(s.filters) === incomingSignature
    );
    const searchId = existing?.id ?? makeStableId('saved_search');
    const identity = savedSearchIdentityKey(search.query, search.filters);
    const intentVersion = beginSavedSearchIntent(scope.generation, identity);
    const intentKey = savedSearchQueueKey(scope.generation, identity);
    if (existing && !savedSearchConfirmedAlertsByKey.has(intentKey)) {
      rememberSavedSearchAlerts(scope.generation, identity, existing.alertsEnabled);
    }
    set((state) => {
      if (existing) {
        return {
          savedSearches: state.savedSearches.map((s) =>
            s.id === existing.id
              ? { ...s, ...search, id: existing.id, createdAt: existing.createdAt, syncStatus: 'pending' as const, pendingAction: 'save' as const }
              : s
          ),
        };
      }
      const newSearch: SavedSearch = {
        ...search,
        id: searchId,
        createdAt: new Date().toISOString(),
        syncStatus: 'pending',
        pendingAction: 'save',
      };
      return { savedSearches: [newSearch, ...state.savedSearches] };
    });
    return enqueueSavedSearchWrite(scope.generation, identity, async () => {
      assertAccountScopeCurrent(scope);
      const remote = await upsertSavedSearchOnApi({
        id: savedSearchCanonicalId(scope.generation, identity, searchId),
        query: search.query,
        filters: search.filters as RemoteSavedSearchFilters,
        alertsEnabled: search.alertsEnabled,
      });
      assertAccountScopeCurrent(scope);
      rememberSavedSearchCanonicalId(scope.generation, identity, remote.id);
      rememberSavedSearchAlerts(scope.generation, identity, remote.alertsEnabled);
      return remote;
    })
      .then((remote) => {
        if (!isAccountScopeCurrent(scope)) return { status: 'failed' as const };
        if (!isLatestSavedSearchIntent(scope.generation, identity, intentVersion)) return { status: 'unknown' as const };
        const queuedIds = scope.ownerId
          ? queuedSavedSearchWriteIds(scope.ownerId, scope.generation, identity, remote.id)
          : [];
        const replayInFlight = queuedIds.length > 0 && useOfflineQueue.getState().isProcessing;
        if (replayInFlight) {
          set((state) => ({ savedSearches: state.savedSearches.map((s) =>
            savedSearchIdentityKey(s.query, s.filters) === identity
              ? { ...s, syncStatus: 'queued', pendingAction: 'save' }
              : s,
          ) }));
          return { status: 'queued' as const };
        }
        for (const queuedId of queuedIds) useOfflineQueue.getState().removeFromQueue(queuedId);
        // Server dedupe may resolve to a different canonical row (e.g. the
        // same query+filters saved on another device) — adopt its id.
        if (remote.id !== searchId) {
          set((state) => ({
            savedSearches: state.savedSearches.map((s) =>
              s.id === searchId ? { ...s, id: remote.id } : s
            ),
          }));
        }
        if (isLatestSavedSearchIntent(scope.generation, identity, intentVersion)) {
        set((state) => ({ savedSearches: state.savedSearches.map((s) =>
          savedSearchIdentityKey(s.query, s.filters) === identity ? { ...s, syncStatus: 'confirmed', pendingAction: undefined } : s,
          ) }));
        }
        return { status: 'confirmed' as const };
      })
      .catch((error) => {
        const parsed = parseApiError(error);
        const queued = parsed.code === OFFLINE_WRITE_QUEUED_CODE;
        const unknown = isUnknownSavedSearchOutcome(error);
        const status = queued ? 'queued' as const : unknown ? 'unknown' as const : 'failed' as const;
        if (isAccountScopeCurrent(scope) && isLatestSavedSearchIntent(scope.generation, identity, intentVersion)) set((state) => ({ savedSearches: state.savedSearches.map((s) =>
          savedSearchIdentityKey(s.query, s.filters) === identity
            ? { ...s, syncStatus: status, pendingAction: 'save' }
            : s,
        ) }));
        return { status, error };
      })
      .finally(() => finishSavedSearchMutation(scope.generation));
  },
  removeSavedSearch: (id) => {
    const index = get().savedSearches.findIndex((s) => s.id === id);
    if (index < 0) return Promise.resolve({ status: 'confirmed' });
    const removed = get().savedSearches[index];
    const scope = getAccountScope();
    const identity = savedSearchIdentityKey(removed.query, removed.filters);
    const intentVersion = beginSavedSearchIntent(scope.generation, identity);
    beginSavedSearchMutation(scope.generation);
    set((state) => ({
      savedSearches: state.savedSearches.filter((s) => s.id !== id),
    }));
    return enqueueSavedSearchWrite(scope.generation, identity, () => {
      assertAccountScopeCurrent(scope);
      return deleteSavedSearchOnApi(savedSearchCanonicalId(scope.generation, identity, id));
    }).then(() => {
      assertAccountScopeCurrent(scope);
      if (!isLatestSavedSearchIntent(scope.generation, identity, intentVersion)) return { status: 'unknown' as const };
      const queuedIds = scope.ownerId
        ? queuedSavedSearchWriteIds(scope.ownerId, scope.generation, identity, id)
        : [];
      const replayInFlight = queuedIds.length > 0 && useOfflineQueue.getState().isProcessing;
      if (replayInFlight) {
        set((state) => ({
          savedSearches: [
            ...state.savedSearches.filter((search) => savedSearchIdentityKey(search.query, search.filters) !== identity),
            { ...removed, syncStatus: 'queued', pendingAction: 'delete' },
          ],
        }));
        return { status: 'queued' as const };
      }
      for (const queuedId of queuedIds) useOfflineQueue.getState().removeFromQueue(queuedId);
      savedSearchCanonicalIds.delete(savedSearchQueueKey(scope.generation, identity));
      savedSearchConfirmedAlertsByKey.delete(savedSearchQueueKey(scope.generation, identity));
      return { status: 'confirmed' as const };
    }).catch((error) => {
      const parsed = parseApiError(error);
      const queued = parsed.code === OFFLINE_WRITE_QUEUED_CODE;
      const unknown = isUnknownSavedSearchOutcome(error);
      if (isAccountScopeCurrent(scope) && isLatestSavedSearchIntent(scope.generation, identity, intentVersion) &&
          (queued || unknown)) {
        const status = queued ? 'queued' as const : 'unknown' as const;
        set((state) => {
          if (state.savedSearches.some((search) => savedSearchIdentityKey(search.query, search.filters) === identity)) {
            return { savedSearches: state.savedSearches.map((search) =>
              savedSearchIdentityKey(search.query, search.filters) === identity
                ? { ...search, syncStatus: status, pendingAction: 'delete' }
                : search,
            ) };
          }
          const next = [...state.savedSearches];
          next.splice(Math.min(index, next.length), 0, { ...removed, syncStatus: status, pendingAction: 'delete' });
          return { savedSearches: next };
        });
        return { status };
      }
      // Rollback on failure so the UI tells the truth (§11): the server
      // row still exists, so the search must still render. Reinserted at
      // its original position.
      if (isAccountScopeCurrent(scope) && isLatestSavedSearchIntent(scope.generation, identity, intentVersion)) {
        set((state) => {
          if (state.savedSearches.some((search) =>
            savedSearchIdentityKey(search.query, search.filters) === identity,
          )) return state;
          const next = [...state.savedSearches];
          next.splice(Math.min(index, next.length), 0, {
            ...removed,
            syncStatus: removed.pendingAction === 'delete' ? 'failed' : removed.syncStatus ?? 'unknown',
            pendingAction: removed.pendingAction === 'delete' ? 'delete' : removed.pendingAction,
          });
          return { savedSearches: next };
        });
      }
      throw error;
    }).finally(() => finishSavedSearchMutation(scope.generation));
  },
  toggleSavedSearchAlerts: (id) => {
    const current = get().savedSearches.find((s) => s.id === id);
    if (!current) return Promise.resolve({ status: 'confirmed' });
    const next = !current.alertsEnabled;
    const scope = getAccountScope();
    const identity = savedSearchIdentityKey(current.query, current.filters);
    const intentVersion = beginSavedSearchIntent(scope.generation, identity);
    const intentKey = savedSearchQueueKey(scope.generation, identity);
    if (!savedSearchConfirmedAlertsByKey.has(intentKey)) {
      rememberSavedSearchAlerts(scope.generation, identity, current.alertsEnabled);
    }
    beginSavedSearchMutation(scope.generation);
    set((state) => ({
      savedSearches: state.savedSearches.map((s) =>
        s.id === id ? { ...s, alertsEnabled: next, syncStatus: 'pending', pendingAction: 'alerts' } : s
      ),
    }));
    return enqueueSavedSearchWrite(scope.generation, identity, () => {
      assertAccountScopeCurrent(scope);
      return setSavedSearchAlertsEnabledOnApi(savedSearchCanonicalId(scope.generation, identity, id), next);
    }).then((remote) => {
      assertAccountScopeCurrent(scope);
      const canonicalId = remote.id ?? savedSearchCanonicalId(scope.generation, identity, id);
      const confirmedAlertsEnabled = remote.alertsEnabled ?? next;
      rememberSavedSearchCanonicalId(scope.generation, identity, canonicalId);
      rememberSavedSearchAlerts(scope.generation, identity, confirmedAlertsEnabled);
      if (!isLatestSavedSearchIntent(scope.generation, identity, intentVersion)) return { status: 'unknown' as const };
      const queuedIds = scope.ownerId
        ? queuedSavedSearchWriteIds(scope.ownerId, scope.generation, identity, canonicalId)
        : [];
      const replayInFlight = queuedIds.length > 0 && useOfflineQueue.getState().isProcessing;
      if (replayInFlight) {
        set((state) => ({ savedSearches: state.savedSearches.map((search) =>
          savedSearchIdentityKey(search.query, search.filters) === identity
            ? { ...search, alertsEnabled: next, syncStatus: 'queued', pendingAction: 'alerts' }
            : search,
        ) }));
        return { status: 'queued' as const };
      }
      if (isLatestSavedSearchIntent(scope.generation, identity, intentVersion)) {
        for (const queuedId of queuedIds) useOfflineQueue.getState().removeFromQueue(queuedId);
        set((state) => ({ savedSearches: state.savedSearches.map((search) =>
          savedSearchIdentityKey(search.query, search.filters) === identity
            ? { ...search, alertsEnabled: confirmedAlertsEnabled, syncStatus: 'confirmed', pendingAction: undefined }
            : search,
        ) }));
        if (scope.ownerId) {
          for (const queuedId of queuedSavedSearchWriteIds(scope.ownerId, scope.generation, identity, canonicalId)) {
            useOfflineQueue.getState().removeFromQueue(queuedId);
          }
        }
      }
      return { status: 'confirmed' as const };
    }).catch((error) => {
      const parsed = parseApiError(error);
      const queued = parsed.code === OFFLINE_WRITE_QUEUED_CODE;
      const unknown = isUnknownSavedSearchOutcome(error);
      if (isAccountScopeCurrent(scope) && isLatestSavedSearchIntent(scope.generation, identity, intentVersion) &&
          (queued || unknown)) {
        const status = queued ? 'queued' as const : 'unknown' as const;
        set((state) => ({ savedSearches: state.savedSearches.map((search) =>
          savedSearchIdentityKey(search.query, search.filters) === identity
            ? { ...search, alertsEnabled: next, syncStatus: status, pendingAction: 'alerts' }
            : search,
        ) }));
        return { status };
      }
      // Rollback on failure — the server still holds the previous value.
      if (isAccountScopeCurrent(scope) && isLatestSavedSearchIntent(scope.generation, identity, intentVersion)) {
        const confirmedAlertsEnabled = savedSearchConfirmedAlertsByKey.get(intentKey) ?? current.alertsEnabled;
        set((state) => ({
          savedSearches: state.savedSearches.map((s) =>
            savedSearchIdentityKey(s.query, s.filters) === identity
              ? { ...s, alertsEnabled: confirmedAlertsEnabled, syncStatus: 'confirmed', pendingAction: undefined }
              : s
          ),
        }));
      }
      throw error;
    }).finally(() => finishSavedSearchMutation(scope.generation));
  },
  toggleSavedSearchPin: (id) => {
    const current = get().savedSearches.find((s) => s.id === id);
    if (!current) return Promise.resolve({ status: 'confirmed' });
    const next = !(current.isPinned ?? false);
    const scope = getAccountScope();
    const identity = savedSearchIdentityKey(current.query, current.filters);
    const intentVersion = beginSavedSearchIntent(scope.generation, identity);
    beginSavedSearchMutation(scope.generation);
    set((state) => ({
      savedSearches: state.savedSearches.map((s) =>
        s.id === id ? { ...s, isPinned: next, syncStatus: 'pending', pendingAction: 'pin' } : s
      ),
    }));
    return enqueueSavedSearchWrite(scope.generation, identity, () => {
      assertAccountScopeCurrent(scope);
      return setSavedSearchPinnedOnApi(savedSearchCanonicalId(scope.generation, identity, id), next);
    }).then((remote) => {
      assertAccountScopeCurrent(scope);
      const canonicalId = remote.id ?? savedSearchCanonicalId(scope.generation, identity, id);
      const confirmedPinned = remote.isPinned ?? next;
      rememberSavedSearchCanonicalId(scope.generation, identity, canonicalId);
      if (!isLatestSavedSearchIntent(scope.generation, identity, intentVersion)) return { status: 'unknown' as const };
      const queuedIds = scope.ownerId
        ? queuedSavedSearchWriteIds(scope.ownerId, scope.generation, identity, canonicalId)
        : [];
      const replayInFlight = queuedIds.length > 0 && useOfflineQueue.getState().isProcessing;
      if (replayInFlight) {
        set((state) => ({ savedSearches: state.savedSearches.map((search) =>
          savedSearchIdentityKey(search.query, search.filters) === identity
            ? { ...search, isPinned: next, syncStatus: 'queued', pendingAction: 'pin' }
            : search,
        ) }));
        return { status: 'queued' as const };
      }
      for (const queuedId of queuedIds) useOfflineQueue.getState().removeFromQueue(queuedId);
      set((state) => ({ savedSearches: state.savedSearches.map((search) =>
        savedSearchIdentityKey(search.query, search.filters) === identity
          ? { ...search, isPinned: confirmedPinned, syncStatus: 'confirmed', pendingAction: undefined }
          : search,
      ) }));
      return { status: 'confirmed' as const };
    }).catch((error) => {
      const parsed = parseApiError(error);
      const queued = parsed.code === OFFLINE_WRITE_QUEUED_CODE;
      const unknown = isUnknownSavedSearchOutcome(error);
      if (isAccountScopeCurrent(scope) && isLatestSavedSearchIntent(scope.generation, identity, intentVersion) &&
          (queued || unknown)) {
        const status = queued ? 'queued' as const : 'unknown' as const;
        set((state) => ({ savedSearches: state.savedSearches.map((search) =>
          savedSearchIdentityKey(search.query, search.filters) === identity
            ? { ...search, isPinned: next, syncStatus: status, pendingAction: 'pin' }
            : search,
        ) }));
        return { status };
      }
      // Rollback on failure — the server still holds the previous pin state.
      if (isAccountScopeCurrent(scope) && isLatestSavedSearchIntent(scope.generation, identity, intentVersion)) {
        const previousPinned = current.isPinned ?? false;
        set((state) => ({
          savedSearches: state.savedSearches.map((s) =>
            savedSearchIdentityKey(s.query, s.filters) === identity
              ? { ...s, isPinned: previousPinned, syncStatus: 'confirmed', pendingAction: undefined }
              : s
          ),
        }));
      }
      throw error;
    }).finally(() => finishSavedSearchMutation(scope.generation));
  },
  hydrateSavedSearches: async () => {
    const scope = getAccountScope();
    if (!scope.ownerId) return;
    const requestId = ++savedSearchHydrationRequestId;
    const mutationState = savedSearchMutationState(scope.generation);
    mutationState.hydrations += 1;
    const mutationVersion = mutationState.version;
    try {
      const remote = await listSavedSearchesFromApi();
      if (!isAccountScopeCurrent(scope)) return;
      if (requestId !== savedSearchHydrationRequestId) return;
      if (mutationState.pending > 0 || mutationVersion !== mutationState.version) return;
      const remoteMapped: SavedSearch[] = remote.map((r) => ({
        id: r.id,
        query: r.query,
        filters: {
          ...r.filters,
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
          minPrice: typeof r.filters?.minPrice === 'number'
            ? r.filters.minPrice
            : typeof r.filters?.priceMin === 'number' ? r.filters.priceMin : undefined,
          maxPrice: typeof r.filters?.maxPrice === 'number'
            ? r.filters.maxPrice
            : typeof r.filters?.priceMax === 'number' ? r.filters.priceMax : undefined,
          category: typeof r.filters?.category === 'string' ? r.filters.category : undefined,
          // The declared facets must survive the round-trip like the rest —
          // a replayed search silently losing a colour constraint would
          // hand the buyer a wider set than they saved.
          colours: Array.isArray(r.filters?.colours)
            ? (r.filters.colours as unknown[]).filter((v): v is string => typeof v === 'string')
            : undefined,
          materials: Array.isArray(r.filters?.materials)
            ? (r.filters.materials as unknown[]).filter((v): v is string => typeof v === 'string')
            : undefined,
          // The two newest facets must survive the round-trip or a replayed
          // search silently loses the constraint the buyer saved (and the alert
          // matcher would have been the only surface honouring it).
          openToOffers: typeof r.filters?.openToOffers === 'boolean' ? r.filters.openToOffers : undefined,
          minSellerRating:
            typeof r.filters?.minSellerRating === 'number' ? r.filters.minSellerRating : undefined,
        },
        alertsEnabled: r.alertsEnabled,
        // Migration 432 — the server's pin state leads the merge (its list
        // already orders pinned rows first); absent on pre-migration rows.
        isPinned: r.isPinned === true,
        syncStatus: 'confirmed',
        createdAt: r.createdAt,
      }));
      for (const search of remoteMapped) {
        const searchIdentity = savedSearchIdentityKey(search.query, search.filters);
        rememberSavedSearchCanonicalId(scope.generation, searchIdentity, search.id);
        rememberSavedSearchAlerts(scope.generation, searchIdentity, search.alertsEnabled);
      }
      const identity = (search: Pick<SavedSearch, 'query' | 'filters'>) =>
        savedSearchIdentityKey(search.query, search.filters);
      const remoteByIdentity = new Map(remoteMapped.map((search) => [identity(search), search]));
      const localRows = get().savedSearches;
      const queuedIdentity = (search: SavedSearch) => hasQueuedSavedSearchWrite(
        scope.ownerId,
        scope.generation,
        identity(search),
        search.id,
      );
      // Local-only searches (created offline or before server persistence
      // existed) are kept and backfilled to the server below. A matching
      // query alone is insufficient: its saved size, price, or other facets
      // may describe a different search and a different alert.
      const unsynced = localRows.filter((search) => {
        const remoteSearch = remoteByIdentity.get(identity(search));
        const outstanding = queuedIdentity(search);
        if (search.pendingAction === 'delete') return !!remoteSearch || outstanding;
        if (!remoteSearch) return true;
        if (outstanding) return false;
        const hasIntent = search.syncStatus === 'pending' || search.syncStatus === 'queued' ||
          search.syncStatus === 'unknown' || search.syncStatus === 'failed';
        return hasIntent && remoteSearch.alertsEnabled !== search.alertsEnabled;
      });
      const backfillCandidates = unsynced.filter((search) =>
        !queuedIdentity(search) && search.pendingAction !== 'delete',
      );
      set((state) => {
        const localById = new Map(state.savedSearches.map((s) => [s.id, s]));
        const localByIdentity = new Map(state.savedSearches.map((s) => [identity(s), s]));
        return {
          savedSearches: [
            ...remoteMapped.map((r) => {
              const local = localById.get(r.id) ?? localByIdentity.get(identity(r));
              if (!local) return r;
              const localIdentity = identity(local);
              const outstanding = queuedIdentity(local);
              if (local.pendingAction === 'delete') {
                return {
                  ...local,
                  lastCheckedAt: local.lastCheckedAt,
                  lastMatchCount: local.lastMatchCount,
                  syncStatus: outstanding ? 'queued' as const : 'failed' as const,
                };
              }
              const hasPendingIntent = !!local.pendingAction || local.syncStatus === 'pending' || local.syncStatus === 'queued' ||
                local.syncStatus === 'unknown' || local.syncStatus === 'failed';
              if (outstanding) {
                return {
                  ...local,
                  lastCheckedAt: local.lastCheckedAt,
                  lastMatchCount: local.lastMatchCount,
                  syncStatus: 'queued' as const,
                };
              }
              if (hasPendingIntent && r.alertsEnabled !== local.alertsEnabled) {
                return { ...local, syncStatus: 'pending' as const, pendingAction: local.pendingAction ?? 'save' as const };
              }
              return {
                ...r,
                lastCheckedAt: local.lastCheckedAt,
                lastMatchCount: local.lastMatchCount,
                syncStatus: 'confirmed' as const,
              };
            }),
          ...unsynced
            .filter((search) => !remoteByIdentity.has(identity(search)))
            .map((search) => ({
              ...search,
              syncStatus: queuedIdentity(search) ? 'queued' as const : 'pending' as const,
              pendingAction: search.pendingAction ?? 'save' as const,
            })),
          ],
        };
      });
      // Backfill local-only entries so the matcher can alert on them too.
      for (const local of backfillCandidates) {
        if (!isAccountScopeCurrent(scope)) return;
        const localIdentity = identity(local);
        const currentBeforeBackfill = get().savedSearches.find(
          (search) => identity(search) === localIdentity,
        );
        if (!currentBeforeBackfill) continue;
        let backfillIntentVersion: number | null = null;
        const canonical = await enqueueSavedSearchWrite(scope.generation, localIdentity, async () => {
          // A delete may have removed this search while the hydration was
          // waiting behind another write. Never recreate a row after deletion.
          const current = get().savedSearches.find((search) => identity(search) === localIdentity);
          if (!current || !isAccountScopeCurrent(scope)) return null;
          const writeIntentVersion = currentSavedSearchIntentVersion(scope.generation, localIdentity);
          backfillIntentVersion = writeIntentVersion;
          const response = await upsertSavedSearchOnApi({
            id: savedSearchCanonicalId(scope.generation, localIdentity, current.id),
            query: current.query,
            filters: current.filters as RemoteSavedSearchFilters,
            alertsEnabled: current.alertsEnabled,
          });
          assertAccountScopeCurrent(scope);
          // Canonical ID belongs to this stable identity and is needed by
          // queued newer writes (for example a delete ordered behind this
          // backfill). It does not mutate row state or confirm the stale intent.
          rememberSavedSearchCanonicalId(scope.generation, localIdentity, response.id);
          return { response, intentVersion: writeIntentVersion };
        }).catch((error) => {
          if (isAccountScopeCurrent(scope) && backfillIntentVersion !== null &&
              isLatestSavedSearchIntent(scope.generation, localIdentity, backfillIntentVersion)) {
            const parsed = parseApiError(error);
            const queued = parsed.code === OFFLINE_WRITE_QUEUED_CODE;
            const unknown = isUnknownSavedSearchOutcome(error);
            set((state) => ({ savedSearches: state.savedSearches.map((search) =>
              identity(search) === localIdentity
                ? { ...search, syncStatus: queued ? 'queued' : unknown ? 'unknown' : 'failed', pendingAction: search.pendingAction ?? 'save' }
                : search,
            ) }));
          }
          return null;
        });
        if (!canonical || !isAccountScopeCurrent(scope)) {
          continue;
        }
        if (!isLatestSavedSearchIntent(scope.generation, localIdentity, canonical.intentVersion)) continue;
        // Adopt the server ID only while this identity is still present. Keep
        // the current row's values; this POST may have overlapped a toggle.
        set((state) => ({
          savedSearches: state.savedSearches.map((search) =>
            identity(search) === localIdentity ? { ...search, id: canonical.response.id, syncStatus: 'confirmed', pendingAction: undefined } : search,
          ),
        }));
      }
    } catch {
      // A failed list cannot prove whether an interrupted local write reached
      // the server. Preserve it as an unknown outcome so the UI offers retry
      // and does not leave a stale "Syncing" claim indefinitely.
      if (isAccountScopeCurrent(scope) && mutationState.pending === 0) {
        set((state) => ({ savedSearches: state.savedSearches.map((search) =>
          search.syncStatus === 'pending' ? { ...search, syncStatus: 'unknown' } : search,
        ) }));
      }
    } finally {
      mutationState.hydrations = Math.max(0, mutationState.hydrations - 1);
      if (mutationState.pending === 0 && mutationState.hydrations === 0 &&
          savedSearchMutationStateByGeneration.get(scope.generation) === mutationState) {
        savedSearchMutationStateByGeneration.delete(scope.generation);
      }
    }
  },
  updateSavedSearchMeta: (id, updates) => {
    set((state) => ({
      savedSearches: state.savedSearches.map((s) =>
        s.id === id ? { ...s, ...updates } : s
      ),
    }));
  },
  markAllSavedSearchesSeen: () => {
    set((state) => {
      const now = new Date().toISOString();
      return {
        savedSearches: state.savedSearches.map((s) => ({
          ...s,
          lastCheckedAt: now,
          lastMatchCount: 0,
        })),
      };
    });
  },

  savedAddress: null,
  saveAddress: (address) => set({ savedAddress: address }),
  clearSavedAddress: () => set({ savedAddress: null }),
  savedPaymentMethod: null,
  savePaymentMethod: (paymentMethod) => set({ savedPaymentMethod: paymentMethod }),
  clearSavedPaymentMethod: () => set({ savedPaymentMethod: null }),

  twoFactorEnabled: false,
  setTwoFactorEnabled: (enabled) => {
    set({ twoFactorEnabled: enabled });
    persistLocalAuthSnapshot(get().currentUser, enabled, authStoreGeneration);
  },

  accountPreferences: { holidayMode: false, privateProfile: false },
  updateAccountPreferences: (updates) => {
    const scope = getAccountScope();
    const prev = get().accountPreferences;
    set((state) => ({
      accountPreferences: { ...state.accountPreferences, ...updates },
    }));
    return updateUserAccountPreferences(updates)
      .then(() => {
        // Nothing to adopt: this endpoint answers with an empty 204, so the
        // optimistic value stands unless the server says otherwise. A late
        // answer for an account the reader has left changes nothing here.
      })
      .catch((error) => {
        if (isAccountScopeCurrent(scope)) {
          // Rollback on failure — restore previous state so the UI stays
          // truthful (same convention as updatePostagePreferences).
          set({ accountPreferences: prev });
        }
        throw error;
      });
  },
  hydrateAccountPreferences: async () => {
    const scope = getAccountScope();
    if (!scope.ownerId) return;
    try {
      const preferences = await fetchAccountPreferences();
      if (!isAccountScopeCurrent(scope)) return;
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
  /**
   * Optimistic, then persisted — and the rejection is handed back to the
   * surface that asked. It already rolls the visible state back, so a settings
   * row that flipped and flipped back without explanation was the store
   * keeping a fact to itself: the reader saw a control that lied, then a
   * control that silently changed its mind. The caller owns what the reader is
   * told about why.
   */
  updatePostagePreferences: (updates) => {
    const scope = getAccountScope();
    const prev = get().postagePreferences;
    set((state) => ({
      postagePreferences: { ...state.postagePreferences, ...updates },
    }));
    return updateUserPostagePreferences(updates)
      .then((postage) => {
        // The answered row replaces the optimistic one. The server validates the
        // percent bound and answers with the carrier this account actually has;
        // keeping our guess would leave the screen showing a setting the server
        // declined to store.
        if (isAccountScopeCurrent(scope)) set({ postagePreferences: postage });
      })
      .catch((error) => {
        if (isAccountScopeCurrent(scope)) {
          // Rollback on failure — restore previous state so UI stays truthful
          set({ postagePreferences: prev });
        }
        throw error;
      });
  },
  hydratePostagePreferences: async () => {
    const scope = getAccountScope();
    if (!scope.ownerId) return;
    try {
      const postage = await fetchPostagePreferences();
      if (!isAccountScopeCurrent(scope)) return;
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
    const scope = getAccountScope();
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
      return Promise.resolve();
    }

    return updateUserPersonalisation(updates)
      .then(() => {
        // This endpoint answers with an empty 204, so the optimistic choice
        // stands unless the server refuses it. A late answer for an account the
        // reader has left applies to neither account.
      })
      .catch((error) => {
        if (isAccountScopeCurrent(scope)) {
          // Rollback on failure — restore previous state so the UI stays
          // truthful (same convention as updatePostagePreferences).
          set({ personalisationPreferences: prev });
        }
        throw error;
      });
  },
  syncPersonalisationPreferences: async () => {
    const scope = getAccountScope();
    if (!scope.ownerId || !get().isAuthenticated) {
      return;
    }
    if (get().personalisationPendingSync) {
      try {
        await updateUserPersonalisation(get().personalisationPreferences);
        if (!isAccountScopeCurrent(scope)) return;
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
      if (!isAccountScopeCurrent(scope)) return;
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
        c.id === id ? { ...c, unread: false, unreadCount: 0, markedUnread: false } : c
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
    const scope = getAccountScope();
    const convo = get().conversations.find((c) => c.id === id);
    const wasUnread = convo ? convo.unread : false;
    const nextUnread = !wasUnread;
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === id ? { ...c, unread: nextUnread, markedUnread: nextUnread } : c
      ),
    }));
    return setConversationUnreadOnApi(id, nextUnread).then(() => {
      assertAccountScopeCurrent(scope);
    }).catch((error) => {
      if (!isAccountScopeCurrent(scope)) throw error;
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
    const scope = getAccountScope();
    const convo = get().conversations.find((c) => c.id === id);
    const wasPinned = convo ? Boolean(convo.isPinned) : false;
    const nextPinned = !wasPinned;
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === id ? { ...c, isPinned: nextPinned } : c
      ),
    }));
    return pinConversationOnApi(id, nextPinned).then(() => {
      assertAccountScopeCurrent(scope);
    }).catch((error) => {
      if (!isAccountScopeCurrent(scope)) throw error;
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
    const scope = getAccountScope();
    if (!scope.ownerId) return;
    try {
      const entries = await getBlockedUsers();
      if (!isAccountScopeCurrent(scope)) return;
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
    const scope = getAccountScope();
    if (!scope.ownerId) return;
    try {
      const entries = await getMutedUsers();
      if (!isAccountScopeCurrent(scope)) return;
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
    const scope = getAccountScope();
    if (!scope.ownerId) return;
    try {
      const entries = await getRestrictedUsers();
      if (!isAccountScopeCurrent(scope)) return;
      set({ restrictedUsers: entries.map((e) => e.id) });
    } catch {
      // Best-effort — restrict list hydration must not block app usage.
    }
  },
  mutedConversationIds: [],
  toggleMutedConversation: (id) => {
    const scope = getAccountScope();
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
    return (wasMuted ? unmuteConversationOnApi(id) : muteConversationOnApi(id)).then(() => {
      assertAccountScopeCurrent(scope);
    }).catch((error) => {
        if (!isAccountScopeCurrent(scope)) throw error;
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
    const scope = getAccountScope();
    const previous = get().readReceiptsEnabled;
    set({ readReceiptsEnabled: v });
    return updateChatPrivacy({ readReceiptsEnabled: v })
      .then(() => assertAccountScopeCurrent(scope))
      .catch((error) => {
        if (!isAccountScopeCurrent(scope)) throw error;
        // Revert optimistic state so the UI tells the truth (§11): the setting
        // did not persist server-side. The toggle will visually snap back.
        set({ readReceiptsEnabled: previous });
        throw error;
      });
  },
  allowMessagesFrom: 'everyone',
  setAllowMessagesFrom: (v) => {
    const scope = getAccountScope();
    const previous = get().allowMessagesFrom;
    set({ allowMessagesFrom: v });
    return updateChatPrivacy({ allowMessagesFrom: v })
      .then(() => assertAccountScopeCurrent(scope))
      .catch((error) => {
        if (!isAccountScopeCurrent(scope)) throw error;
        // Revert optimistic state so the UI tells the truth (§11).
        set({ allowMessagesFrom: previous });
        throw error;
      });
  },
  archivedConversationIds: [],
  toggleArchivedConversation: (id) => {
    const scope = getAccountScope();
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
    return (wasArchived ? unarchiveConversationOnApi(id) : archiveConversationOnApi(id)).then(() => {
      assertAccountScopeCurrent(scope);
    }).catch((error) => {
        if (!isAccountScopeCurrent(scope)) throw error;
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
    const scope = getAccountScope();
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
    return acceptMessageRequestOnApi(id).then(() => {
      assertAccountScopeCurrent(scope);
    }).catch((error) => {
      if (!isAccountScopeCurrent(scope)) throw error;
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
    const scope = getAccountScope();
    const wasRequest = get().messageRequests.includes(id);
    const previousConversation = get().conversations.find((c) => c.id === id) ?? null;
    // Optimistic update — drop the request and the conversation immediately.
    set((state) => ({
      messageRequests: state.messageRequests.filter((rid) => rid !== id),
      conversations: state.conversations.filter((c) => c.id !== id),
    }));
    return declineMessageRequestOnApi(id).then(() => {
      assertAccountScopeCurrent(scope);
    }).catch((error) => {
      if (!isAccountScopeCurrent(scope)) throw error;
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
    const scope = getAccountScope();
    const previous = get().offersInChatEnabled;
    set({ offersInChatEnabled: v });
    return updateChatPrivacy({ offersInChatEnabled: v })
      .then(() => assertAccountScopeCurrent(scope))
      .catch((error) => {
        if (!isAccountScopeCurrent(scope)) throw error;
        set({ offersInChatEnabled: previous });
        throw error;
      });
  },
  orderUpdatesInChatEnabled: true,
  setOrderUpdatesInChatEnabled: (v) => {
    const scope = getAccountScope();
    const previous = get().orderUpdatesInChatEnabled;
    set({ orderUpdatesInChatEnabled: v });
    return updateChatPrivacy({ orderUpdatesInChatEnabled: v })
      .then(() => assertAccountScopeCurrent(scope))
      .catch((error) => {
        if (!isAccountScopeCurrent(scope)) throw error;
        set({ orderUpdatesInChatEnabled: previous });
        throw error;
      });
  },
  hydrateChatPrivacy: async () => {
    const scope = getAccountScope();
    if (!scope.ownerId) return;
    try {
      const prefs = await fetchChatPrivacy();
      if (!isAccountScopeCurrent(scope)) return;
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
  mutedWords: [],
  loadMutedWords: async () => {
    const scope = getAccountScope();
    const words = await fetchMutedWords();
    if (!isAccountScopeCurrent(scope)) return;
    // Server is the source of truth — replace wholesale so a stale local
    // edit can't outvote what is actually saved. Failures propagate: the
    // login bootstrap swallows (best-effort), the management screen surfaces
    // them as its load-error state.
    set({ mutedWords: words });
  },
  addMutedWord: (word) => {
    const scope = getAccountScope();
    const trimmed = word.trim();
    if (!trimmed) return Promise.resolve();
    const previous = get().mutedWords;
    // Case-insensitive duplicate guard — the server de-duplicates too, but
    // the UI must not offer an add that silently no-ops.
    if (previous.some((w) => w.toLowerCase() === trimmed.toLowerCase())) {
      return Promise.resolve();
    }
    const next = [...previous, trimmed];
    set({ mutedWords: next });
    return updateMutedWords(next)
      .then((saved) => {
        assertAccountScopeCurrent(scope);
        // Store the server's canonical list (trimmed + de-duplicated).
        set({ mutedWords: saved });
      })
      .catch((error) => {
        if (!isAccountScopeCurrent(scope)) throw error;
        // Rollback so the UI tells the truth (§11): the word did not persist.
        set({ mutedWords: previous });
        throw error;
      });
  },
  removeMutedWord: (word) => {
    const scope = getAccountScope();
    const previous = get().mutedWords;
    const next = previous.filter((w) => w.toLowerCase() !== word.toLowerCase());
    if (next.length === previous.length) return Promise.resolve();
    set({ mutedWords: next });
    return updateMutedWords(next)
      .then((saved) => {
        assertAccountScopeCurrent(scope);
        set({ mutedWords: saved });
      })
      .catch((error) => {
        if (!isAccountScopeCurrent(scope)) throw error;
        set({ mutedWords: previous });
        throw error;
      });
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
    const scope = getAccountScope();
    try {
      const apiReplies = await fetchQuickRepliesFromApi();
      assertAccountScopeCurrent(scope);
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
    } catch (error) {
      if (!isAccountScopeCurrent(scope)) throw error;
      set({ quickRepliesLoadFailed: true });
      throw new Error(namespaceT('common')('errors.quickRepliesLoadFailed'));
    }
  },
  addQuickReplyOnApi: async (role, title, message) => {
    const scope = getAccountScope();
    const created = await createQuickReplyOnApi({ role, title, body: message });
    assertAccountScopeCurrent(scope);
    const reply: QuickReply = { id: created.id, title: created.title, message: created.body };
    if (role === 'seller') {
      get().addSellerQuickReply(reply);
    } else {
      get().addBuyerQuickReply(reply);
    }
    return reply;
  },
  updateQuickReplyOnApi: async (role, index, title, message) => {
    const scope = getAccountScope();
    const replies = role === 'seller' ? get().sellerQuickReplies : get().buyerQuickReplies;
    const existing = replies[index];
    if (!existing) throw new Error(namespaceT('common')('errors.quickReplyNotFound'));
    await updateQuickReplyOnApi(existing.id, { title, body: message });
    assertAccountScopeCurrent(scope);
    const reply: QuickReply = { ...existing, title, message };
    if (role === 'seller') {
      get().updateSellerQuickReply(index, reply);
    } else {
      get().updateBuyerQuickReply(index, reply);
    }
  },
  removeQuickReplyOnApi: async (role, index) => {
    const scope = getAccountScope();
    const replies = role === 'seller' ? get().sellerQuickReplies : get().buyerQuickReplies;
    const existing = replies[index];
    if (!existing) throw new Error(namespaceT('common')('errors.quickReplyNotFound'));
    await deleteQuickReplyOnApi(existing.id);
    assertAccountScopeCurrent(scope);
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
  createSupportTicketOnApi: async (ticket, idempotencyKey) => {
    const scope = getAccountScope();
    const apiTicket = await createSupportTicketOnApi(
      ticket.orderId,
      ticket.topicId,
      ticket.topicLabel,
      ticket.details,
      ticket.evidenceMediaUrls,
      idempotencyKey,
    );
    assertAccountScopeCurrent(scope);
    set((state) => ({
      supportTickets: upsertSupportTicket(state.supportTickets, {
        ...apiTicket,
        createdAt: new Date(apiTicket.createdAt).getTime(),
        updatedAt: new Date(apiTicket.updatedAt).getTime(),
      }),
    }));
    return apiTicket.id;
  },
  loadSupportTicketsFromApi: async () => {
    const scope = getAccountScope();
    if (!scope.ownerId) return;
    const tickets = await listSupportTicketsFromApi();
    if (!isAccountScopeCurrent(scope)) return;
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
    const scope = getAccountScope();
    if (!scope.ownerId) return;
    const tickets = await listSupportTicketsForOrderFromApi(orderId);
    if (!isAccountScopeCurrent(scope)) return;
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
    const scope = getAccountScope();
    const apiTicket = await updateSupportTicketStatusOnApi(id, status);
    assertAccountScopeCurrent(scope);
    const updatedTicket: SupportTicket = {
      ...apiTicket,
      createdAt: new Date(apiTicket.createdAt).getTime(),
      updatedAt: new Date(apiTicket.updatedAt).getTime(),
    };
    set((state) => ({
      supportTickets: upsertSupportTicket(state.supportTickets, updatedTicket),
    }));
    return updatedTicket;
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
    const scope = getAccountScope();
    const ownerId = get().currentUser?.id;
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
    assertAccountScopeCurrent(scope);

    const newBot: ChatBot = {
      ...bot,
      id: result.id,
      type: 'custom',
      creatorId: ownerId ?? 'me',
      ownerId: ownerId ?? 'me',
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
    const scope = getAccountScope();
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
    assertAccountScopeCurrent(scope);

    set((state) => ({
      customBots: state.customBots.map((b) =>
        b.id === botId && b.type === 'custom' ? { ...b, ...updates } : b
      ),
    }));
  },
  deleteCustomBot: async (botId) => {
    const scope = getAccountScope();
    await deleteCustomBotOnApi(botId);
    assertAccountScopeCurrent(scope);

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
    const scope = getAccountScope();
    try {
      const [systemBots, customBots] = await Promise.all([
        fetchChatBotsFromApi(),
        fetchCustomBotsFromApi(),
      ]);
      assertAccountScopeCurrent(scope);

      set(() => ({
        availableChatBots: systemBots,
        customBots,
      }));
    } catch (error) {
      if (!isAccountScopeCurrent(scope)) throw error;
      // If API fails, keep existing persisted state as fallback
    }
  },
  providerConnections: [],
  loadProviderConnections: async () => {
    const scope = getAccountScope();
    try {
      const connections = await fetchConnectionsFromApi();
      if (!isAccountScopeCurrent(scope)) return;
      set({ providerConnections: connections });
    } catch {
      // Non-fatal
    }
  },
  createProviderConnection: async (input) => {
    const scope = getAccountScope();
    const result = await createConnectionFromApi(input);
    assertAccountScopeCurrent(scope);
    set((state) => ({
      providerConnections: [...state.providerConnections, result.connection],
    }));
  },
  deleteProviderConnection: async (connectionId) => {
    const scope = getAccountScope();
    const result = await deleteConnectionFromApi(connectionId);
    assertAccountScopeCurrent(scope);
    set((state) => ({
      providerConnections: state.providerConnections.filter((c) => c.id !== connectionId),
    }));
    return result.affectedAgents;
  },
  reverifyProviderConnection: async (connectionId) => {
    const scope = getAccountScope();
    const result = await reverifyConnectionFromApi(connectionId);
    assertAccountScopeCurrent(scope);
    set((state) => ({
      providerConnections: state.providerConnections.map((c) =>
        c.id === connectionId ? result.connection : c
      ),
    }));
  },
  agentRuns: [],
  loadAgentRuns: async (params) => {
    const scope = getAccountScope();
    try {
      const runs = await fetchAgentRunsFromApi(params);
      if (!isAccountScopeCurrent(scope)) return;
      set({ agentRuns: runs });
    } catch {
      // Non-fatal
    }
  },
  cancelAgentRun: async (runId) => {
    const scope = getAccountScope();
    await cancelAgentRunFromApi(runId);
    assertAccountScopeCurrent(scope);
    set((state) => ({
      agentRuns: state.agentRuns.map((r) =>
        r.id === runId ? { ...r, status: 'cancelled' as const } : r
      ),
    }));
  },
  playgroundResult: null,
  playgroundLoading: false,
  runPlayground: async (botId, message, conversationContext) => {
    const scope = getAccountScope();
    set({ playgroundLoading: true });
    try {
      const result = await runPlaygroundFromApi(botId, message, conversationContext);
      assertAccountScopeCurrent(scope);
      set({ playgroundResult: result, playgroundLoading: false });
    } catch (error) {
      if (isAccountScopeCurrent(scope)) set({ playgroundLoading: false });
      throw error;
    }
  },
  clearPlayground: () => {
    set({ playgroundResult: null });
  },
  pendingApprovals: [],
  loadPendingApprovals: async () => {
    const scope = getAccountScope();
    try {
      const approvals = await fetchPendingApprovalsFromApi();
      if (!isAccountScopeCurrent(scope)) return;
      set({ pendingApprovals: approvals });
    } catch {
      // Non-fatal
    }
  },
  approveRequest: async (approvalId, editedArguments) => {
    const scope = getAccountScope();
    await approveRequestFromApi(approvalId, editedArguments);
    assertAccountScopeCurrent(scope);
    set((state) => ({
      pendingApprovals: state.pendingApprovals.filter((a) => a.id !== approvalId),
    }));
  },
  rejectRequest: async (approvalId) => {
    const scope = getAccountScope();
    await rejectRequestFromApi(approvalId);
    assertAccountScopeCurrent(scope);
    set((state) => ({
      pendingApprovals: state.pendingApprovals.filter((a) => a.id !== approvalId),
    }));
  },
  botVersions: {},
  publishBot: async (botId, publishNotes) => {
    const scope = getAccountScope();
    const result = await publishBotFromApi(botId, publishNotes);
    assertAccountScopeCurrent(scope);
    // Update the bot's draft status in the store
    set((state) => ({
      customBots: state.customBots.map((b) =>
        b.id === botId ? { ...b, isDraft: false } : b
      ),
    }));
    // Reload versions
    assertAccountScopeCurrent(scope);
    await get().loadBotVersions(botId);
    assertAccountScopeCurrent(scope);
    return { versionId: result.versionId, versionNumber: result.versionNumber };
  },
  loadBotVersions: async (botId) => {
    const scope = getAccountScope();
    try {
      const versions = await fetchBotVersionsFromApi(botId);
      if (!isAccountScopeCurrent(scope)) return;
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
    const scope = getAccountScope();
    await rollbackBotFromApi(botId, versionId);
    assertAccountScopeCurrent(scope);
    // Reload the bot and its versions
    await get().loadBotsFromApi();
    assertAccountScopeCurrent(scope);
    await get().loadBotVersions(botId);
    assertAccountScopeCurrent(scope);
  },
  conversationDeployments: {},
  loadConversationDeployments: async (conversationId) => {
    const scope = getAccountScope();
    try {
      const deployments = await fetchConversationDeploymentsFromApi(conversationId);
      if (!isAccountScopeCurrent(scope)) return;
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
      name: getStorePersistenceName(MOCK_MODE),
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
      version: 5,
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
      merge: (persistedState, currentState) =>
        mergePersistedStoreState(persistedState, currentState, MOCK_MODE, MOCK_CONVERSATIONS),
      partialize: (state) => ({
        // Only persist user-critical data, not transient UI state
        hasCompletedOnboarding: state.hasCompletedOnboarding,
        privateStateByOwnerId: state.privateStateByOwnerId,
        privateStateActiveOwnerId: state.privateStateActiveOwnerId,
        unattributedLegacyPrivateState: state.unattributedLegacyPrivateState,
        wishlist: state.wishlist,
        wishlistIntents: state.wishlistIntents,
        savedProducts: state.savedProducts,
        cartItems: state.cartItems,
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
        userLooks: state.userLooks,
        __likedLooks: state.__likedLooks,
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
