/** Bound one chart-history request and expose timer cleanup for effect teardown. */
export function withPriceHistoryDeadline<T>(
  request: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): { promise: Promise<T>; cancel: () => void } {
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error('Price history request timed out'));
      controller.abort();
    }, timeoutMs);
  });
  const clearDeadline = () => {
    if (timeoutId != null) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
  };

  // Normalize synchronous producer failures into the same rejected-promise
  // path so the deadline is cleared and the caller can show recovery.
  let requestPromise: Promise<T>;
  try {
    requestPromise = request(controller.signal);
  } catch (error) {
    requestPromise = Promise.reject(error);
  }
  const promise = Promise.race([requestPromise, timeout]).finally(clearDeadline);
  return {
    promise,
    cancel: () => {
      clearDeadline();
      controller.abort();
    },
  };
}
