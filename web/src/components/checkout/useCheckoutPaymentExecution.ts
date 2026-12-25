'use client';

/**
 * useCheckoutPaymentExecution — handles live vs fixture checkout order creation,
 * idempotency, order-bound resume re-binding, payment intent settlement, and bag cleanup.
 */

import { useEffect, useRef, useState } from 'react';
import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { QueryClient } from '@tanstack/react-query';
import type { Listing, Address, CommerceOrder } from '@/lib/contracts/domain';
import type { CheckoutDeliveryQuote } from '@/lib/data/fixtures-checkout';
import type { ParcelDeliveryVm } from './DeliveryPicker';
import type { CheckoutPayStage } from './CheckoutProgress';
import { DATA_MODE } from '@/lib/api/client';
import * as commerceService from '@/lib/api/services/commerce';
import * as checkoutService from '@/lib/api/services/checkout';
import { parseApiError } from '@/lib/api/http';
import { isOutcomeAmbiguous } from '@/components/flagship/UnknownOutcomeState';
import { confirmOrderPaymentInBrowser, intentSettlement, waitForPaymentSettlement } from '@/lib/commerce/payments';
import { invalidateListingSurfaces } from '@/lib/queryFamilies';
import { recordOrder } from '@/lib/data/fixtures-commerce';
import { pickItemShippingQuote, selectRefreshedShippingQuote } from './checkoutViewModel';
import { sessionEpoch } from '@/lib/session/identityEpoch';
import { formatPrice } from '@/lib/utils/format';

interface UseCheckoutPaymentExecutionOptions {
  canPay: boolean;
  payableTotal: number;
  reviewedTotals: ReadonlyMap<string, number>;
  items: Listing[];
  parcels: ParcelDeliveryVm[];
  liveQuotes: Record<string, CheckoutDeliveryQuote[]>;
  combinedPostage: ReadonlyMap<string, boolean>;
  selectedAddress: Address | null;
  liveAddressNumericId: number;
  paymentId: string | null;
  useOneze: boolean;
  onezeRequired: number;
  verification: boolean;
  /** Seller coupon (migrations 428/429) applied at checkout — rides the
   *  FIRST order of the batch (one code, one order); the server validates
   *  state, floor and use-cap inside that create transaction. */
  couponCode?: string | null;
  boundOrder?: CommerceOrder | null;
  user: { id: string } | null;
  itemId: string | null;
  removeFromBag: (id: string) => void;
  qc: QueryClient;
  router: AppRouterInstance;
  debitOnezePocket: (amount: number) => void;
}

