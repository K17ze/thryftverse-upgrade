import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Network from 'expo-network';
import { Sentry } from './sentry';
import { createStableId } from '../utils/createStableId';
import { getAccountScope, isAccountScopeCurrent, subscribeAccountScope, type AccountScope } from './accountScope';

/** Maximum number of retry attempts before an item is moved to the dead-letter queue. */
const MAX_RETRIES = 8;
/** Maximum number of items retained in the offline queue. */
const MAX_QUEUE_SIZE = 100;
/** Base delay (ms) for exponential backoff between retries. */
const BASE_DELAY = 2000;
/** Upper bound (ms) for exponential backoff between retries. */
const MAX_DELAY = 60000;

/**
 * Error code attached to `ApiRequestError` when a write mutation was enqueued
 * for later replay instead of being submitted immediately. Callers can inspect
 * `error.details.code` (or `parseApiError`) to distinguish a queued write from
 * a hard failure and surface an appropriate "saved offline" message.
 */
export const OFFLINE_WRITE_QUEUED_CODE = 'OFFLINE_WRITE_QUEUED';

export interface QueuedRequest {
  id: string;
  /** Missing on legacy entries: retained but never automatically replayed. */
  ownerId?: string;
  url: string;
  options: RequestInit;
  timestamp: number;
  retryCount: number;
  /** Timestamp of the most recent fetch attempt; used for exponential backoff. */
  lastAttemptAt?: number;
  lastError?: string;
}

/** Legacy collection creates have no server idempotency key. Replaying an old
 * queued POST can create a duplicate when the original response was lost. */
