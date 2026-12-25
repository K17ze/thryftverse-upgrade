import { fetchJson } from '../lib/apiClient';

interface RequestDataExportResponse {
  ok: true;
  requestId: string;
  /**
   * The categories the export endpoint really returns. This type used to declare only thirteen of
   * them, which is why an under-count read as a fact: everything the server sent beyond those thirteen
   * fields was invisible here, so the screen could not report the person's own listings, messages,
   * wallet records, reviews, saved items or follows even though the file they download contains them.
   * Keep this in step with the export builders (src/lib/exportRecordCounts.ts names the rule) and with
   * EXPORT_CATEGORY_KEYS below; dataExportCopyContract.test.ts fails when they drift.
   */
  export: {
    exportedAt?: string;
    user?: {
      id?: string;
      username?: string;
    };
    addresses?: unknown[];
    paymentMethods?: unknown[];
    sessions?: unknown[];
    interactions?: unknown[];
    orders?: unknown[];
    auctionBids?: unknown[];
    coOwnOrders?: unknown[];
    coOwnHoldings?: unknown[];
    consents?: unknown[];
    // The settings consent toggles (PATCH /users/me/consent) — one row per
    // user, sent as a row or null, same shape convention as the preference
    // rows below.
    privacyConsents?: Record<string, unknown> | null;
    complianceProfile?: Record<string, unknown> | null;
    kycCases?: unknown[];
    amlAlerts?: unknown[];
    aiUsageEvents?: unknown[];
    gdprHistory?: unknown[];
    listings?: unknown[];
    chatMessages?: unknown[];
    walletLedger?: unknown[];
    walletOperations?: unknown[];
    payoutRequests?: unknown[];
    orderReviews?: unknown[];
    savedListings?: unknown[];
    savedSearches?: unknown[];
    follows?: unknown[];
    blocks?: unknown[];
    // The server sends these as a row or as null when the account has none. The type says so, because
    // "absent" is a state the counting rule has to answer and a screen has to be able to show.
    notificationPreferences?: Record<string, unknown> | null;
    emailPreferences?: Record<string, unknown> | null;
    /**
     * The row caps the export applied — the server's own disclosure
     * (backend/api/src/lib/exportRowLimits.ts is its single source): a note
     * plus one entry per capped category, keyed by the payload's category
     * names. A bounded copy that says nothing about its bound reads as the
     * whole picture (Art. 15(3)), so the screen states the bound when a
     * category sits at it. The caps are the server's to state; this side
     * never keeps its own copy of a number.
     */
    rowLimits?: Record<string, number | string> | null;
  };
}

interface DeleteMyAccountResponse {
  ok: true;
  requestId: string;
  message: string;
}

export interface DataExportCategorySummary {
  key: string;
  /**
   * A copy-catalogue key, not display text. This module names the fields the export endpoint returns;
   * the words a person reads for them live in the catalogues (src/i18n/locales/en.json under
   * settings.dataExport.categories.*), which is the only place that can render them in the reader's
   * language. Display strings used to be hard-coded here, so this screen's category list was English
   * whatever the reader's language was.
   */
  labelKey: string;
  count: number;
}

export interface DataExportResult {
  requestId: string;
  exportedAt: string | null;
  username: string | null;
  estimatedRecords: number;
  categories: DataExportCategorySummary[];
  /** The caps the server disclosed for this export, or null when it sent
   *  none — the summary states the bound only against what arrived. */
  rowLimits: Record<string, number | string> | null;
  exportPayload: unknown;
}

export interface DeleteAccountResult {
  requestId: string;
  message: string;
}

/**
 * The categories this app knows how to export, paired with the catalogue key that holds their label.
 * Field names here are the API contract; the labels are not, and they do not belong in a data-access
 * module. Adding a category to the endpoint means adding one line here and its label in the catalogues.
 *
 * All twenty-eight categories the export builders gather are listed. The thirteen that used to be here
 * left out listings, messages, the wallet ledger and payouts, reviews, saved listings and searches,
 * follows, blocks, the compliance profile and the notification and email preference rows — so a person
 * was told their export held fewer records than the file they downloaded actually contained.
 */
