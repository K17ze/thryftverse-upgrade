'use client';

/**
 * OfferSheet — make/counter an offer. Item summary, £ price input, quick
 * suggestion chips, an expiry selector (24/48/72h — the same options the
 * mobile MakeOfferScreen sends as expiryHours), then a review step that
 * confirms amount + protection + expiry before the write. Reused by the
 * Offers surface and the chat thread for counter-offers.
 */

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Sheet } from '@/components/ui/Sheet';
import { AppImage } from '@/components/ui/AppImage';
import { UnknownOutcomeState } from '@/components/flagship/UnknownOutcomeState';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { DATA_MODE } from '@/lib/api/client';
import {
  fetchOfferQuote,
  offerBelowFloorFromError,
} from '@/lib/api/services/commerce';
import type { Listing } from '@/lib/contracts/domain';
import {
  MAX_OFFER_DISCOUNT_PCT,
  listingOfferFloor,
  minOfferAmount,
} from '@/lib/commerce/offerRules';
import { offerShippingNote } from '@/lib/commerce/postage';
import { Notice } from '@/components/ui/Notice';
import { protectionFeeFor } from '@/lib/data/fixtures-commerce';
import { formatPrice } from '@/lib/utils/format';
import { getListingCoverUri } from '@/lib/utils/media';

/** The expiry grammar the create/counter endpoints accept — mobile
 *  MakeOfferExpirySection's exact option set. */
const EXPIRY_OPTIONS = [24, 48, 72] as const;
const DEFAULT_EXPIRY_HOURS = 48;

/** Quick-select discounts of the ask — mobile MakeOfferSheet's
 *  DISCOUNT_QUICK set (−10/−15/−20%). They express only their exact
 *  relationship to asking price; they never predict acceptance. */
const DISCOUNT_QUICK = [10, 15, 20] as const;

/** Mobile seeds the composer at 80% of asking — inside the typical
 *  negotiation band, one review step away from any send. */
const DEFAULT_OFFER_RATIO = 0.8;

/** Mobile OFFER_AMOUNT_MAX_CHARS — the entered amount caps at 14
 *  characters (`best_offer_field_max_length`). */
const OFFER_AMOUNT_MAX_CHARS = 14;

/** The server's own cap on an offer note — `z.string().trim().max(500)`
 *  in the create/counter schemas (native MakeOfferMessageSection's
 *  constant). A note the API would refuse is never composed, so the
 *  field stops at the limit the record accepts. */
const OFFER_MESSAGE_MAX_CHARS = 500;

/** The amount slider's domain floor — mobile minDisplay (£1). The ask is
 *  the ceiling; below-floor amounts stay reachable (the floor notice is
 *  the guidance, same as mobile). */
const OFFER_SLIDER_MIN = 1;
const OFFER_SLIDER_STEP = 0.5;

interface OfferSheetProps {
  open: boolean;
  onClose: () => void;
  listing: Pick<
    Listing,
    | 'id'
    | 'title'
    | 'price'
    | 'images'
    | 'priceWithProtection'
    | 'minOfferPct'
    | 'offerFloorGbp'
    | 'shippingPayer'
    | 'shippingMethod'
  >;
  /** Counter mode — the standing offer you're answering. */
  counterTo?: { amount: number; label?: string } | null;
  /** amount + the chosen expiry + the optional note — callers thread all
   *  three into the create/counter payload (expiryHours and message are
   *  real contract fields; the note travels as metadata.offerMessage).
   *  A caller that returns the send's promise lets the sheet map a 422
   *  OFFER_BELOW_FLOOR back to the compose step with the server's real
   *  floor; void senders keep their own error surface. */
  onSend: (amount: number, expiryHours: number, message?: string) => void | Promise<unknown>;
  /** Write in flight — the confirm button locks so a double-tap can't
   *  fire a second create while the first outcome is unresolved. */
  busy?: boolean;
  /** 'unknown' — the send's response was lost mid-flight and the keyed
   *  write may have committed. Replaces the confirm row with the
   *  check-status recovery; resending replays the same key. */
  outcome?: 'unknown' | null;
  checking?: boolean;
  onCheckStatus?: () => void;
  onDismissOutcome?: () => void;
}

