/**
 * Marketplace windows — the commerce truth constants. One source for every
 * surface that states a deadline: offer expiry selectors and countdowns,
 * the buyer-protection trust block, return/claim copy and the receipt.
 *
 * The rule this module exists to enforce: a window the UI publishes must
 * be a window the backend enforces, or it must be explicitly marked
 * `published-only`. Depop's split personality — "Buyer Protection" on the
 * PDP, "Depop Protection" everywhere else, a published 30-day claim window
 * their own help centre contradicts — is the anti-pattern
 * (docs/research/uiux-parity-2026-10/03-competitor-depop.md §2.2, §5.8).
 *
 * Every constant below cites its backend enforcement site. When the
 * backend changes, change it here — never inline the number again.
 *
 * Enforcement audit date: 2026-10 (backend/api/src @ 05fddc78).
 */

/** Where a constant's number comes from. */
export type EnforcementStatus =
  | 'enforced' // the backend rejects/expires/holds on this exact figure
  | 'published-only'; // product intent (Depop benchmark) — backend enforces nothing yet

// ── Offer response windows ───────────────────────────────────────────────────
//
// ENFORCED — backend/api/src/routes/listingOffers.ts:28-33: the create/
// counter/offer-to-likers schemas bound expiryHours to
// [MIN_OFFER_HOURS, MAX_OFFER_HOURS] with DEFAULT as the zod default, and
// compute expires_at = now + expiryHours (lines 516, 792, 1655). Expiry is
// server-authoritative: lazy read-path expiry (mapRow), a bulk sweep
// (expireOverdueOffers, line 160) and 410 on accept/counter past the
// deadline (lines 696, 1142, 1319, 1418).

/** Shortest offer lifetime the backend accepts, in hours. @enforced */
export const OFFER_EXPIRY_MIN_HOURS = 1;

/** Longest offer lifetime the backend accepts — 7 days, in hours. @enforced */
export const OFFER_EXPIRY_MAX_HOURS = 168;

/** Offer lifetime used when the composer doesn't specify one, in hours.
 *  Mirrors the backend zod `.default(48)`. @enforced */
export const OFFER_EXPIRY_DEFAULT_HOURS = 48;

/** Maximum counter-offer depth per negotiation (listingOffers.ts:702). @enforced */
export const OFFER_MAX_COUNTER_ROUNDS = 10;

/**
 * Depop publishes 14-day seller-response/buyer-purchase offer windows
 * (03-competitor-depop.md §3 row 11). This backend does NOT enforce them:
 * OFFER_EXPIRY_MAX_HOURS caps every offer at 7 days, so a 14-day offer is
 * a state the API can never produce. Published-only product intent — do
 * not render as user-facing copy until the backend widens the cap.
 * @published-only
 */
export const DEPOP_BENCHMARK_OFFER_RESPONSE_DAYS = 14;

// ── Returns, disputes and claims ─────────────────────────────────────────────
//
// ENFORCED — backend/api/src/routes/returns.ts:43 RETURN_WINDOW_DAYS = 14
// (CRA 2015 short-term rejection right, measured from delivery): the
// request gate evaluates it at line 523-528 and answers
// RETURN_WINDOW_EXPIRED once passed; only delivered/completed orders
// qualify (line 51). The row carries return_window_deadline so clients
// can render the real deadline instead of assuming one.

/**
 * How long after delivery a buyer may open a return/claim case, in days.
 * The backend's own comment (returns.ts:28-32) forbids hard-coding a
 * different figure in UI copy — bind every "raise within N days" surface
 * to this. @enforced
 */
export const RETURN_WINDOW_DAYS = 14;

// ENFORCED — backend/api/src/routes/returns.ts:34
// SELLER_RESPONSE_WINDOW_HOURS = 72: while a case sits in a waiting-on-
// seller status past this window, computeStepInEligibleAt publishes
// stepInEligibleAt (line 333) and POST /return-cases/:id/step-in enforces
// the timing before flipping the case to 'appealed'.

/**
 * How long a seller has to respond to a return case before the buyer may
 * ask the platform to step in, in hours. Render step-in copy from the
 * case's server-computed `stepInEligibleAt`, never from a local
 * re-derivation. @enforced
 */
export const SELLER_RESPONSE_WINDOW_HOURS = 72;

// ENFORCED — backend/api/src/config.ts:432-438 buyerProtectionHoldHours
// (env BUYER_PROTECTION_HOLD_HOURS, default 48, clamp 0-168): on delivery
// the escrow release is scheduled for delivered_at + hold (index.ts:6241-
// 6271) and the release sweep (index.ts:13236) pays out only when the
// hold has elapsed AND no dispute/return case is open (index.ts:13301,
// 34628) — an open claim keeps the funds held past the deadline.

/**
 * How long seller funds stay held after confirmed delivery, in hours —
 * the buyer's guaranteed inspection window before escrow releases.
 * @enforced
 */
export const BUYER_PROTECTION_HOLD_HOURS = 48;

/**
 * Depop's dispute ladder: an issue is only raiseable 5 days after
 * purchase, and SNAD claims stay open for 30 days
 * (03-competitor-depop.md §3 row 15). This backend enforces neither: a
 * return is raiseable immediately on delivery (no 5-day wait) inside
 * RETURN_WINDOW_DAYS (14), and no 30-day SNAD window exists. Publishing
 * the 5-day figure would tell buyers to wait when they can raise now —
 * the inverse lie. Kept as the competitive benchmark only.
 * @published-only
 */
export const DEPOP_BENCHMARK_ISSUE_RAISEABLE_AFTER_DAYS = 5;
export const DEPOP_BENCHMARK_SNAD_CLAIM_WINDOW_DAYS = 30;

/**
 * Depop auto-refunds when a seller ignores a dispute for 48h
 * (03-competitor-depop.md §5.5). This backend's silence behaviour is
 * different and deliberately so: seller silence never moves money by
 * itself — the escrow hold (BUYER_PROTECTION_HOLD_HOURS) keeps funds
 * un-releasable while any dispute is open, and after
 * SELLER_RESPONSE_WINDOW_HOURS the BUYER gains the step-in right
 * ('appealed'), with the platform's ruling — not a timer — issuing the
 * refund. `false` is the honest value; flip only with backend enforcement.
 * @published-only
 */
export const AUTO_REFUND_ON_SELLER_SILENCE = false;

// ── Render helpers — copy states the number, never a literal ────────────────

/** "48 hours" — the escrow-hold figure for trust-block prose. */
export const BUYER_PROTECTION_HOLD_LABEL = `${BUYER_PROTECTION_HOLD_HOURS} hours`;

/** "14 days" — the return-window figure for claim copy. */
export const RETURN_WINDOW_LABEL = `${RETURN_WINDOW_DAYS} days`;

/** "72 hours" — the seller-response figure for step-in copy. */
export const SELLER_RESPONSE_WINDOW_LABEL = `${SELLER_RESPONSE_WINDOW_HOURS} hours`;
