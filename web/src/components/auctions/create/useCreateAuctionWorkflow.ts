'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/Toast';
import { useMyListings } from '@/lib/hooks/queries';
import { useAuction, useCreateAuction } from '@/lib/hooks/auction-queries';
import { useSession } from '@/lib/session/SessionProvider';
import { DATA_MODE } from '@/lib/api/client';
import { isOutcomeAmbiguous } from '@/components/flagship/UnknownOutcomeState';
import { newAuctionCreateAttemptKey } from '@/lib/api/services/auctions';
import type { AuctionAntiSnipingPolicy } from '@/lib/contracts/auction';
import {
  DURATIONS,
  formatScheduledStart,
  minStartValue,
  type FormErrors,
} from './CreateAuctionPrimitives';

/** The resolved relist source — what the form carries that a fresh
 *  create doesn't: the bound item, plus the prior run's fields the form
 *  has no controls for (the bid-step floor and the close policy ride the
 *  submit verbatim). */
interface RelistContext {
  auctionId: string;
  title: string;
  image: string;
  listingId: string;
  minIncrement?: number;
  antiSniping?: AuctionAntiSnipingPolicy | null;
}

/** The prior run's span snapped to the nearest offered duration — the
 *  relist reopens fresh from now, so only the window length carries
 *  over. (endsAt can include applied anti-sniping extensions; snapping
 *  to the nearest option keeps that honest.) */
function nearestDurationHours(startsAt: string, endsAt: string): number {
  const spanMs = Date.parse(endsAt) - Date.parse(startsAt);
  const hours = Number.isFinite(spanMs) ? spanMs / 3_600_000 : NaN;
  if (!Number.isFinite(hours) || hours <= 0) return DURATIONS[1].hours;
  let best = DURATIONS[0].hours;
  for (const option of DURATIONS) {
    if (Math.abs(option.hours - hours) < Math.abs(best - hours)) best = option.hours;
  }
  return best;
}