export function OfferSheet({
  open,
  onClose,
  listing,
  counterTo,
  onSend,
  busy = false,
  outcome = null,
  checking = false,
  onCheckStatus,
  onDismissOutcome,
}: OfferSheetProps) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [expiryHours, setExpiryHours] = useState<number>(DEFAULT_EXPIRY_HOURS);
  /** The author's optional note — travels with the offer as
   *  metadata.offerMessage; blank attaches nothing. */
  const [message, setMessage] = useState('');
  const [reviewing, setReviewing] = useState(false);
  /** Freshest server-quoted floor (GBP). The debounced offer-quote read
   *  refreshes it while the buyer types; the listing payload's floor is
   *  the seed, and OFFER_BELOW_FLOOR on submit re-seeds it. */
  const [quotedFloorGbp, setQuotedFloorGbp] = useState<number | null>(null);
  // The open-transition reset reads the listing through a ref so a mid-
  // edit refetch (new object identity, same id) can't wipe a typed offer —
  // only a genuine open or a different listing reseeds.
  const listingRef = useRef(listing);
  listingRef.current = listing;

  useEffect(() => {
    if (open) {
      const current = listingRef.current;
      // Mobile parity: a fresh offer seeds at 80% of asking; a counter
      // opens blank — the buyer responds to their number, not the ask.
      const seed = counterTo
        ? ''
        : String(Math.round(current.price * DEFAULT_OFFER_RATIO * 100) / 100);
      setValue(seed);
      setError('');
      setExpiryHours(DEFAULT_EXPIRY_HOURS);
      setMessage('');
      setReviewing(false);
      setQuotedFloorGbp(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open-transition reset; listing read via ref
  }, [open]);

  const numeric = useMemo(() => {
    const n = Number.parseFloat(value.replace(',', '.'));
    return Number.isFinite(n) ? n : NaN;
  }, [value]);

  // Advisory price-quote check — debounced on the entered GBP amount
  // (mirrors useMakeOfferSubmission). Opening offers only: counter rounds
  // negotiate against the live thread, not the seller's listing floor, so
  // the quote is skipped for them — the submit path's OFFER_BELOW_FLOOR
  // catch stays the authoritative backstop for the buyer-floor the
  // counter route still enforces. Failures are silent: the write enforces.
  useEffect(() => {
    if (DATA_MODE !== 'live' || counterTo || !open) return;
    if (!Number.isFinite(numeric) || numeric <= 0) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      fetchOfferQuote(listing.id, numeric)
        .then((quote) => {
          if (cancelled) return;
          setQuotedFloorGbp(
            typeof quote.floorPriceGbp === 'number' ? quote.floorPriceGbp : null,
          );
        })
        .catch(() => {});
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, counterTo, listing.id, numeric]);

  const valid = Number.isFinite(numeric) && numeric > 0;
  const discountPct = valid ? Math.round(((listing.price - numeric) / listing.price) * 100) : 0;
  /** Offer floor — a seller-declared floor (fresh quote first, then the
   *  listing payload's offerFloorGbp/minOfferPct) outranks the marketplace
   *  −40% heuristic, which only fills in when the seller set no floor.
   *  Counters skip the client gate: the server still floor-checks a
   *  buyer-authored counter, and OFFER_BELOW_FLOOR maps back here. */
  const listingFloor = listingOfferFloor(listing);
  const sellerFloor = quotedFloorGbp ?? listingFloor;
  const floor = sellerFloor ?? minOfferAmount(listing.price);
  const belowFloor = !counterTo && valid && numeric < floor;
  // Buyer Protection scales with the AGREED amount — the fee is computed
  // on the offer, never the ask, so "You pay if accepted" stays honest.
  const offerFee = valid ? protectionFeeFor({ price: numeric }) : 0;
  const total = valid ? numeric + offerFee : 0;

  /** Shipping fact under the amount field — mobile MakeOfferSheet's
   *  offerShippingNote (DEP-035/038): seller-covered postage is the one
   *  stated fact; buyer-paid defers to checkout; neither → no line. */
  const shippingNote = offerShippingNote(listing.shippingPayer, listing.shippingMethod);
  const shippingLine = shippingNote ? (
    <p className="mt-1.5 flex items-center gap-1.5 text-meta text-text-muted">
      <Icon name="box" size={14} className="shrink-0" />
      {shippingNote}
    </p>
  ) : null;

  /** Slider position — the thumb tracks the typed amount clamped into
   *  the slider's [£1, ask] domain; an empty/over-ask field parks it at
   *  the nearest bound rather than inventing a value. */
  const sliderMax = Math.max(listing.price, OFFER_SLIDER_MIN + OFFER_SLIDER_STEP);
  const sliderValue = valid
    ? Math.min(Math.max(numeric, OFFER_SLIDER_MIN), sliderMax)
    : OFFER_SLIDER_MIN;
  const sliderFraction =
    (sliderValue - OFFER_SLIDER_MIN) / (sliderMax - OFFER_SLIDER_MIN);

  const suggestions = useMemo(() => {
    const base = counterTo?.amount ?? listing.price;
    return DISCOUNT_QUICK.map((pct) => ({
      label: `-${pct}%`,
      amount: Math.round(base * (1 - pct / 100)),
    })).filter((s) => s.amount > 0 && s.amount < base);
  }, [listing.price, counterTo]);

  /** Compose → review. Validation happens on the compose step; the review
   *  step is the last confirmation before the write. */
  const toReview = () => {
    if (!valid) {
      setError('Enter an amount above £0.');
      return;
    }
    if (numeric >= listing.price && !counterTo) {
      setError(`At ${formatPrice(listing.price)} or more, Buy now is the better route.`);
      return;
    }
    if (belowFloor) {
      setError(
        sellerFloor != null
          ? `The seller isn't accepting offers below ${formatPrice(floor)}.`
          : `The lowest offer we can send is ${formatPrice(floor)} — offers can be up to ${MAX_OFFER_DISCOUNT_PCT}% below asking.`,
      );
      return;
    }
    setReviewing(true);
  };

  /**
   * Send. A promise-returning onSend lets the sheet adopt the server's
   * floor on a 422 OFFER_BELOW_FLOOR — the seller may have moved it
   * between the last quote and this submit (native useMakeOfferSubmission
   * grammar). The floor is a routing signal, not an error with a retry:
   * adopt it verbatim, drop back to compose, and let the floor notice
   * state the real minimum. Every other failure stays caller-owned.
   */
  const confirmSend = () => {
    // A blank (or whitespace-only) note states no note — the server
    // stores nothing and every read-back renders nothing.
    const note = message.trim();
    const result = onSend(
      Math.round(numeric * 100) / 100,
      expiryHours,
      note.length > 0 ? note : undefined,
    );
    if (!result || typeof (result as PromiseLike<unknown>).then !== 'function') return;
    void Promise.resolve(result).catch((submitError: unknown) => {
      const belowFloorError = offerBelowFloorFromError(submitError);
      if (!belowFloorError) return;
      if (belowFloorError.floorPriceGbp != null) {
        setQuotedFloorGbp(belowFloorError.floorPriceGbp);
      }
      setReviewing(false);
      setError(
        belowFloorError.floorPriceGbp != null
          ? `The seller isn't accepting offers below ${formatPrice(belowFloorError.floorPriceGbp)}.`
          : "This seller isn't accepting offers below their minimum.",
      );
    });
  };

  const itemRow = (
    <div className="flex items-center gap-3">
      <div className="w-14 shrink-0 overflow-hidden rounded-md">
        <AppImage
          src={getListingCoverUri(listing.images)}
          alt={listing.title}
          sizes="56px"
          className="aspect-product w-full"
        />
      </div>
      <div className="min-w-0 flex-1">
        <p className="clamp-2 text-body text-text-primary">{listing.title}</p>
        <p className="mt-0.5 tnum text-body text-text-primary">
          {formatPrice(listing.price)}
        </p>
      </div>
    </div>
  );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={
        reviewing
          ? counterTo
            ? 'Review counter-offer'
            : 'Review your offer'
          : counterTo
            ? 'Counter offer'
            : 'Make an offer'
      }
      maxWidth={480}
    >
      {reviewing ? (
        /* ── Review step (mobile MakeOfferReviewSheet) — the offer amount
             leads, the counter comparison and expiry sit under it, then the
             honest total and the commitment disclosure. ── */
        <div className="flex flex-col gap-5 px-5 py-5">
          {itemRow}

          <div className="rounded-lg bg-surface-alt px-4 py-3.5">
            <p className="text-label text-text-muted">
              {counterTo ? 'Counter-offer amount' : 'Offer amount'}
            </p>
            <p className="tnum mt-1 text-screen-title text-text-primary">
              {formatPrice(numeric)}
            </p>
            {!counterTo && discountPct > 0 ? (
              <p className="mt-1 text-caption text-text-secondary">
                {discountPct}% below asking
              </p>
            ) : null}
            {counterTo ? (
              <p className="mt-2 flex items-center gap-2 border-t border-border-subtle pt-2 text-caption text-text-secondary">
                <span className="tnum">{formatPrice(counterTo.amount)}</span>
                <Icon name="forward" size={14} className="text-text-muted" />
                <span className="tnum font-semibold text-text-primary">
                  {formatPrice(numeric)}
                </span>
              </p>
            ) : null}
            <p className="mt-2 text-caption text-text-muted">
              Valid for {expiryHours} hours — the seller must respond before it expires.
            </p>
            {/* The note quotes back at the commit step — the author's own
                words, at the strength they were composed with. */}
            {message.trim().length > 0 ? (
              <p className="mt-2 border-t border-border-subtle pt-2 text-caption text-text-secondary">
                &ldquo;{message.trim()}&rdquo;
              </p>
            ) : null}
          </div>

          {/* The same shipping fact the compose step stated under the
              field — restated at the commit step so the total-cost
              implication is still on screen when the send is confirmed. */}
          {shippingLine}

          <dl className="flex flex-col gap-1.5 border-b border-border-subtle pb-4">
            <div className="flex justify-between text-body text-text-secondary">
              <dt>Buyer Protection</dt>
              <dd className="tnum">{formatPrice(offerFee)}</dd>
            </div>
            <div className="flex justify-between text-body text-text-primary">
              <dt>Total</dt>
              <dd className="tnum font-bold">{formatPrice(total)}</dd>
            </div>
          </dl>

          {/* Commitment disclosure — the escalation grammar in one line:
              offer window → short payment hold → done. Live acceptance
              creates the order plus a 30-minute checkout reservation
              (OFFER_CHECKOUT_RESERVATION_MINUTES, backend/lib/
              offerAcceptance.ts) — nothing is charged at accept, the buyer
              pays inside the hold. Fixture acceptance captures immediately,
              so the copy stays mode-honest rather than claiming binding
              pay-on-accept semantics the contract doesn't carry yet. */}
          <p className="text-caption text-text-muted">
            {DATA_MODE === 'live'
              ? `Sending an offer takes no payment. If accepted, the order is created and the item is held for 30 minutes while you complete checkout — that’s when you pay.`
              : `Sending an offer takes no payment. If accepted, the order is created and payment completes — the item is yours.`}
          </p>

          {outcome === 'unknown' ? (
            <UnknownOutcomeState
              compact
              body="The confirmation was lost — your offer may have been sent. Check its status before sending again; resending replays the same request safely."
              onCheckStatus={onCheckStatus}
              checking={checking}
              onDismiss={onDismissOutcome ?? (() => setReviewing(false))}
              dismissLabel="Back to offer"
            />
          ) : (
            <div className="flex gap-2">
              <Button variant="outline" size="lg" onClick={() => setReviewing(false)} disabled={busy}>
                Back
              </Button>
              <Button
                variant="primary"
                size="lg"
                className="flex-1"
                disabled={busy}
                aria-busy={busy}
                onClick={confirmSend}
              >
                {busy ? 'Submitting…' : 'Submit offer'}
              </Button>
            </div>
          )}
        </div>
      ) : (
        /* ── Compose step ── */
        <div className="flex flex-col gap-5 px-5 py-5">
          {itemRow}

          {counterTo ? (
            <p className="text-caption text-text-secondary">
              {counterTo.label ?? 'Their offer'}:{' '}
              <span className="tnum font-semibold text-text-primary">
                {formatPrice(counterTo.amount)}
              </span>
            </p>
          ) : null}

          {/* Explainer — mobile MakeOfferExplainerCard parity (DEP-035/038):
              the sheet explains before it asks for money. A stable row,
              present whatever the amount will be; the declared floor
              states only when the listing/quote carries a real one. */}
          <div className="rounded-lg bg-surface-alt px-4 py-3">
            <p className="flex items-start gap-2 text-caption text-text-secondary">
              <Icon name="info" size={16} className="mt-px shrink-0 text-text-muted" />
              <span>
                Send an offer and the seller can accept, decline or counter.
                Your offer stays valid for the time you choose below.
              </span>
            </p>
            {sellerFloor != null ? (
              <p className="mt-1.5 pl-6 text-caption text-text-secondary">
                This listing has a minimum offer of{' '}
                <span className="tnum font-semibold text-text-primary">
                  {formatPrice(sellerFloor)}
                </span>
                .
              </p>
            ) : null}
          </div>

          {/* Price input — the amount is the dominant element (mobile
              priceEntry grammar): a 28px tabular figure beside a smaller
              fixed £ mark, capped at 14 characters like the reference. */}
          <div>
            <label htmlFor="offer-amount" className="text-label text-text-secondary">
              Your offer
            </label>
            <div className="mt-2 flex items-baseline rounded-lg border border-border bg-input px-4 py-3 focus-within:border-text-muted focus-within:ring-2 focus-within:ring-brand">
              <span className="tnum text-body font-semibold text-text-secondary">£</span>
              <input
                id="offer-amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                maxLength={OFFER_AMOUNT_MAX_CHARS}
                value={value}
                onChange={(e) => {
                  setValue(e.target.value.replace(/[^0-9.,]/g, ''));
                  setError('');
                }}
                onKeyDown={(e) => {
                  // Enter mid-IME-composition commits the candidate —
                  // don't advance to review on it.
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Enter') toReview();
                }}
                placeholder="0.00"
                aria-invalid={!!error}
                className="tnum ml-1.5 w-full bg-transparent text-price-hero font-bold text-input-text placeholder:text-text-muted focus:outline-none"
              />
              {valid && discountPct > 0 ? (
                <span className="tnum shrink-0 text-caption font-medium text-success-text">
                  -{discountPct}%
                </span>
              ) : null}
            </div>
            {error ? (
              /* State messaging is a Notice banner, never coloured inline
                 text — mobile OfferNotice grammar. */
              <Notice tone="danger" icon="alert" role="alert" className="mt-2">
                {error}
              </Notice>
            ) : belowFloor ? (
              /* Live floor feedback as they type — the seller's own floor
                 wording when the wire/quote declares one, the marketplace
                 heuristic otherwise. Stated once, no nag. */
              <p className="tnum mt-1.5 text-caption text-text-secondary">
                {sellerFloor != null
                  ? `The seller isn't accepting offers below ${formatPrice(floor)}.`
                  : `Lowest we can send is ${formatPrice(floor)}.`}
              </p>
            ) : null}
            {!counterTo && sellerFloor == null ? (
              <p className="mt-1.5 text-meta text-text-muted">
                Offers can be up to {MAX_OFFER_DISCOUNT_PCT}% below asking.
              </p>
            ) : null}
            {/* Shipping delta under the field — the buyer sees the
                total-cost implication before the CTA (mobile DEP-035/038);
                restated on the review step. */}
            {shippingLine}
          </div>

          {/* Amount slider — mobile MakeOfferSheet's scrub control: the
              .range-slider grammar gives a 44px thumb over a [£1, ask]
              domain; the exact-amount field stays the precision path.
              Create mode only — a counter negotiates their number. */}
          {!counterTo && sliderMax > OFFER_SLIDER_MIN + OFFER_SLIDER_STEP ? (
            <div>
              <div className="flex items-center gap-3">
                <span className="tnum shrink-0 text-caption text-text-muted">
                  {formatPrice(OFFER_SLIDER_MIN)}
                </span>
                {/* Track + fill ride the thumb's centre line — the
                    .range-slider input is a 44px hit strip whose thumb
                    travels exactly the wrapper's width. */}
                <div className="relative min-w-0 flex-1">
                  <div
                    aria-hidden
                    className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-surface-alt"
                  >
                    <div
                      className="h-full rounded-full bg-brand"
                      style={{ width: `${Math.round(sliderFraction * 1000) / 10}%` }}
                    />
                  </div>
                  <div className="range-slider">
                    <input
                      type="range"
                      min={OFFER_SLIDER_MIN}
                      max={sliderMax}
                      step={OFFER_SLIDER_STEP}
                      value={sliderValue}
                      onChange={(e) => {
                        setValue(e.target.value);
                        setError('');
                      }}
                      aria-label="Offer amount slider"
                      aria-valuetext={formatPrice(sliderValue)}
                    />
                  </div>
                </div>
                <span className="tnum shrink-0 text-caption text-text-muted">
                  {formatPrice(sliderMax)}
                </span>
              </div>
              <p className="mt-1 text-meta text-text-muted">
                Adjust the slider or enter an exact amount
              </p>
            </div>
          ) : null}

          {/* Quick-set amounts commit a value, not a selection —
              thin-outline buttons at field stroke rather than chips. */}
          <div className="-mt-2 flex gap-1.5">
            {suggestions.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => { setValue(String(s.amount)); setError(''); }}
                className="pressable rounded-md border border-border px-2.5 py-1 text-caption font-medium text-text-secondary hover:border-text-muted hover:text-text-primary"
              >
                {s.label} · <span className="tnum">{formatPrice(s.amount)}</span>
              </button>
            ))}
          </div>

          {/* The optional note (native MakeOfferMessageSection parity —
              eBay "add a message"): the note travels WITH the offer as
              metadata.offerMessage and is read back on every surface that
              renders that round, so it is part of the offer itself, not a
              chat message sent beside it. Optional by construction — a
              blank field attaches nothing. */}
          <div>
            <label htmlFor="offer-message" className="text-label text-text-secondary">
              Add a message
            </label>
            <textarea
              id="offer-message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={OFFER_MESSAGE_MAX_CHARS}
              rows={2}
              placeholder={
                counterTo
                  ? 'Add a note for your counter (optional)'
                  : 'Add a note for the seller (optional)'
              }
              aria-label="Message accompanying your offer, optional"
              className="mt-1.5 w-full resize-none rounded-lg bg-input px-3.5 py-2.5 text-body text-input-text placeholder:text-text-muted"
            />
          </div>

          {/* Expiry — mobile MakeOfferExpirySection parity: 24/48/72h chips,
              the chosen value feeds expiryHours on the create/counter call. */}
          <div>
            <p className="text-label text-text-secondary">
              Valid for
            </p>
            {/* Expiry is single-select — text-toggle grammar with
                hairline separators; the active option carries weight. */}
            <div
              className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1"
              role="group"
              aria-label="Offer expiry"
            >
              {EXPIRY_OPTIONS.map((hours, index) => {
                const active = expiryHours === hours;
                return (
                  <Fragment key={hours}>
                    {index > 0 ? (
                      <span aria-hidden className="h-3.5 w-px bg-border-subtle" />
                    ) : null}
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => setExpiryHours(hours)}
                      aria-label={`Offer valid for ${hours} hours`}
                      className={`pressable relative text-body after:absolute after:-inset-y-1 after:content-[""] ${
                        active
                          ? 'font-semibold text-text-primary'
                          : 'font-medium text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {hours}h
                    </button>
                  </Fragment>
                );
              })}
            </div>
            <p className="mt-1.5 text-meta text-text-muted">
              The seller has {expiryHours} hours to respond.
            </p>
          </div>

          {/* Total — protection-inclusive, honest about what they'd pay */}
          {valid ? (
            <dl className="flex flex-col gap-1.5 border-t border-border-subtle pt-4">
              <div className="flex justify-between text-body text-text-secondary">
                <dt>Your offer</dt>
                <dd className="tnum">{formatPrice(numeric)}</dd>
              </div>
              <div className="flex justify-between text-body text-text-secondary">
                <dt>Buyer Protection</dt>
                <dd className="tnum">{formatPrice(offerFee)}</dd>
              </div>
              <div className="flex justify-between text-body text-text-primary">
                <dt>You pay if accepted</dt>
                <dd className="tnum font-bold">{formatPrice(total)}</dd>
              </div>
            </dl>
          ) : null}

          {/* Quiet negotiation-window grammar at the commit point — the
              respond window they chose, then what acceptance actually
              does (see the review-step disclosure for the live contract). */}
          <p className="text-caption text-text-muted">
            {DATA_MODE === 'live'
              ? `The seller has ${expiryHours} hours to respond. If they accept, the item is held for 30 minutes while you pay.`
              : `The seller has ${expiryHours} hours to respond. No payment is taken until they accept.`}
          </p>

          <Button variant="primary" size="lg" fullWidth disabled={!valid} onClick={toReview}>
            {valid ? (
              <>Review offer · <span className="tnum">{formatPrice(numeric)}</span></>
            ) : (
              'Review offer'
            )}
          </Button>
        </div>
      )}
    </Sheet>
  );
}
