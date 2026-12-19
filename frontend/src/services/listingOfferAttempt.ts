import { ApiRequestError, isRecord } from '../lib/apiClient';
import { isAccountScopeCurrent, type AccountScope } from '../lib/accountScope';
import { appStorage } from '../storage/mmkv';
import { createStableId } from '../utils/createStableId';
import {
  counterListingOfferOnApi,
  createListingOfferOnApi,
  lookupOfferByIdempotencyKey,
  type ListingOffer,
} from './listingOffersApi';

export interface OfferTarget {
  listingId: string;
  parentOfferId?: string;
  /** Seller-authored targeting: the buyer this private offer is composed
   *  for. Part of the attempt key so two targeted sends by the same seller
   *  to different buyers on one listing never share a pending attempt. */
  targetUserId?: string;
}

export interface OfferTerms {
  offerPriceGbp: number;
  expiryHours: number;
  conversationId?: string;
  source?: 'detail_sheet' | 'initial';
  originalPriceGbp?: number;
  /** The optional note the author attached to this offer. Persisted with the
   *  attempt so an idempotent replay re-sends the identical note, and so the
   *  recovery path can state what was actually submitted. */
  message?: string;
  /** Seller-authored targeting — see {@link OfferTarget.targetUserId}. The
   *  server stamps the row's private-offer discriminator itself; the client
   *  only names the recipient. */
  targetUserId?: string;
}

export interface ListingOfferAttempt extends OfferTerms {
  version: 1;
  ownerId: string;
  listingId: string;
  parentOfferId?: string;
  idempotencyKey: string;
}

export function offerAttemptKey(ownerId: string, target: OfferTarget) {
  // The target segment is appended only when a target is present, so a
  // pre-targeting attempt (buyer offers, counters) keeps its historical key
  // and stays decodable across the update; a seller's targeted sends to
  // different buyers never share one pending attempt.
  const targetSegment = target.targetUserId
    ? `:${encodeURIComponent(target.targetUserId)}`
    : '';
  return `listing-offer-attempt:v1:${encodeURIComponent(ownerId)}:${encodeURIComponent(target.listingId)}:${encodeURIComponent(target.parentOfferId ?? '')}${targetSegment}`;
}

function validTerms(terms: Record<string, unknown>): boolean {
  return typeof terms.offerPriceGbp === 'number' && terms.offerPriceGbp > 0 && terms.offerPriceGbp <= 1_000_000
    && typeof terms.expiryHours === 'number' && Number.isInteger(terms.expiryHours)
    && terms.expiryHours >= 1 && terms.expiryHours <= 168
    && (terms.conversationId === undefined || (typeof terms.conversationId === 'string'
      && terms.conversationId.length >= 2 && terms.conversationId.length <= 120))
    && (terms.source === undefined || terms.source === 'detail_sheet' || terms.source === 'initial')
    && (terms.originalPriceGbp === undefined || (typeof terms.originalPriceGbp === 'number'
      && Number.isFinite(terms.originalPriceGbp) && terms.originalPriceGbp >= 0))
    && (terms.message === undefined || (typeof terms.message === 'string' && terms.message.length <= 500))
    && (terms.targetUserId === undefined || (typeof terms.targetUserId === 'string'
      && terms.targetUserId.length >= 2 && terms.targetUserId.length <= 120));
}

export function decodeOfferAttempt(raw: string | undefined, ownerId: string, target: OfferTarget): ListingOfferAttempt | null {
  if (!raw) return null;
  try {
    const record: unknown = JSON.parse(raw);
    if (!isRecord(record) || record.version !== 1 || record.ownerId !== ownerId || record.listingId !== target.listingId
      || record.parentOfferId !== target.parentOfferId || typeof record.idempotencyKey !== 'string'
      || record.idempotencyKey.length < 8 || record.idempotencyKey.length > 140 || !validTerms(record)) {
      return null;
    }
    return record as unknown as ListingOfferAttempt;
  } catch {
    return null;
  }
}

export type OfferAttemptResult =
  | { status: 'confirmed'; offer: ListingOffer; expiryHours: number; idempotencyKey: string }
  | { status: 'rejected'; error: unknown }
  | { status: 'unconfirmed' | 'missing' | 'ignored' | 'store_unavailable' };

const active = new Set<string>();