const EXPORT_CATEGORY_KEYS: { key: keyof RequestDataExportResponse['export']; labelKey: string }[] = [
  { key: 'user', labelKey: 'dataExport.categories.user' },
  { key: 'addresses', labelKey: 'dataExport.categories.addresses' },
  { key: 'paymentMethods', labelKey: 'dataExport.categories.paymentMethods' },
  { key: 'sessions', labelKey: 'dataExport.categories.sessions' },
  { key: 'interactions', labelKey: 'dataExport.categories.interactions' },
  { key: 'orders', labelKey: 'dataExport.categories.orders' },
  { key: 'listings', labelKey: 'dataExport.categories.listings' },
  { key: 'auctionBids', labelKey: 'dataExport.categories.auctionBids' },
  { key: 'coOwnOrders', labelKey: 'dataExport.categories.coOwnOrders' },
  { key: 'coOwnHoldings', labelKey: 'dataExport.categories.coOwnHoldings' },
  { key: 'consents', labelKey: 'dataExport.categories.consents' },
  { key: 'privacyConsents', labelKey: 'dataExport.categories.privacyConsents' },
  { key: 'kycCases', labelKey: 'dataExport.categories.kycCases' },
  { key: 'amlAlerts', labelKey: 'dataExport.categories.amlAlerts' },
  { key: 'aiUsageEvents', labelKey: 'dataExport.categories.aiUsageEvents' },
  { key: 'gdprHistory', labelKey: 'dataExport.categories.gdprHistory' },
  { key: 'chatMessages', labelKey: 'dataExport.categories.chatMessages' },
  { key: 'walletLedger', labelKey: 'dataExport.categories.walletLedger' },
  { key: 'walletOperations', labelKey: 'dataExport.categories.walletOperations' },
  { key: 'payoutRequests', labelKey: 'dataExport.categories.payoutRequests' },
  { key: 'orderReviews', labelKey: 'dataExport.categories.orderReviews' },
  { key: 'savedListings', labelKey: 'dataExport.categories.savedListings' },
  { key: 'savedSearches', labelKey: 'dataExport.categories.savedSearches' },
  { key: 'follows', labelKey: 'dataExport.categories.follows' },
  { key: 'blocks', labelKey: 'dataExport.categories.blocks' },
  { key: 'complianceProfile', labelKey: 'dataExport.categories.complianceProfile' },
  { key: 'notificationPreferences', labelKey: 'dataExport.categories.notificationPreferences' },
  { key: 'emailPreferences', labelKey: 'dataExport.categories.emailPreferences' },
];

/**
 * Counts follow the same rule as the server's own summariser (src/lib/exportRecordCounts.ts): an array
 * of rows counts as its length, a single present record — the account row, the compliance profile, the
 * preference rows — counts as one, and metadata or absent records are not counted at all. Both sides
 * having one rule is the point: two different rules produce two different totals for the same file.
 */
export function summarizeExportCategories(
  payload: RequestDataExportResponse['export'] | undefined,
): DataExportCategorySummary[] {
  if (!payload) {
    return [];
  }

  return EXPORT_CATEGORY_KEYS.map(({ key, labelKey }) => {
    const value = payload[key];
    const count = Array.isArray(value)
      ? value.length
      : value && typeof value === 'object'
        ? 1
        : 0;
    return {
      key,
      labelKey,
      count,
    };
  });
}

function countEstimatedRecords(payload: RequestDataExportResponse['export'] | undefined) {
  // The same rows the screen renders, summed. A total that came from a different walk of the payload
  // would be free to disagree with the numbers printed under it.
  return summarizeExportCategories(payload).reduce((total, category) => total + category.count, 0);
}

/**
 * The categories whose count sits at a disclosed row cap — for those, the
 * exported copy is a bounded slice (the category's most recent rows), and the
 * summary says so. A category the caps do not name is either uncapped or a
 * single-row record: complete by definition, never listed here. The caps are
 * read from the server's disclosure, never from a copy kept on this side, so
 * a cap the server changes is a cap the screen states without a deploy.
 */
