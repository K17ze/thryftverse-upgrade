/**
 * checkoutCommitDockParity.test.ts — the commit dock grammar of native
 * CheckoutFooter.tsx / CheckoutTrustCluster.tsx, ported to web:
 *
 *   1. The dock is quiet cost rows → ONE dominant total → one commit
 *      action. The total wears the priceHero rung (the surface's single
 *      dominant figure); the item and fee rows stay quiet and tabular.
 *   2. The dock carries NO trust chrome. The order's trust facts render
 *      once — evidence-gated rows in CheckoutTrustCluster, inline under
 *      the payment row where the anxiety they soothe peaks. Printing the
 *      same flags beside the buy action duplicated every label in one
 *      viewport.
 *   3. Every cluster row is gated on the fact that evidences it (fail-
 *      closed): the protection row only when the order pays a real fee,
 *      the secure-payment row only for a card-backed tender. The
 *      returns window is absent — the web checkout holds no frozen
 *      per-order returns evidence, and the cluster never prints a window
 *      it cannot evidence.
 *   4. No progress stepper (native CheckoutScreen: "No progress stepper
 *      here") — the section dot-row is removed.
 *   5. An unknown outcome locks the commit action — the pay request may
 *      have landed, so the CTA is never a blind retry (native
 *      actionLocked; AGENTS.md §37.7).
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');

const ASIDE_SRC = read('../components/checkout/CheckoutAside.tsx');
const SUMMARY_SRC = read('../components/checkout/OrderSummary.tsx');
const CLUSTER_SRC = read('../components/checkout/CheckoutTrustCluster.tsx');
const RAIL_SRC = read('../components/checkout/CheckoutFormRail.tsx');
const PAGE_SRC = read('../app/checkout/page.tsx');
const PROGRESS_SRC = read('../components/checkout/CheckoutProgress.tsx');

describe('the dock is cost rows → one dominant total → one action', () => {
  it('the total is the surface\'s single dominant figure', () => {
    expect(SUMMARY_SRC).toMatch(/text-price-hero/);
  });

  it('the commit dock carries no trust chrome', () => {
    // The escrow badge above the CTA and the stacked protection /
    // returns / dispatch paragraphs are gone from the aside — the trust
    // facts live once, under the payment row.
    expect(ASIDE_SRC).not.toMatch(/Thryftverse Escrow/);
    expect(ASIDE_SRC).not.toMatch(/Buyer Protection Trust Disclosure/);
    expect(ASIDE_SRC).not.toMatch(/Returns Policy Window/);
    expect(ASIDE_SRC).not.toMatch(/Dispatch SLA Guarantee/);
  });
});

describe('the trust cluster is evidence-gated (fail-closed)', () => {
  it('the protection row renders only for a real, non-zero fee', () => {
    expect(CLUSTER_SRC).toMatch(/protectionFee > 0/);
  });

  it('the secure-payment row renders only for a card-backed tender', () => {
    expect(CLUSTER_SRC).toMatch(/cardBackedTender === true/);
    // The tender proof comes from the selection: a 1ZE tender presents
    // no card, so the row is absent for it.
    expect(RAIL_SRC).toMatch(/cardBackedTender=\{!useOneze && paymentId != null\}/);
  });

  it('the cluster renders nothing when it has nothing to say', () => {
    expect(CLUSTER_SRC).toMatch(/if \(!showProtection && !showPayment && !showDispatch\) return null;/);
  });

  it('no unevidenced returns window is printed', () => {
    expect(CLUSTER_SRC).not.toMatch(/14<\/span> days|within 14 days/);
    expect(ASIDE_SRC).not.toMatch(/returns within/);
  });

  it('the cluster renders once, under the payment row', () => {
    expect(RAIL_SRC).toMatch(/<CheckoutTrustCluster/);
    expect(PAGE_SRC).toMatch(/protectionFee=\{totals\.protectionFee\}/);
  });
});

describe('no progress stepper', () => {
  it('the section dot-row is removed from the page and the module', () => {
    expect(PAGE_SRC).not.toMatch(/CheckoutProgressDots/);
    expect(PROGRESS_SRC).not.toMatch(/export function CheckoutProgressDots/);
    // The non-blocking in-flight overlay stays (native keeps it).
    expect(PROGRESS_SRC).toMatch(/CheckoutProgressOverlay/);
  });
});

describe('unknown outcome locks the commit', () => {
  it('both commit CTAs are unpressable while the outcome is unknown', () => {
    const locks = ASIDE_SRC.match(/disabled=\{!canPay \|\| payOutcome === 'unknown'\}/g) ?? [];
    expect(locks.length).toBeGreaterThanOrEqual(2);
  });
});