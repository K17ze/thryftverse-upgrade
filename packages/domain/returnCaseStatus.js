'use strict';
/**
 * Return-case status vocabulary — the membership sets every client and the
 * API must agree on.
 *
 * Three parties carried these literals by hand: the API's routes/returns.ts
 * (BUYER_WITHDRAWABLE_STATUSES, RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES),
 * the app's utils/returnCase.ts (RETURN_CASE_WITHDRAWABLE_STATUSES,
 * RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES), and the web client's
 * return/returnCaseEligibility.ts (two predicates wrapping the same
 * membership tests). These sets gate money-adjacent moves — whether a buyer
 * may withdraw a return or attach evidence — and the server enforces them in
 * SQL and route predicates, so a client copy that drifts offers a control
 * the API will refuse, or hides one it would accept.
 *
 * Only the sets with measured multi-party duplication live here. The wider
 * return-case vocabulary (closed/outcome/posted sets, transition rules, the
 * account-line projections) stays in each client's own module until a second
 * consumer is measured — single-sourcing ahead of demand just relocates the
 * same code.
 */

/**
 * States in which a buyer may still change the evidence on their return —
 * mirrors the route's append window (returns.ts evidence-append guard). From
 * 'approved' onward the facts are settled and evidence is closed.
 */
const RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES = new Set([
  'requested',
  'evidence_review',
]);

/**
 * States in which the buyer may withdraw their return request — mirrors the
 * server's BUYER_WITHDRAWABLE_STATUSES. 'reverse_shipped' is deliberately
 * absent: once a parcel is moving, ending the return is no longer a
 * one-sided decision and the route refuses with a stated reason.
 */
const RETURN_CASE_BUYER_WITHDRAWABLE_STATUSES = new Set([
  'requested',
  'evidence_review',
  'approved',
]);

module.exports = {
  RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES,
  RETURN_CASE_BUYER_WITHDRAWABLE_STATUSES,
};