/** Release a confirmed receipt once the owning screen has presented it. */
export function consumeOfferAttempt(scope: AccountScope, target: OfferTarget, idempotencyKey: string) {
  if (!scope.ownerId || !isAccountScopeCurrent(scope)) return;
  const key = offerAttemptKey(scope.ownerId, target);
  try {
    const stored = decodeOfferAttempt(appStorage.getString(key), scope.ownerId, target);
    if (stored?.idempotencyKey === idempotencyKey) appStorage.remove(key);
  } catch {
    // The original key remains recoverable if storage cleanup fails.
  }
}

export async function runOfferAttempt(
  scope: AccountScope,
  target: OfferTarget,
  action: { kind: 'submit'; terms: OfferTerms } | { kind: 'check' | 'retry'; idempotencyKey: string },
): Promise<OfferAttemptResult> {
  const ownerId = scope.ownerId;
  if (!ownerId || !target.listingId || !isAccountScopeCurrent(scope)) return { status: 'ignored' };
  const key = offerAttemptKey(ownerId, target);
  if (active.has(key)) return { status: 'ignored' };
  active.add(key);
  try {
    const raw = appStorage.getString(key);
    let attempt = decodeOfferAttempt(raw, ownerId, target);
    // Corrupt local data cannot tell us whether an earlier write was sent.
    if (raw && !attempt) return { status: 'store_unavailable' };
    if (action.kind === 'submit') {
      if (attempt) return { status: 'unconfirmed' };
      const terms = { ...action.terms, offerPriceGbp: Math.round(action.terms.offerPriceGbp * 100) / 100 };
      if (!validTerms(terms)) return { status: 'rejected', error: null };
      attempt = { ...terms, ...target, version: 1, ownerId, idempotencyKey: createStableId('offer') };
      appStorage.set(key, JSON.stringify(attempt));
    } else if (!attempt || attempt.idempotencyKey !== action.idempotencyKey) {
      return { status: 'ignored' };
    }
    if (!isAccountScopeCurrent(scope)) return { status: 'ignored' };
    const { idempotencyKey, offerPriceGbp, expiryHours, conversationId, source, originalPriceGbp, message, targetUserId } = attempt;
    const confirm = (offer: ListingOffer): OfferAttemptResult => {
      if (!isAccountScopeCurrent(scope)) return { status: 'ignored' };
      if (!offer.id || offer.offeredByUserId !== ownerId || offer.listingId !== target.listingId
        || (offer.parentOfferId ?? undefined) !== target.parentOfferId || offer.offerPriceGbp !== offerPriceGbp) {
        return { status: 'unconfirmed' };
      }
      return { status: 'confirmed', offer, expiryHours, idempotencyKey };
    };
    if (action.kind === 'check') {
      const result = await lookupOfferByIdempotencyKey(idempotencyKey, scope);
      if (!isAccountScopeCurrent(scope)) return { status: 'ignored' };
      if (result.status === 'acknowledged') return confirm(result.value);
      // The lookup can only prove existence: the keyed row commits behind
      // the listing lock the create transaction holds, so an unconfirmed
      // read is not proof the offer is absent. 'missing' here means "not
      // confirmed yet" — and the same-key resend the recovery UI offers is
      // sound either way: the create/counter replay check plus the
      // (offered_by_user_id, idempotency_key) unique index dedupe a
      // committed original, and a rolled-back one is simply created.
      return { status: 'missing' };
    }

    try {
      const input = { idempotencyKey, offerPriceGbp, expiryHours, conversationId, message };
      const offer = target.parentOfferId
        ? await counterListingOfferOnApi(target.parentOfferId, input, scope)
        : await createListingOfferOnApi({
            ...input,
            listingId: target.listingId,
            // Seller-authored targeting rides the create; a counter never
            // carries it (the counter route's parent names the participants).
            ...(targetUserId ? { targetUserId } : {}),
            metadata: source ? { source, originalPriceGbp } : undefined,
          }, scope);
      return confirm(offer);
    } catch (error) {
      if (!isAccountScopeCurrent(scope)) return { status: 'ignored' };
      const details = error instanceof ApiRequestError && isRecord(error.details) ? error.details : null;
      const httpStatus = error instanceof ApiRequestError ? error.status : undefined;
      const definite = details?.status === 'not_sent' || (httpStatus != null && httpStatus >= 400
        && httpStatus < 500 && httpStatus !== 408 && details?.code !== 'IDEMPOTENCY_PAYLOAD_MISMATCH');
      if (action.kind === 'submit' && definite) {
        consumeOfferAttempt(scope, target, idempotencyKey);
        return { status: 'rejected', error };
      }
      return { status: 'unconfirmed' };
    }
  } catch {
    return { status: 'store_unavailable' };
  } finally {
    active.delete(key);
  }
}