export function isNonReplayableCollectionCreate(request: Pick<QueuedRequest, 'url' | 'options'>): boolean {
  if ((request.options.method ?? 'GET').toUpperCase() !== 'POST') return false;
  // Stored queue URLs are constructed from the API base and request path.
  // Avoid depending on native URL parsing support here: a parser failure
  // must not allow a potentially unsafe create to be replayed.
  const pathname = request.url.split(/[?#]/, 1)[0];
  const lastSegment = pathname.split('/').filter(Boolean).at(-1);
  if (!lastSegment) return false;
  try {
    return decodeURIComponent(lastSegment).toLowerCase() === 'collections';
  } catch {
    return lastSegment.toLowerCase() === 'collections';
  }
}

/** Legacy wishlist writes may have committed before their response was lost.
 * Preserve them for owner review instead of replaying a duplicate toggle. */
export function isNonReplayableLegacyWrite(request: Pick<QueuedRequest, 'url' | 'options'>): boolean {
  if (isNonReplayableCollectionCreate(request)) return true;
  if ((request.options.method ?? 'GET').toUpperCase() !== 'POST') return false;
  const segments = request.url.split(/[?#]/, 1)[0].split('/').filter(Boolean).map((segment) => {
    try { return decodeURIComponent(segment).toLowerCase(); } catch { return segment.toLowerCase(); }
  });
  return segments.length >= 3 && segments.slice(-3).join('/') === 'users/me/wishlist';
}

interface OfflineQueueState {
  queue: QueuedRequest[];
  deadLetterQueue: QueuedRequest[];
  isProcessing: boolean;
  activeOwnerId: string | null;
  pushToQueue: (url: string, options: RequestInit, scope?: AccountScope) => string;
  removeFromQueue: (id: string) => void;
  flushQueue: (fetchImplementation: (url: RequestInfo | URL, init?: RequestInit, scope?: AccountScope) => Promise<Response>) => Promise<void>;
  clearQueue: () => void;
  /** Requeue a terminal failure for another flush cycle. */
  retryDeadLetter: (id: string) => void;
  /** Drop a terminal failure the user has acknowledged. */
  dismissDeadLetter: (id: string) => void;
  /** Requeue every dead-lettered request. */
  retryAllDeadLetters: () => void;
  /** Drop every dead-lettered request. */
  clearDeadLetters: () => void;
}

/** Distinct immutable mutation keys must never collapse into one queued action. */
function requestSignature(url: string, options: RequestInit): string {
  const headers = new Headers(options.headers ?? {});
  return JSON.stringify([
    (options.method ?? 'GET').toUpperCase(), url,
    typeof options.body === 'string' ? options.body : '',
    headers.get('Idempotency-Key'), headers.get('X-Idempotency-Key'),
  ]);
}

/** Computes the exponential backoff delay (ms) for a given retry count.
 *  Uses full jitter: the actual delay is a random value between 50% and
 *  100% of the capped exponential, preventing thundering-herd retry
 *  storms when many queued mutations fail simultaneously. */
function backoffDelay(retryCount: number): number {
  const delay = BASE_DELAY * Math.pow(2, retryCount);
  const capped = Math.min(delay, MAX_DELAY);
  return Math.round(capped * 0.5 + Math.random() * capped * 0.5);
}

/** Fetch implementation captured from the most recent flushQueue call so
 *  user-initiated retries can attempt delivery immediately instead of
 *  waiting for the next connectivity change or app launch. */
let lastFlushFetch: ((url: RequestInfo | URL, init?: RequestInit, scope?: AccountScope) => Promise<Response>) | null = null;

export const useOfflineQueue = create<OfflineQueueState>()(
  persist(
    (set, get) => ({
      queue: [],
      deadLetterQueue: [],
      isProcessing: false,
      activeOwnerId: getAccountScope().ownerId,

      pushToQueue: (url, options, scope = getAccountScope()) => {
        if (!scope.ownerId || !isAccountScopeCurrent(scope)) {
          throw new Error('A current signed-in account is required to save this action.');
        }
        if (options.body != null && typeof options.body !== 'string') {
          throw new Error('This body cannot be saved for offline replay.');
        }
        const headers: Record<string, string> = {};
        new Headers(options.headers ?? {}).forEach((value, name) => {
          if (!['authorization', 'cookie', 'proxy-authorization'].includes(name.toLowerCase())) headers[name] = value;
        });
        const safeOptions: RequestInit = { method: options.method, headers,
          ...(options.body != null ? { body: options.body } : {}) };
        const newRequest: QueuedRequest = {
          id: createStableId(),
          ownerId: scope.ownerId,
          url,
          options: safeOptions,
          timestamp: Date.now(),
          retryCount: 0,
        };

        const signature = requestSignature(url, options);

        set((state) => {
          // Deduplicate: replace any existing item with the same command and idempotency identity,
          // keeping the newer request so the same mutation doesn't pile up.
          const duplicateIndex = state.queue.findIndex(
            (req) => req.ownerId === scope.ownerId && requestSignature(req.url, req.options) === signature
          );

          if (duplicateIndex !== -1) {
            Sentry.addBreadcrumb?.({
              category: 'offline-queue',
              message: 'Duplicate queued mutation replaced',
              level: 'info',
              data: { url, method: options.method ?? 'GET' },
            });
            const queue = state.queue.filter((_, idx) => idx !== duplicateIndex);
            return { queue: [...queue, newRequest] };
          }

          // Refuse a new entry at capacity; never silently evict saved intent.
          const queue = state.queue;
          if (queue.filter((request) => request.ownerId === scope.ownerId).length >= MAX_QUEUE_SIZE) {
            throw new Error('Your offline queue is full. Reconnect before saving more actions.');
          }

          return { queue: [...queue, newRequest] };
        });

        return newRequest.id;
      },

      removeFromQueue: (id) => {
        set((state) => ({
          queue: state.queue.filter((req) => req.id !== id || !isOwnedByCurrentAccount(req)),
        }));
      },

      clearQueue: () => set((state) => ({ queue: state.queue.filter((req) => !isOwnedByCurrentAccount(req)) })),

      retryDeadLetter: (id) => {
        set((state) => {
          const item = state.deadLetterQueue.find((req) => req.id === id && isOwnedByCurrentAccount(req));
          if (!item || isNonReplayableLegacyWrite(item)) return state;
          return {
            deadLetterQueue: state.deadLetterQueue.filter((req) => req.id !== id || !isOwnedByCurrentAccount(req)),
            queue: [...state.queue, { ...item, retryCount: 0, lastAttemptAt: undefined }],
          };
        });
        if (lastFlushFetch) {
          void get().flushQueue(lastFlushFetch);
        }
      },

      dismissDeadLetter: (id) => {
        set((state) => ({
          deadLetterQueue: state.deadLetterQueue.filter((req) => req.id !== id || !isOwnedByCurrentAccount(req)),
        }));
      },

      retryAllDeadLetters: () => {
        const retryableOwned = get().deadLetterQueue.some((req) =>
          isOwnedByCurrentAccount(req) && !isNonReplayableLegacyWrite(req),
        );
        if (!retryableOwned) return;
        set((state) => ({
          deadLetterQueue: state.deadLetterQueue.filter((req) =>
            !isOwnedByCurrentAccount(req) || isNonReplayableLegacyWrite(req),
          ),
          queue: [
            ...state.queue,
            ...state.deadLetterQueue.filter((req) =>
              isOwnedByCurrentAccount(req) && !isNonReplayableLegacyWrite(req),
            ).map((req) => ({
              ...req,
              retryCount: 0,
              lastAttemptAt: undefined,
            })),
          ],
        }));
        if (lastFlushFetch) {
          void get().flushQueue(lastFlushFetch);
        }
      },

      clearDeadLetters: () => set((state) => ({ deadLetterQueue: state.deadLetterQueue.filter((req) => !isOwnedByCurrentAccount(req)) })),

      flushQueue: async (fetchImplementation) => {
        lastFlushFetch = fetchImplementation;
        const { isProcessing, removeFromQueue } = get();

        if (isProcessing || get().queue.length === 0) return;

        const scope = getAccountScope();
        if (!scope.ownerId) return;
        // Acquire before the first await so two connectivity events cannot replay twice.
        set({ isProcessing: true });
        try {
          // Quarantine legacy account-owned writes before the network check
          // or any fetch. Their original outcome is unknown, so only the owner
          // may review and dismiss them; retry controls leave them here.
          set((state) => {
            const quarantined = state.queue.filter((req) =>
              req.ownerId === scope.ownerId && isNonReplayableLegacyWrite(req),
            );
            if (quarantined.length === 0) return state;
            const quarantinedIds = new Set(quarantined.map((req) => req.id));
            return {
              queue: state.queue.filter((req) => !quarantinedIds.has(req.id)),
              deadLetterQueue: [
                ...state.deadLetterQueue,
                ...quarantined.map((req) => ({
                  ...req,
                  lastError: isNonReplayableCollectionCreate(req)
                    ? 'Collection creation may already have succeeded. Check your collections before discarding this request.'
                    : 'Wishlist change may already have succeeded. Check your wishlist before discarding this request.',
                })),
              ],
            };
          });

          const networkState = await Network.getNetworkStateAsync();
          if (!networkState.isInternetReachable || !isAccountScopeCurrent(scope)) return;

          const sortedQueue = get().queue.filter((req) => req.ownerId === scope.ownerId)
            .sort((a, b) => a.timestamp - b.timestamp);

          for (const req of sortedQueue) {
            if (!isAccountScopeCurrent(scope)) break;
            if (!get().queue.some((entry) => entry.id === req.id)) continue;
            // Exponential backoff: skip items whose backoff window has not elapsed
            // since their last attempt.
            if (req.lastAttemptAt !== undefined) {
              const elapsed = Date.now() - req.lastAttemptAt;
              const delay = backoffDelay(req.retryCount);
              if (elapsed < delay) continue;
            }

            // Record the attempt timestamp before firing.
            set((state) => ({
              queue: state.queue.map((qReq) =>
                qReq.id === req.id
                  ? { ...qReq, lastAttemptAt: Date.now() }
                  : qReq
              ),
            }));

            try {
              // Attempt to fire the stored request
              const response = await fetchImplementation(req.url, req.options, scope);
              if (!isAccountScopeCurrent(scope)) break;

              if (response.ok) {
                removeFromQueue(req.id);
              } else if (response.status >= 400 && response.status < 500
                && response.status !== 401 && response.status !== 429) {
                // A rejected write is failed work, not a successful sync. Keep
                // its original command for the owner's explicit review/retry.
                set((state) => ({
                  queue: state.queue.filter((entry) => entry.id !== req.id),
                  deadLetterQueue: [...state.deadLetterQueue, {
                    ...req, lastError: `Server rejected this action (${response.status}).`,
                  }],
                }));
              } else if (response.status === 429) {
                // Rate limited — honour the server's Retry-After hint and keep
                // the item in the queue. Push the effective lastAttemptAt into
                // the future by (waitMs - backoff) so the existing backoff gate
                // skips this item until the cooldown has elapsed, without adding
                // an extra backoff on top.
                const retryAfterRaw = parseInt(response.headers.get('Retry-After') ?? '60', 10);
                const waitMs = (Number.isFinite(retryAfterRaw) ? retryAfterRaw : 60) * 1000;
                set((state) => ({
                  queue: state.queue.map((qReq) =>
                    qReq.id === req.id
                      ? {
                          ...qReq,
                          lastAttemptAt: Date.now() + waitMs - backoffDelay(qReq.retryCount),
                        }
                      : qReq
                  ),
                }));
              } else {
                // 5xx Server Error or network drop mid-flight: increment retry and keep in queue
                const nextRetryCount = req.retryCount + 1;
                if (nextRetryCount > MAX_RETRIES) {
                  // Exceeded retry budget: move to dead-letter queue and emit telemetry.
                  Sentry.addBreadcrumb?.({
                    category: 'offline-queue',
                    message: 'Queued mutation dropped after exceeding max retries',
                    level: 'error',
                    data: { url: req.url, method: req.options.method ?? 'GET', retryCount: nextRetryCount },
                  });
                  set((state) => ({
                    queue: state.queue.filter((qReq) => qReq.id !== req.id),
                    deadLetterQueue: [...state.deadLetterQueue, { ...req, retryCount: nextRetryCount }],
                  }));
                } else {
                  set((state) => ({
                    queue: state.queue.map((qReq) =>
                      qReq.id === req.id
                        ? { ...qReq, retryCount: qReq.retryCount + 1 }
                        : qReq
                    ),
                  }));
                }
              }
            } catch {
              if (!isAccountScopeCurrent(scope)) break;
              // Network failure during fetch: keep in queue with incremented retry
              const nextRetryCount = req.retryCount + 1;
              if (nextRetryCount > MAX_RETRIES) {
                Sentry.addBreadcrumb?.({
                  category: 'offline-queue',
                  message: 'Queued mutation dropped after exceeding max retries',
                  level: 'error',
                  data: { url: req.url, method: req.options.method ?? 'GET', retryCount: nextRetryCount },
                });
                set((state) => ({
                  queue: state.queue.filter((qReq) => qReq.id !== req.id),
                  deadLetterQueue: [...state.deadLetterQueue, { ...req, retryCount: nextRetryCount }],
                }));
              } else {
                set((state) => ({
                  queue: state.queue.map((qReq) =>
                    qReq.id === req.id
                      ? { ...qReq, retryCount: qReq.retryCount + 1 }
                      : qReq
                  ),
                }));
              }
            }
          }

        } finally {
          set({ isProcessing: false });
        }
      },
    }),
    {
      name: 'thryftverse-offline-queue',
      storage: createJSONStorage(() => AsyncStorage),
      // Persist dead letters too — a terminal failure must survive restart so
      // the user can still see and recover it, per the offline contract.
      partialize: (state) => ({ queue: state.queue, deadLetterQueue: state.deadLetterQueue }),
    }
  )
);

/**
 * Convenience selector returning the current number of pending offline
 * actions. Components can subscribe via `useOfflineQueue(selectPendingCount)`
 * to re-render only when the count changes.
 */
function isOwnedByCurrentAccount(request: QueuedRequest): boolean {
  const ownerId = getAccountScope().ownerId;
  return !!ownerId && request.ownerId === ownerId;
}

subscribeAccountScope((scope) => useOfflineQueue.setState({ activeOwnerId: scope.ownerId }));

export const selectPendingCount = (state: OfflineQueueState): number =>
  state.activeOwnerId ? state.queue.filter((entry) => entry.ownerId === state.activeOwnerId).length : 0;

/** Number of terminally-failed mutations awaiting user review. */
export const selectDeadLetterCount = (state: OfflineQueueState): number =>
  state.activeOwnerId ? state.deadLetterQueue.filter((entry) => entry.ownerId === state.activeOwnerId).length : 0;