export function cappedExportCategories(
  categories: DataExportCategorySummary[],
  rowLimits: Record<string, number | string> | null | undefined,
): DataExportCategorySummary[] {
  if (!rowLimits) {
    return [];
  }
  return categories.filter((category) => {
    const cap = rowLimits[category.key];
    return typeof cap === 'number' && category.count >= cap;
  });
}

export async function requestMyDataExport(): Promise<DataExportResult> {
  const payload = await fetchJson<RequestDataExportResponse>('/users/me/export');

  return {
    requestId: payload.requestId,
    exportedAt: payload.export?.exportedAt ?? null,
    username: payload.export?.user?.username ?? null,
    estimatedRecords: countEstimatedRecords(payload.export),
    categories: summarizeExportCategories(payload.export),
    rowLimits: payload.export?.rowLimits ?? null,
    exportPayload: payload.export ?? null,
  };
}

/**
 * OAuth re-authentication proof for passwordless (OAuth-only) accounts.
 * The backend verifies `identityToken` against `auth_oauth_identities`.
 */
export interface DeleteAccountOauthProof {
  provider: 'google' | 'apple';
  identityToken: string;
}

/**
 * Permanently delete the account with server-side re-authentication.
 *
 * Sends the typed confirmation phrase ("DELETE"), an optional departure
 * reason, and — when 2FA is enabled — the current TOTP code. Identity is
 * re-verified with the current password for credential accounts, or with a
 * provider identity token (`oauth`) for OAuth-only accounts that have no
 * password hash. The backend verifies all of these before performing GDPR
 * erasure.
 */
export async function requestAccountDeletion(
  password: string | undefined,
  confirmPhrase: string,
  reason?: string,
  totpCode?: string,
  oauth?: DeleteAccountOauthProof,
): Promise<DeleteAccountResult> {
  const payload = await fetchJson<DeleteMyAccountResponse>('/users/me', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      reason: reason?.trim() || undefined,
      password: password || undefined,
      confirmPhrase: confirmPhrase?.trim() || undefined,
      totpCode: totpCode?.trim() || undefined,
      oauth: oauth ?? undefined,
    }),
  });

  return {
    requestId: payload.requestId,
    message: payload.message,
  };
}

/**
 * Request a GDPR data export. The backend processes the export synchronously
 * and returns the full payload inline (no async job or download URL).
 */
export async function requestDataExport(): Promise<DataExportResult> {
  return requestMyDataExport();
}

/* ─── Async DSAR export (Art. 12(3) — request → processing → ready link) ─── */

export type AsyncExportStatus = 'processing' | 'completed' | 'expired' | 'failed' | string;

export interface AsyncDataExportRequest {
  requestId: string;
  status: AsyncExportStatus;
}

export interface AsyncDataExportStatusResult {
  requestId: string;
  status: AsyncExportStatus;
  /** Time-limited signed download URL — only present while status is
   *  'completed' and the link has not expired. */
  downloadUrl: string | null;
  expiresAt: string | null;
  completedAt: string | null;
}

interface RequestAsyncExportResponse {
  ok: true;
  requestId: string;
  status: string;
}

interface ExportStatusResponse {
  ok: true;
  requestId: string;
  status: string;
  downloadUrl?: string | null;
  expiresAt?: string | null;
  completedAt?: string | null;
}

/**
 * Queue an asynchronous GDPR data export. The backend creates a
 * `gdpr_requests` row with status 'processing' and enqueues a worker job
 * that uploads the export bundle to S3 and stamps a signed download URL.
 * Poll `fetchDataExportRequestStatus` for the real outcome — the link only
 * exists once the worker completes.
 */
export async function requestAsyncDataExport(): Promise<AsyncDataExportRequest> {
  const payload = await fetchJson<RequestAsyncExportResponse>('/users/me/export/async', {
    method: 'POST',
  });
  return { requestId: payload.requestId, status: payload.status };
}

/**
 * Poll the real status of an async export request. Returns the signed
 * download URL only when the backend reports the export completed; an
 * expired link reports status 'expired' with downloadUrl null — never
 * surface a dead link as ready.
 */