export function useCreateAuctionWorkflow() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { show } = useToast();
  const { isGuest, user, sessionLoading } = useSession();
  const { data: listings, isLoading, isError, refetch } = useMyListings();
  const create = useCreateAuction();

  // ?relist=<auctionId> — the prior run resolves through the shared
  // detail query; an unresolved or foreign auction strips the param and
  // falls back to the plain form.
  const relistId = searchParams.get('relist')?.trim() || null;
  const { auction: relistSource, isLoading: relistSourceLoading } = useAuction(
    relistId ?? '',
    { enabled: relistId != null },
  );
  const [relist, setRelist] = useState<RelistContext | null>(null);
  /** Resolved one way or the other — prefilled, or the param stripped. */
  const [relistSettled, setRelistSettled] = useState(relistId == null);
  const relistHandledRef = useRef(false);

  const available = (listings ?? []).filter((listing) => !listing.isSold);
  const [listingId, setListingId] = useState<string | null>(null);
  const [startingBid, setStartingBid] = useState('');
  const [durationHours, setDurationHours] = useState(6);
  const [buyNowOn, setBuyNowOn] = useState(false);
  const [buyNowInput, setBuyNowInput] = useState('');
  const [reserveOn, setReserveOn] = useState(false);
  const [reserveInput, setReserveInput] = useState('');
  const [schedule, setSchedule] = useState<'now' | 'later'>('now');
  const [startAt, setStartAt] = useState('');
  const [minStart, setMinStart] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});

  const createKeyRef = useRef<string | null>(null);
  const queryClient = useQueryClient();
  // 'unknown' — the create POST's response was lost; the backend dedupes
  // on (seller, idempotency_key) so a resubmit replays the same auction
  // rather than double-listing it.
  const [createOutcome, setCreateOutcome] = useState<'unknown' | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);

  useEffect(() => {
    setMinStart(minStartValue(Date.now()));
  }, []);

  // Client-side nav can swap or drop the param on the same mounted page —
  // a changed id re-arms the resolution, a dropped id clears it.
  const lastRelistIdRef = useRef(relistId);
  useEffect(() => {
    if (lastRelistIdRef.current === relistId) return;
    lastRelistIdRef.current = relistId;
    relistHandledRef.current = false;
    setRelistSettled(relistId == null);
    setRelist(null);
  }, [relistId]);

  /** ?relist= resolution — one-shot: the first decisive answer (auction
   *  resolved + session resolved) either prefills the form or strips the
   *  param. Held in a ref because the detail query keeps polling after
   *  the prefill and must not clobber the seller's edits. */
  useEffect(() => {
    if (relistId == null || relistHandledRef.current) return;
    if (relistSourceLoading || sessionLoading) return;
    const settleAsPlainForm = () => {
      relistHandledRef.current = true;
      setRelistSettled(true);
      router.replace('/auctions/create');
    };
    // Not found (or a guest who can't own it) — the 404 grammar: strip
    // the param and show the normal form.
    if (relistSource == null) {
      settleAsPlainForm();
      return;
    }
    // Only the seller's own run relists — a foreign auction's listingId
    // would bind someone else's item to this form.
    if (user == null || relistSource.sellerId !== user.id) {
      settleAsPlainForm();
      return;
    }
    relistHandledRef.current = true;
    setRelist({
      auctionId: relistSource.id,
      title: relistSource.title,
      image: relistSource.image,
      listingId: relistSource.listingId,
      minIncrement: relistSource.minIncrement,
      antiSniping: relistSource.antiSniping ?? null,
    });
    setListingId(relistSource.listingId);
    setStartingBid(String(relistSource.startingBid));
    // Duration carries the prior run's span; the window itself starts
    // fresh from now (schedule stays 'now').
    setDurationHours(nearestDurationHours(relistSource.startsAt, relistSource.endsAt));
    if (relistSource.buyNowPrice != null) {
      setBuyNowOn(true);
      setBuyNowInput(String(relistSource.buyNowPrice));
    }
    if (relistSource.reservePrice != null) {
      setReserveOn(true);
      setReserveInput(String(relistSource.reservePrice));
    }
    setSchedule('now');
    setRelistSettled(true);
  }, [relistId, relistSource, relistSourceLoading, sessionLoading, user, router]);

  const selected = available.find((listing) => listing.id === listingId) ?? null;
  /** The relist binds the item — a listing that hasn't returned to the
   *  available pool still submits, and the create POST's own
   *  LISTING_NOT_AUCTIONABLE refusal is the guard, not a client
   *  pre-check. */
  const relistBound = relist != null && listingId === relist.listingId;
  const creating = create.isPending;
  const openingBid = Number(startingBid.replace(/[^0-9.]/g, ''));
  const liveMode = DATA_MODE === 'live';
  /** The prior run is still resolving (or the session hasn't said who
   *  owns it) — the form holds until the param settles. */
  const relistPending = relistId != null && !relistSettled;

  const pick = (id: string) => {
    setListingId(id);
    const listing = available.find((item) => item.id === id);
    if (listing) {
      setStartingBid(String(Math.max(1, Math.round(listing.price * 0.7))));
      setBuyNowInput(String(listing.price));
    }
    setErrors((e) => (e.item ? { ...e, item: undefined } : e));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const next: FormErrors = {};
    const submitListingId = selected?.id ?? (relistBound ? listingId : null);
    if (!submitListingId) next.item = 'Pick an item to auction';
    const opening = openingBid;
    if (!Number.isFinite(opening) || opening <= 0) {
      next.startingBid = 'Set a starting bid above zero';
    }
    let buyNowPrice: number | undefined;
    if (buyNowOn) {
      buyNowPrice = Number(buyNowInput.replace(/[^0-9.]/g, ''));
      if (!Number.isFinite(buyNowPrice) || buyNowPrice <= opening) {
        next.buyNow = 'Buy now must sit above the starting bid';
      }
    }
    let reservePrice: number | undefined;
    if (reserveOn) {
      reservePrice = Number(reserveInput.replace(/[^0-9.]/g, ''));
      if (!Number.isFinite(reservePrice) || reservePrice <= 0) {
        next.reserve = 'Set a reserve above zero';
      } else if (reservePrice < opening) {
        next.reserve = 'A reserve should sit at or above the starting bid';
      } else if (buyNowPrice != null && reservePrice >= buyNowPrice) {
        next.reserve = 'A reserve should sit below the buy-now price';
      }
    }
    let scheduledIso: string | undefined;
    if (schedule === 'later') {
      if (!startAt) next.schedule = 'Pick a date and time';
      else if (Date.parse(startAt) <= Date.now()) {
        next.schedule = 'Start time must be in the future';
      } else {
        scheduledIso = new Date(startAt).toISOString();
      }
    }
    setErrors(next);
    if (Object.values(next).some(Boolean) || !submitListingId) return;

    createKeyRef.current ??= newAuctionCreateAttemptKey();
    try {
      const created = await create.mutateAsync({
        listingId: submitListingId,
        startingBid: opening,
        durationHours,
        buyNowPrice,
        reservePrice,
        startsAt: scheduledIso,
        idempotencyKey: createKeyRef.current,
        // Relist carry-forward — the fields the form has no controls for
        // ride the submit verbatim from the prior run.
        ...(relistBound && relist?.minIncrement != null
          ? { minIncrement: relist.minIncrement }
          : {}),
        ...(relistBound && relist?.antiSniping ? { antiSniping: relist.antiSniping } : {}),
      });
      createKeyRef.current = null;
      show(
        scheduledIso
          ? `Auction scheduled — ${formatScheduledStart(scheduledIso)}`
          : 'Auction is live',
        'success',
      );
      router.push(`/auctions/${created.id}`);
    } catch (e) {
      if (isOutcomeAmbiguous(e)) {
        // The response was lost mid-flight — the keyed create may have
        // committed. Unknown is the honest state, not a failure toast.
        setCreateOutcome('unknown');
        return;
      }
      // The server's own refusal wins — a LISTING_NOT_AUCTIONABLE (the
      // relist's listing hasn't returned to a sellable state) reads its
      // real message, never a guessed cause.
      show(
        e instanceof Error && e.message ? e.message : 'Auction could not be created',
        'error',
      );
    }
  };

  /** 'Check status' — re-reads the seller's listings and refreshes the
   *  auctions board, then lands there: if the create committed, the lot
   *  is on that surface. Staying on the form and resubmitting is also
   *  safe — the same-key replay returns the created auction. */
  const checkCreateStatus = async () => {
    if (checkingStatus) return;
    setCheckingStatus(true);
    try {
      await refetch();
      void queryClient.invalidateQueries({ queryKey: ['auctions'] });
      router.push('/auctions');
    } finally {
      setCheckingStatus(false);
    }
  };

  return {
    router,
    isGuest,
    isLoading,
    isError,
    refetch,
    available,
    listingId,
    selected,
    relist,
    relistBound,
    relistPending,
    startingBid,
    setStartingBid,
    durationHours,
    setDurationHours,
    buyNowOn,
    setBuyNowOn,
    buyNowInput,
    setBuyNowInput,
    reserveOn,
    setReserveOn,
    reserveInput,
    setReserveInput,
    schedule,
    setSchedule,
    startAt,
    setStartAt,
    minStart,
    errors,
    setErrors,
    creating,
    liveMode,
    createOutcome,
    setCreateOutcome,
    checkingStatus,
    checkCreateStatus,
    pick,
    submit,
  };
}