export function useCheckoutPaymentExecution({
  canPay,
  payableTotal,
  reviewedTotals,
  items,
  parcels,
  liveQuotes,
  combinedPostage,
  selectedAddress,
  liveAddressNumericId,
  paymentId,
  useOneze,
  onezeRequired,
  verification,
  couponCode: couponCodeOption,
  boundOrder,
  user,
  itemId,
  removeFromBag,
  qc,
  router,
  debitOnezePocket,
}: UseCheckoutPaymentExecutionOptions) {
  const [payStage, setPayStage] = useState<CheckoutPayStage | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  /** 'unknown' = the request was sent but its response was lost — one or
   *  more orders may exist server-side. Not a failure; check orders
   *  before retrying (the idem key replays, never double-charges). */
  const [payOutcome, setPayOutcome] = useState<'unknown' | 'review' | null>(null);
  const idemRef = useRef<string | null>(null);
  const reviewOrderRef = useRef<string | null>(null);
  const mounted = useRef(false);
  const executing = useRef(false);
  const owner = `${user?.id ?? ''}:${sessionEpoch()}`;
  const currentOwner = useRef(owner);
  currentOwner.current = owner;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    idemRef.current = null;
    reviewOrderRef.current = null;
    executing.current = false;
    setPayStage(null);
    setOrderId(null);
    setPayError(null);
    setPayOutcome(null);
  }, [owner]);

  /** A live multi-item checkout's per-order state — hoisted so the outer
   *  catch can cancel orders that were created but never reached a
   *  payment attempt when the run aborts unexpectedly. */
  type CreatedOrder = {
    id: string;
    item: Listing;
    outcome: 'unpaid' | 'settled' | 'pending' | 'failed';
  };

  const deliveryChoices = () => {
    const out: Record<string, { carrierId: string; serviceName: string; priceGbp: number }> = {};
    for (const parcel of parcels) {
      const q = parcel.selected;
      if (!parcel.sellerCovered && q) {
        out[parcel.sellerId] = {
          carrierId: q.carrierId,
          serviceName: q.serviceName,
          priceGbp: q.priceFromGbp,
        };
      }
    }
    return out;
  };

  const handlePay = async () => {
    if (!canPay || executing.current || payOutcome === 'review') return;
    executing.current = true;
    const startedOwner = owner;
    const startedEpoch = sessionEpoch();
    const isCurrent = () => mounted.current && currentOwner.current === startedOwner && sessionEpoch() === startedEpoch;
    const reviewTotal = (id: string, title: string, expected: number, actual: number) => {
      reviewOrderRef.current = id;
      setPayOutcome('review');
      setPayError(`The total for “${title}” changed from ${formatPrice(expected)} to ${formatPrice(actual)}. Review the unpaid order before paying.`);
      setPayStage(null);
    };
    setPayError(null);
    setPayOutcome(null);

    if (DATA_MODE === 'live') {
      // Multi-item checkout order state — populated by phase 1 so the
      // outer catch can cancel created-but-unpaid orders on abort.
      const createdOrders: CreatedOrder[] = [];
      try {
        const buyerId = user?.id;
        if (!buyerId) throw new Error('not signed in');
        setPayStage('creating_order');

        idemRef.current ??= `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
        if (!Number.isFinite(liveAddressNumericId)) {
          throw new Error('a saved delivery address is required');
        }
        const orderAddressId = liveAddressNumericId;
        const numericPaymentId =
          !useOneze && paymentId && Number.isFinite(Number(paymentId))
            ? Number(paymentId)
            : undefined;

        // Order-bound resume
        if (boundOrder) {
          const boundItem = items[0];
          const boundParcel = parcels[0];
          if (!boundItem || !boundParcel) throw new Error('order item unavailable');
          const wantedCarrier = boundParcel.selected?.carrierId;
          const cached = liveQuotes[boundItem.id] ?? [];
          // The shared per-item pick — the ledger in checkoutViewModel
          // projects the charge with this exact rule.
          let bound: { quoteId: string; carrierId: string } | null =
            pickItemShippingQuote(cached, wantedCarrier);

          const postageFee = boundParcel.sellerCovered
            ? 0
            : (boundParcel.selected?.priceFromGbp ?? 0);
          const carrierForOrder = boundParcel.sellerCovered
            ? (boundOrder.shippingCarrierId ?? null)
            : (wantedCarrier ?? null);
          const alreadyBound =
            boundOrder.addressId != null &&
            boundOrder.addressId === orderAddressId &&
            (boundOrder.shippingCarrierId ?? null) === carrierForOrder &&
            boundOrder.postageFeeGbp === postageFee &&
            (boundOrder.paymentMethodId ?? null) === (numericPaymentId ?? null) &&
            (boundOrder.verificationRequested ?? false) === verification;

          if (!alreadyBound) {
            if (!bound) {
              const res = await checkoutService.fetchCheckoutShippingQuote({
                buyerId,
                listingId: boundItem.id,
                sellerId: boundItem.sellerId,
                addressId: orderAddressId,
                destinationPostcode: selectedAddress?.postcode,
                preferredCarrierId: wantedCarrier,
                // Gross item value — subtotalGbp is net of any bundle saving.
                declaredValueGbp: boundOrder.listSubtotalGbp ?? boundOrder.subtotalGbp ?? undefined,
              });
              if (!isCurrent()) return;
              // The shared refresh chain (native selectRefreshedShippingQuote):
              // exact quote → unique same-carrier → server recommendation →
              // first persisted. A dropped quote is never re-invented.
              const fresh = selectRefreshedShippingQuote(
                boundParcel.selected,
                res.quotes,
                res.recommendedQuote,
              );
              bound =
                fresh?.quoteId && fresh.carrierId
                  ? { quoteId: fresh.quoteId, carrierId: fresh.carrierId }
                  : null;
            }
            if (!bound?.quoteId) throw new Error('no shipping quote');
            const rebound = await commerceService.completeOrderCheckout(boundOrder.id, {
              addressId: orderAddressId,
              paymentMethodId: numericPaymentId,
              shippingQuoteId: bound.quoteId,
              shippingCarrierId: bound.carrierId,
              verificationRequested: verification,
            });
            if (!isCurrent()) return;
            // The PATCH response carries the server-repriced breakdown —
            // write it into the bound-order cache NOW so the displayed
            // payable total is the total the intent will charge. A dropped
            // sibling shrinks the bundle saving server-side; previously the
            // response was discarded and the ledger lagged the charge.
            qc.setQueryData<CommerceOrder | null>(
              ['order', boundOrder.id],
              (prev) =>
                prev
                  ? {
                      ...prev,
                      addressId: rebound.checkout.addressId,
                      paymentMethodId: rebound.checkout.paymentMethodId,
                      shippingCarrierId: rebound.checkout.shippingCarrierId,
                      verificationRequested: rebound.checkout.verificationRequested,
                      // O3: the server's verification verdict (auto-include
                      // decision, path, produced record id) — the order
                      // payload keeps the real block, not a client guess.
                      verification: rebound.verification,
                      subtotalGbp: rebound.checkout.subtotalGbp,
                      listSubtotalGbp: rebound.checkout.listSubtotalGbp,
                      bundleDiscountGbp: rebound.checkout.bundleDiscountGbp,
                      bundleDiscountPct: rebound.checkout.bundleDiscountPct,
                      buyerProtectionFeeGbp: rebound.checkout.platformChargeGbp,
                      postageFeeGbp: rebound.checkout.postageFeeGbp,
                      // W30-A: the server-authoritative postage breakdown
                      // — the receipt/summary render these verbatim.
                      postageModel: rebound.checkout.postageModel,
                      postage: rebound.checkout.postage ?? null,
                      totalPrice: rebound.checkout.totalGbp,
                    }
                  : prev,
            );
            if (Math.round(rebound.checkout.totalGbp * 100) !== Math.round(payableTotal * 100)) {
              reviewTotal(boundOrder.id, boundItem.title, payableTotal, rebound.checkout.totalGbp);
              return;
            }
          }

          setPayStage('opening_payment');
          const intent = await commerceService.createCommercePaymentIntent({
            orderId: boundOrder.id,
            expectedTotalGbp: payableTotal,
            idempotencyKey: useOneze
              ? `oneze_payment_${boundOrder.id}`
              : `web-pay-${boundOrder.id}-${idemRef.current}`,
            gatewayId: useOneze ? 'oneze_internal' : undefined,
          });
          if (!isCurrent()) return;
          if (!useOneze && intentSettlement(intent.status) === 'open') {
            await confirmOrderPaymentInBrowser(boundOrder.id);
            if (!isCurrent()) return;
          }
          const immediate = intentSettlement(intent.status);
          const outcome =
            immediate === 'open' ? await waitForPaymentSettlement(intent.id, isCurrent) : immediate;
          if (!isCurrent()) return;
          void qc.invalidateQueries({ queryKey: ['orders'] });
          void qc.invalidateQueries({ queryKey: ['order', boundOrder.id] });

          if (outcome === 'succeeded') {
            setOrderId(boundOrder.id);
            return;
          }
          if (outcome === 'pending') {
            router.replace(`/orders/${boundOrder.id}`);
            return;
          }
          setPayError(
            'Payment could not be completed — try again, or finish it in the app.',
          );
          setPayStage(null);
          return;
        }

        // Multi-item / standard buy now.
        //
        // W26-B (review-B M5): create EVERY order before paying any.
        // Bundle evidence is a real sibling order, so each write only
        // counts the siblings already created — and paying inline meant
        // a later failure stranded a paid order whose discount was
        // priced on siblings that were never purchased. Paying after all
        // creates also lets the payment-time re-validation see the true
        // sibling set. When a charge fails the order is cancelled
        // immediately: an unpaid 'created' row keeps a live reservation
        // that would otherwise hold the listing AND keep serving as
        // bundle evidence for up to the reservation TTL.
        const settled: string[] = [];
        const pendingOrders: string[] = [];
        const failed: string[] = [];
        // Order-create responses lost mid-flight — the order may exist
        // server-side even though the client never saw the ack.
        const unknownItems: string[] = [];
        // The first definitive create rejection, kept for the all-failed
        // summary so the server's reason reaches the buyer.
        let firstCreateError: string | null = null;
        // The applied coupon (migrations 428/429) rides the FIRST order of
        // the batch — one code, one order. The server validates state,
        // floor and use-cap inside that create transaction and counts the
        // use atomically; a rejection fails this item with the coupon's own
        // fail-closed code and the batch continues honestly.
        let couponApplied = false;

        // Phase 1 — one order per item.
        for (const item of items) {
          if (!isCurrent()) return;
          try {
            const parcel = parcels.find((p) => p.sellerId === item.sellerId);
            const wantedCarrier = parcel?.selected?.carrierId;
            const cached = liveQuotes[item.id] ?? [];
            // The shared per-item pick — the ledger projects the charge
            // with this exact rule (W27-D: postage is billed per item).
            let bound: { quoteId: string; carrierId: string } | null =
              pickItemShippingQuote(cached, wantedCarrier);
            if (!bound) {
              // A dropped quote READ is a definitive per-item failure —
              // never let it fall through to the outer catch where a lost
              // money WRITE reads as an ambiguous outcome.
              let res;
              try {
                res = await checkoutService.fetchCheckoutShippingQuote({
                  buyerId,
                  listingId: item.id,
                  sellerId: item.sellerId,
                  addressId: orderAddressId,
                  destinationPostcode: selectedAddress?.postcode,
                  preferredCarrierId: wantedCarrier,
                  declaredValueGbp: item.price > 0 ? item.price : undefined,
                });
              } catch {
                if (!isCurrent()) return;
                failed.push(item.title);
                continue;
              }
              if (!isCurrent()) return;
              // Same refresh chain as the parcel re-resolution — exact
              // quote → unique same-carrier → recommendation → first.
              const fresh = selectRefreshedShippingQuote(
                parcel?.selected ?? null,
                res.quotes,
                res.recommendedQuote,
              );
              bound =
                fresh?.quoteId && fresh.carrierId
                  ? { quoteId: fresh.quoteId, carrierId: fresh.carrierId }
                  : null;
            }
            if (!bound) {
              failed.push(item.title);
              continue;
            }
            let id: string;
            try {
              // W26-B: declare the same-seller siblings this checkout is
              // buying — the server validates each against real order
              // evidence before it counts toward the bundle discount.
              const sameSellerIds = items
                .filter((sibling) => sibling.sellerId === item.sellerId)
                .map((sibling) => sibling.id);
              ({ orderId: id } = await checkoutService.createCheckoutOrder({
                listingId: item.id,
                buyerId,
                idempotencyKey: `web-${item.id}-${idemRef.current}`,
                addressId: orderAddressId,
                paymentMethodId: numericPaymentId,
                shippingQuoteId: bound.quoteId,
                shippingCarrierId: bound.carrierId,
                paymentGatewayId: useOneze ? 'oneze_internal' : undefined,
                verificationRequested: verification || undefined,
                bundleListingIds: sameSellerIds.length > 1 ? sameSellerIds : undefined,
                couponCode:
                  couponCodeOption && !couponApplied
                    ? ((couponApplied = true), couponCodeOption)
                    : undefined,
              }));
            } catch (orderErr) {
              if (!isCurrent()) return;
              // The money write's response may have been lost after the
              // server committed — ambiguous, never a clean failure.
              if (isOutcomeAmbiguous(orderErr)) {
                unknownItems.push(item.title);
                continue;
              }
              // A definitive rejection marks this item but does not abort
              // the batch — created siblings still proceed to payment.
              firstCreateError ??= parseApiError(
                orderErr,
                'Payment could not be completed — check your payment method and try again.',
              ).message;
              failed.push(item.title);
              continue;
            }
            createdOrders.push({ id, item, outcome: 'unpaid' });
            if (!isCurrent()) return;
            if (!itemId) removeFromBag(item.id);
          } catch {
            if (!isCurrent()) return;
            failed.push(item.title);
          }
        }

        if (unknownItems.length > 0) {
          setPayOutcome('unknown');
          setPayError('Some order confirmations were lost. Check your orders before continuing; payment has not been started by this attempt.');
          setPayStage(null);
          if (createdOrders.length > 0) invalidateListingSurfaces(qc);
          return;
        }

        // Read the complete server-priced set before any charge. Later creates
        // can move combined postage on earlier orders; the payment endpoint
        // rechecks each reviewed amount transactionally to close the read/pay race.
        for (const created of createdOrders) {
          if (!isCurrent()) return;
          const expected = reviewedTotals.get(created.item.id);
          const order = await commerceService.fetchOrderById(created.id);
          if (!isCurrent()) return;
          if (expected === undefined || !order || !Number.isFinite(order.totalPrice)) {
            reviewOrderRef.current = created.id;
            setPayOutcome('review');
            setPayError('The order total could not be confirmed. Review your unpaid orders before paying.');
            setPayStage(null);
            return;
          }
          if (Math.round(order.totalPrice * 100) !== Math.round(expected * 100)) {
            reviewTotal(created.id, created.item.title, expected, order.totalPrice);
            return;
          }
        }

        // Phase 2 — pay each created order in turn.
        for (const created of createdOrders) {
          if (!isCurrent()) return;
          try {
            setPayStage('opening_payment');
            const intent = await commerceService.createCommercePaymentIntent({
              orderId: created.id,
              expectedTotalGbp: reviewedTotals.get(created.item.id),
              idempotencyKey: useOneze
                ? `oneze_payment_${created.id}`
                : `web-pay-${created.id}-${idemRef.current}`,
              gatewayId: useOneze ? 'oneze_internal' : undefined,
            });
            if (!isCurrent()) return;
            if (!useOneze && intentSettlement(intent.status) === 'open') {
              await confirmOrderPaymentInBrowser(created.id);
              if (!isCurrent()) return;
            }
            const immediate = intentSettlement(intent.status);
            const outcome =
              immediate === 'open' ? await waitForPaymentSettlement(intent.id, isCurrent) : immediate;
            if (!isCurrent()) return;
            if (outcome === 'succeeded') {
              created.outcome = 'settled';
              settled.push(created.id);
            } else if (outcome === 'failed') {
              created.outcome = 'failed';
              failed.push(created.item.title);
              // The failed charge leaves a 'created' order holding a live
              // reservation — cancel it so it stops evidencing sibling
              // discounts and frees the listing. Best-effort: a genuinely
              // in-flight provider attempt 409s and keeps the row.
              await commerceService.cancelOrder(created.id).catch(() => {});
              if (!isCurrent()) return;
            } else {
              // 'pending' — the payment may still settle (3DS/SCA); the
              // order is a real purchase candidate and stays evidence.
              created.outcome = 'pending';
              pendingOrders.push(created.id);
            }
          } catch (error) {
            if (!isCurrent()) return;
            if (parseApiError(error, '').code === 'CHECKOUT_TOTAL_CHANGED') {
              reviewOrderRef.current = created.id;
              setPayOutcome('review');
              setPayError(`${settled.length ? `${settled.length} order${settled.length === 1 ? ' was' : 's were'} paid. ` : ''}An unpaid order total changed. Review the remaining orders before paying.`);
              setPayStage(null);
              void qc.invalidateQueries({ queryKey: ['orders'] });
              return;
            }
            created.outcome = 'pending';
            pendingOrders.push(created.id);
          }
        }

        if (createdOrders.length > 0) invalidateListingSurfaces(qc);
        if (failed.length === 0 && pendingOrders.length === 0 && settled.length > 0) {
          setOrderId(settled[0]!);
          return;
        }
        if (pendingOrders.length > 0 && failed.length === 0) {
          void qc.invalidateQueries({ queryKey: ['order'] });
          router.replace(`/orders/${pendingOrders[0]!}`);
          return;
        }
        // Any cancelled order can never be replayed — a retry must mint a
        // fresh idempotency key so the next attempt creates new orders
        // instead of re-serving the cancelled rows.
        if (failed.length > 0) idemRef.current = null;
        if (createdOrders.length > 0) {
          const notes: string[] = [];
          if (failed.length > 0) {
            notes.push(
              `${failed.length === 1 ? 'One item' : `${failed.length} items`} couldn't be completed — ${failed.join(', ')}.`,
            );
          }
          if (pendingOrders.length > 0) {
            notes.push('Some orders were created but payment is still pending — check your orders.');
          }
          setPayError(notes.join(' '));
        } else {
          setPayError(
            firstCreateError ??
              'Payment could not be completed — no order was placed. Check your payment method and try again.',
          );
        }
        setPayStage(null);
        return;
      } catch (error) {
        if (!isCurrent()) return;
        if (parseApiError(error, '').code === 'CHECKOUT_TOTAL_CHANGED') {
          reviewOrderRef.current = boundOrder?.id ?? createdOrders[0]?.id ?? null;
          setPayOutcome('review');
          setPayError('The order total changed. Review the updated unpaid order before paying.');
          setPayStage(null);
          void qc.invalidateQueries({ queryKey: ['order'] });
          return;
        }
        // The run aborted mid-checkout — cancel every order that was
        // created but never reached a payment outcome so it stops
        // holding the listing's reservation and serving as bundle
        // evidence. Paid orders can't be cancelled server-side (409) and
        // pending ones are shielded by their in-flight intent, so this
        // lands only on truly unpaid 'created' rows. Best-effort.
        for (const created of createdOrders) {
          if (!isCurrent()) return;
          if (created.outcome === 'unpaid') {
            await commerceService.cancelOrder(created.id).catch(() => {});
          }
        }
        if (!isCurrent()) return;
        // A dropped POST or a 5xx leaves the order/payment commit
        // indistinguishable — the honest state is unknown, not failure.
        if (isOutcomeAmbiguous(error)) {
          setPayOutcome('unknown');
          setPayError(
            'The payment confirmation was lost. Check your orders before continuing.',
          );
        } else {
          setPayError(
            parseApiError(
              error,
              'Payment could not be completed — check your payment method and try again.',
            ).message,
          );
        }
        setPayStage(null);
        return;
      } finally {
        if (isCurrent()) executing.current = false;
      }
    }

    // Fixture Mode
    setPayStage('creating_order');
    await new Promise((r) => setTimeout(r, 350));
    if (!isCurrent()) return;
    setPayStage('opening_payment');
    await new Promise((r) => setTimeout(r, 350));
    if (!isCurrent()) return;

    try {
      const orders = recordOrder(items, {
        delivery: deliveryChoices(),
        combinedPostage,
        verificationRequested: verification,
      });
      if (useOneze) debitOnezePocket(onezeRequired);

      invalidateListingSurfaces(qc);
      if (!itemId) items.forEach((l) => removeFromBag(l.id));
      setOrderId(orders[0]?.id ?? null);
    } catch {
      setPayError('Payment could not be completed — no order was placed.');
      setPayOutcome(null);
    } finally {
      setPayStage(null);
      executing.current = false;
    }
  };

  /** 'Check status' recovery — re-reads the orders entity the write
   *  touched (never a blind retry: the idem key makes a replayed
   *  create a no-op server-side) and lands on the record itself. */
  const checkOrderStatus = () => {
    void qc.invalidateQueries({ queryKey: ['orders'] });
    void qc.invalidateQueries({ queryKey: ['order'] });
    const existingOrder = reviewOrderRef.current ?? boundOrder?.id;
    router.push(existingOrder ? `/orders/${existingOrder}` : '/orders');
  };

  const dismissPayOutcome = () => {
    setPayOutcome(null);
    setPayError(null);
  };

  return {
    payStage,
    orderId,
    payError,
    payOutcome,
    checkOrderStatus,
    dismissPayOutcome,
    handlePay,
  };
}