export async function fetchDataExportRequestStatus(
  requestId: string,
): Promise<AsyncDataExportStatusResult> {
  const payload = await fetchJson<ExportStatusResponse>(
    `/users/me/export/${encodeURIComponent(requestId)}`,
  );
  return {
    requestId: payload.requestId,
    status: payload.status,
    downloadUrl: payload.downloadUrl ?? null,
    expiresAt: payload.expiresAt ?? null,
    completedAt: payload.completedAt ?? null,
  };
}

/**
 * Check the status of a previously requested export. Delegates to the real
 * status endpoint — calling this never creates a new export.
 */
export async function checkDataExportStatus(
  exportId: string,
): Promise<AsyncDataExportStatusResult> {
  return fetchDataExportRequestStatus(exportId);
}

export interface UpdateProfileInput {
  displayName?: string;
  username?: string;
  bio?: string;
  location?: string;
  website?: string;
  phone?: string;
  avatar?: string;
}

export async function updateUserProfile(input: UpdateProfileInput): Promise<void> {
  await fetchJson<{ ok: true }>('/users/me', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export interface UpdateAccountPreferencesInput {
  holidayMode?: boolean;
  /** Seller-declared holiday-mode return date (ISO-8601) or null to clear.
   *  Must be a future instant — the backend rejects past dates. Turning
   *  holidayMode off server-side clears the stored date automatically. */
  holidayModeUntil?: string | null;
  /** Seller-authored note shown to buyers while away; null clears it. */
  awayMessage?: string | null;
  privateProfile?: boolean;
}

export async function updateUserAccountPreferences(input: UpdateAccountPreferencesInput): Promise<void> {
  await fetchJson<{ ok: true }>('/users/me/preferences', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export interface AccountPreferencesResponse {
  holidayMode: boolean;
  holidayModeUntil: string | null;
  awayMessage: string | null;
  privateProfile: boolean;
}

/** Server-canonical account preferences — the login-time rehydrate source
 *  for the locally persisted `accountPreferences` cache. */
export async function fetchAccountPreferences(): Promise<AccountPreferencesResponse> {
  const payload = await fetchJson<{ ok: true; preferences: AccountPreferencesResponse }>(
    '/users/me/preferences',
  );
  return payload.preferences;
}

export interface PostagePreferences {
  carrierKey: string;
  freeShipping: boolean;
  bundleDiscount: boolean;
  /** W26-B (migration 346): percent off the item subtotal when a checkout
   *  bundles 2+ of this seller's listings. 0 = no discount. Integer 0–50. */
  bundleDiscountPct: number;
  /** W30-A (migration 354): combined-postage opt-in — a same-seller
   *  multi-item checkout bills the group's max single-item quote
   *  instead of the per-item sum. */
  combinedPostage: boolean;
}

export interface UpdatePostagePreferencesInput {
  carrierKey?: string;
  freeShipping?: boolean;
  bundleDiscount?: boolean;
  /** Integer 0–50 — the server validates the same bound. */
  bundleDiscountPct?: number;
  /** W30-A: users.combined_postage — boolean, server-validated. */
  combinedPostage?: boolean;
}

export async function fetchPostagePreferences(): Promise<PostagePreferences> {
  const payload = await fetchJson<{ ok: true; postage: PostagePreferences }>('/users/me/postage');
  return payload.postage;
}

export async function updateUserPostagePreferences(input: UpdatePostagePreferencesInput): Promise<PostagePreferences> {
  const payload = await fetchJson<{ ok: true; postage: PostagePreferences }>('/users/me/postage', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return payload.postage;
}

export interface UpdatePersonalisationInput {
  genderFilter?: string[];
  categoriesAndSizesPref?: string;
  brandsPref?: string;
  membersPref?: string;
}

export async function updateUserPersonalisation(input: UpdatePersonalisationInput): Promise<void> {
  await fetchJson<{ ok: true }>('/users/me/personalisation', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function fetchUserPersonalisation(): Promise<UpdatePersonalisationInput> {
  const payload = await fetchJson<{ ok: true; personalisation: UpdatePersonalisationInput }>('/users/me/personalisation');
  return payload.personalisation;
}

/* ─── My Sizes (migration 426) ─── */

export interface AccountSize {
  id: string;
  sizeLabel: string;
  createdAt: string;
}

/**
 * The buyer's declared size profile (eBay MySizesActivity grammar, OBSERVED
 * via REA). Owner-only; the account is the cross-device source of truth and
 * the device mirror in SettingsPreferencesContext stays the offline layer.
 * Re-adding a size in any casing returns the existing row — dedupe is
 * server-owned.
 */
export async function fetchMyAccountSizes(): Promise<AccountSize[]> {
  const payload = await fetchJson<{ ok: boolean; sizes?: unknown[] }>('/me/sizes');
  if (!Array.isArray(payload.sizes)) return [];
  return payload.sizes.flatMap((row) => {
    if (row == null || typeof row !== 'object') return [];
    const r = row as { id?: unknown; sizeLabel?: unknown; createdAt?: unknown };
    if (typeof r.id !== 'string' || typeof r.sizeLabel !== 'string') return [];
    return [{
      id: r.id,
      sizeLabel: r.sizeLabel,
      createdAt: typeof r.createdAt === 'string' ? r.createdAt : '',
    }];
  });
}

export async function addMyAccountSize(sizeLabel: string): Promise<AccountSize> {
  const payload = await fetchJson<{
    ok: boolean;
    size?: AccountSize;
    error?: string;
  }>('/me/sizes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sizeLabel }),
  });
  if (!payload.ok || !payload.size) {
    throw new Error(payload.error ?? 'The size could not be added');
  }
  return payload.size;
}

export async function removeMyAccountSize(id: string): Promise<void> {
  await fetchJson<{ ok: boolean }>(`/me/sizes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/* ─── Feed mutes (migration 427) ─── */

export type FeedMuteKind = 'category' | 'brand';

export interface FeedMute {
  id: string;
  kind: FeedMuteKind;
  value: string;
  createdAt: string;
}

/**
 * The buyer's category/brand feed tuning (eBay FeedPreferencesActivity
 * grammar, OBSERVED via REA). Enforced server-side in /feed/home — every
 * platform's home feed honours it. Owner-only; never public.
 */
export async function fetchMyFeedMutes(): Promise<FeedMute[]> {
  const payload = await fetchJson<{ ok: boolean; mutes?: unknown[] }>('/me/feed-mutes');
  if (!Array.isArray(payload.mutes)) return [];
  return payload.mutes.flatMap((row) => {
    if (row == null || typeof row !== 'object') return [];
    const r = row as { id?: unknown; kind?: unknown; value?: unknown; createdAt?: unknown };
    if (typeof r.id !== 'string' || typeof r.value !== 'string') return [];
    if (r.kind !== 'category' && r.kind !== 'brand') return [];
    return [{
      id: r.id,
      kind: r.kind,
      value: r.value,
      createdAt: typeof r.createdAt === 'string' ? r.createdAt : '',
    }];
  });
}

export async function addMyFeedMute(kind: FeedMuteKind, value: string): Promise<void> {
  const payload = await fetchJson<{ ok: boolean; error?: string }>('/me/feed-mutes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, value }),
  });
  if (!payload.ok) throw new Error(payload.error ?? 'The mute could not be added');
}

export async function removeMyFeedMute(id: string): Promise<void> {
  await fetchJson<{ ok: boolean }>(`/me/feed-mutes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/* ─── Chat Privacy Sync ─── */

export interface ChatPrivacySettings {
  readReceiptsEnabled: boolean;
  allowMessagesFrom: 'everyone' | 'following' | 'nobody';
  offersInChatEnabled: boolean;
  orderUpdatesInChatEnabled: boolean;
}

export async function fetchChatPrivacy(): Promise<ChatPrivacySettings> {
  const payload = await fetchJson<{ ok: true; chatPrivacy: ChatPrivacySettings }>('/users/me/chat-privacy');
  return payload.chatPrivacy;
}

export async function updateChatPrivacy(updates: Partial<ChatPrivacySettings>): Promise<ChatPrivacySettings> {
  const payload = await fetchJson<{ ok: true; chatPrivacy: ChatPrivacySettings }>('/users/me/chat-privacy', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  return payload.chatPrivacy;
}

/* ─── Chat Muted Words (wave 98) ─── */

// The viewer's own word list (users.muted_words). Receiver-side only:
// messages hitting a muted word are never deleted or altered — the thread
// collapses them behind a reveal, the inbox row and push preview show the
// neutral line. Replace-wholesale: the list is bounded (100 words, 50
// chars each, enforced server-side with the MUTED_WORDS_LIMIT code).

export const MUTED_WORDS_LIMIT = 100;
export const MUTED_WORD_MAX_LENGTH = 50;

export async function fetchMutedWords(): Promise<string[]> {
  const payload = await fetchJson<{ ok: true; mutedWords: string[] }>('/users/me/muted-words');
  return payload.mutedWords ?? [];
}

export async function updateMutedWords(words: string[]): Promise<string[]> {
  const payload = await fetchJson<{ ok: true; mutedWords: string[] }>('/users/me/muted-words', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ words }),
  });
  return payload.mutedWords ?? [];
}

/* ─── Privacy Preferences ─── */

export interface PrivacyPreferences {
  activityStatusVisible: boolean;
  searchVisibility: 'visible' | 'hidden';
}

export async function fetchPrivacyPreferences(): Promise<PrivacyPreferences> {
  const payload = await fetchJson<{ ok: true; privacyPreferences: PrivacyPreferences }>('/users/me/privacy-preferences');
  return payload.privacyPreferences;
}

/* ─── Activity Status ─── */

export async function updateActivityStatus(visible: boolean): Promise<boolean> {
  const payload = await fetchJson<{ ok: true; activityStatusVisible: boolean }>('/users/me/activity-status', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ visible }),
  });
  return payload.activityStatusVisible;
}

/* ─── Search Visibility ─── */

export async function updateSearchVisibility(visibility: 'visible' | 'hidden'): Promise<string> {
  const payload = await fetchJson<{ ok: true; searchVisibility: string }>('/users/me/search-visibility', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ visibility }),
  });
  return payload.searchVisibility;
}

