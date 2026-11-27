/**
 * A failed mutation is not one fact, it is at least two, and the app already knows the
 * difference at the transport layer: apiClient reports a request that never left the device as
 * `details.status === 'not_sent'` and a connection that dropped after the request left as
 * `details.status === 'unknown'` (see lib/apiClient.ts). The first means nothing changed and the
 * action can simply be retried. The second means the server may already have applied it, so
 * repeating it blindly can duplicate the effect and claiming failure would be as untrue as
 * claiming success.
 *
 * Screens were each re-deriving this from the raw error object inline, which is how a truthful
 * distinction quietly turns into a generic "try again" one screen at a time. Reading it once here
 * keeps every surface that mutates on the same three facts.
 */

export type MutationOutcome = 'not_sent' | 'unknown' | 'failed';

const outcomeOf = (error: unknown): MutationOutcome => {
  const details = error instanceof Error && 'details' in error
    ? (error as { details?: unknown }).details
    : undefined;
  if (typeof details !== 'object' || details === null || !('status' in details)) return 'failed';
  const status = (details as { status?: unknown }).status;
  if (status === 'not_sent') return 'not_sent';
  if (status === 'unknown') return 'unknown';
  return 'failed';
};

/** The request never left the device: no server state changed, so the action is safe to repeat. */
export const isRequestNotSent = (error: unknown): boolean => outcomeOf(error) === 'not_sent';

/** The request left and the answer never arrived: the server may or may not have applied it. */
export const isOutcomeUnknown = (error: unknown): boolean => outcomeOf(error) === 'unknown';

export const classifyMutationFailure = outcomeOf;
