/**
 * Backoff + abortable sleep helpers shared by the upload manager's
 * retry loops. Extracted so `UploadManager` stays focused on job
 * lifecycle and concurrency — these are pure timing primitives.
 */

import { createAbortError } from '../../../platform/media/xhrUploadTransport';

/** Base delay (ms) for exponential backoff between retry attempts. */
const BASE_BACKOFF_MS = 1000;
/** Upper bound (ms) for exponential backoff. */
const MAX_BACKOFF_MS = 30_000;

/**
 * Exponential backoff with jitter:
 * `min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2^attempt) + random jitter`.
 */
export function computeBackoff(attempt: number): number {
  const exp = BASE_BACKOFF_MS * Math.pow(2, attempt);
  const capped = Math.min(MAX_BACKOFF_MS, exp);
  const jitter = Math.random() * (capped * 0.25);
  return Math.round(capped + jitter);
}

/** Promise-based sleep that rejects early with a typed AbortError —
 *  the same name `fetch` produces, so callers can detect cancellation
 *  by `isAbortError` instead of a message substring. */
export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