/* ─── Locale Preferences ─── */

export interface LocalePreferences {
  locale: string | null;
  currencyCode: string;
  regionCode: string | null;
}

export async function updateLocalePreferences(updates: Partial<{
  locale: string;
  currencyCode: string;
  regionCode: string;
}>): Promise<LocalePreferences> {
  const payload = await fetchJson<{ ok: true; locale: LocalePreferences }>('/users/me/locale', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  return payload.locale;
}

/* ─── Connected Accounts ─── */

export interface ConnectedAccount {
  id: string;
  provider: 'google' | 'apple' | 'facebook';
  providerEmail: string | null;
  linkedAt: string;
  metadata: Record<string, unknown> | null;
}

export interface ConnectedAccountsResult {
  accounts: ConnectedAccount[];
  /**
   * Whether the account has an email/password credential. Sourced verbatim
   * from the payload — `false` when the backend reports none (or omits the
   * field on an older deploy) so the UI never claims a password exists when
   * it may not.
   */
  hasPassword: boolean;
}

export async function fetchConnectedAccounts(): Promise<ConnectedAccountsResult> {
  const payload = await fetchJson<{ ok: true; accounts: ConnectedAccount[]; hasPassword?: boolean }>('/users/me/connected-accounts');
  return { accounts: payload.accounts ?? [], hasPassword: payload.hasPassword === true };
}

export async function unlinkConnectedAccount(id: string): Promise<void> {
  await fetchJson<{ ok: true }>(`/users/me/connected-accounts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/* ─── Email Notification Preferences ─── */

export interface EmailPreferences {
  orderUpdates: boolean;
  messageNotifications: boolean;
  priceDropAlerts: boolean;
  newListingsFromFollowing: boolean;
  marketing: boolean;
  securityAlerts: boolean;
  distributionNotices: boolean;
  corporateActionNotices: boolean;
  auctionAlerts: boolean;
}

export async function fetchEmailPreferences(): Promise<EmailPreferences> {
  const payload = await fetchJson<{ ok: true; preferences: EmailPreferences }>('/users/me/email-preferences');
  return payload.preferences;
}

export async function updateEmailPreferences(updates: Partial<EmailPreferences>): Promise<void> {
  await fetchJson<{ ok: true }>('/users/me/email-preferences', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
}