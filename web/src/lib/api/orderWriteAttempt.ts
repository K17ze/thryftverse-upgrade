'use client';

import {
  attemptStorageKey,
  commandFingerprint,
  executeRecoverableCommand,
  readAttempt,
} from '../../../../packages/domain/attempts';
import { sessionEpoch, sessionIdentityIsCurrent, sessionUserId } from '@/lib/session/identityEpoch';
import { ApiRequestError, parseApiError } from './http';

type OrderWriteKind = 'return' | 'ticket';
const inFlight = new Map<string, Promise<unknown>>();

function operationId(kind: OrderWriteKind, orderId: string): string {
  return `order-write:${kind}:${orderId}`;
}

export class OrderWriteUnconfirmedError extends Error {
  constructor() {
    super('The request could not be confirmed. You can safely retry the original request.');
    this.name = 'OrderWriteUnconfirmedError';
  }
}

export function existingOrderWriteId(kind: OrderWriteKind, error: unknown): string | null {
  if (!(error instanceof ApiRequestError) || error.status !== 409) return null;
  const expectedCode = kind === 'return' ? 'RETURN_ALREADY_OPEN' : 'RESOLUTION_ALREADY_OPEN';
  const field = kind === 'return' ? 'returnCaseId' : 'ticketId';
  const details = error.details;
  if (parseApiError(error).code !== expectedCode || !details ||
    typeof details !== 'object' || Array.isArray(details)) return null;
  const id = (details as Record<string, unknown>)[field];
  return typeof id === 'string' && id.trim() ? id : null;
}

export function hasPendingOrderWrite(kind: OrderWriteKind, orderId: string): boolean {
  const owner = sessionUserId();
  if (!owner || typeof window === 'undefined') return false;
  try {
    return readAttempt(window.sessionStorage, owner, operationId(kind, orderId)) !== null;
  } catch {
    return false;
  }
}

export function clearOrderWriteAttempts(): void {
  if (typeof window === 'undefined') return;
  try {
    const storage = window.sessionStorage;
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      // Only this session's order drafts, leaving shared attempt consumers intact.
      if (key && /^thryft\.attempt\.v1:[^:]+:order-write%3A/.test(key)) storage.removeItem(key);
    }
  } catch {
    // The identity guard still rejects a late response.
  }
}

export async function runOrderWrite<Command, Result>(
  kind: OrderWriteKind,
  orderId: string,
  input: Command | undefined,
  submit: (command: Command, key: string) => Promise<Result>,
): Promise<Result> {
  const owner = sessionUserId();
  if (!owner) throw new Error('Sign in to submit an order request.');
  const epoch = sessionEpoch();
  const isCurrent = () => sessionIdentityIsCurrent(owner, epoch);
  const operation = operationId(kind, orderId);
  const storage = window.sessionStorage;
  const storageKey = attemptStorageKey(owner, operation);
  const saved = readAttempt<Command>(storage, owner, operation);
  if (saved && input !== undefined && saved.fingerprint !== commandFingerprint(input)) {
    throw new OrderWriteUnconfirmedError();
  }
  const command = saved?.command ?? input;
  if (command === undefined) throw new Error('There is no pending request for this order.');

  const flightKey = `${epoch}:${storageKey}`;
  const active = inFlight.get(flightKey);
  if (active) return active as Promise<Result>;

  const flight = executeRecoverableCommand({
    storage,
    owner,
    operation,
    command,
    newKey: () => crypto.randomUUID(),
    // The API's keyed POST reads the exact stored write before considering a new one.
    lookup: async () => null,
    submit: async (key, frozen) => {
      try {
        return await submit(frozen, key);
      } catch (error) {
        if (!isCurrent()) throw new Error('Your account changed before this request could be confirmed.');
        const { status } = parseApiError(error);
        if (status === undefined || status === 408 || status === 429 || status >= 500) {
          throw new OrderWriteUnconfirmedError();
        }
        if (readAttempt(storage, owner, operation)?.key === key) {
          storage.removeItem(storageKey);
        }
        throw error;
      }
    },
    isCurrent,
  });
  inFlight.set(flightKey, flight);
  try {
    return await flight;
  } finally {
    inFlight.delete(flightKey);
  }
}
