import { parseApiError } from './http';

/** A missing final verdict must preserve the original immutable command. */
export function isOutcomeAmbiguous(error: unknown): boolean {
  const parsed = parseApiError(error);
  if (parsed.code === 'OFFLINE_WRITE_NOT_SUBMITTED') return false;
  if (parsed.code === 'IDEMPOTENCY_IN_PROGRESS' || parsed.code === 'ORDER_STILL_PROCESSING') return true;
  return parsed.isNetworkError || (parsed.status !== undefined && parsed.status >= 500);
}
