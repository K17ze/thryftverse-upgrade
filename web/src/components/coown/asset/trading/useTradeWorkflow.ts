import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/Toast';
import { useSignupWall } from '@/components/auth/SignupWall';
import { CO_OWN_FEE_RATE, CO_OWN_MAX_UNITS } from '@/lib/utils/trade';
import {
  coOwnComplianceRecovery,
  coOwnEligibilityRecovery,
} from '@/lib/utils/coownComplianceDenials';
import type {
  CoOwnAsset,
  OrderBookLevel,
  OrderDuration,
  OrderType,
  TradeSide,
} from '@/lib/contracts/coown';
import { coOwnMarkGbp } from '@/lib/contracts/coown';
import { useSession } from '@/lib/session/SessionProvider';
import { DATA_MODE } from '@/lib/api/client';
import { ApiRequestError } from '@/lib/api/http';
import { useOnlineStatus } from '@/lib/offline';
import {
  useCoOwnEligibility,
  useCoOwnPolicy,
  useRiskDisclosure,
} from '@/lib/hooks/coown-queries';
import * as coownService from '@/lib/api/services/coown';
import { useWalletData } from '@/components/wallet/useWalletData';
import { walletKeys } from '@/components/wallet/walletKeys';
import {
  GBP_PER_USD,
  round2,
} from '@/components/wallet/convertViewModel';
import {
  ACTIVITY_KEY,
  ASSETS_KEY,
  assetKey,
  BOOK_KEY,
  LEDGER_KEY,
  ORDERS_KEY,
  POSITIONS_KEY,
  TAPE_KEY,
} from '@/components/trading/tradingModel';
import {
  planExecution,
  type ExecutionPlan,
} from '@/components/trading/orderExecution';
import {
  usePlaceCoOwnOrder,
  type PlaceOrderResult,
  type PreparedLiveOrder,
} from '@/components/trading/useCoOwnTrading';
import type { QuoteDisplay } from './TradeQuoteCard';
import { evaluateTradeGate } from './tradeGates';
import { COOWN_DEFAULT_TIME_IN_FORCE, formatCoOwnOrderPrice } from '../../../../../../packages/contracts/coown.js';
import {
  buildEffectiveAsks,
  calculateQuote,
  calculateQuoteDrift,
} from './tradeCalculations';

function formatOrderPrice(value: number): string {
  return formatCoOwnOrderPrice(value);
}

export interface TradePrefill {
  price: number;
  side: TradeSide;
  seq: number;
}

interface UseTradeWorkflowOptions {
  asset: CoOwnAsset;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  position: { units: number; avgEntryPriceGbp: number } | null;
  prefill?: TradePrefill | null;
}

export function useTradeWorkflow({
  asset,
  bids,
  asks,
  position,
  prefill,
}: UseTradeWorkflowOptions) {
  const { isGuest, user } = useSession();
  const { requireAuth, wall } = useSignupWall();
  const { data: wallet } = useWalletData();
  const { prepareOrder, placeOrder } = usePlaceCoOwnOrder();
  const queryClient = useQueryClient();
  const { show } = useToast();
  const router = useRouter();

  // Server advisory verdict — live mode only; the backend re-checks
  // transactionally at order time, so this only shapes the disabled UI.
  const { data: eligibility } = useCoOwnEligibility(asset.id);
  // The versioned server caps — the composer enforces the same
  // maxOrderUnits the ingest schema will, not a local constant.
  const { data: policy } = useCoOwnPolicy();
  const maxOrderUnits =
    DATA_MODE === 'live'
      ? (policy?.maxOrderUnits ?? CO_OWN_MAX_UNITS)
      : CO_OWN_MAX_UNITS;
  const { data: riskDisclosure } = useRiskDisclosure();
  const { isOffline } = useOnlineStatus();

  const [side, setSide] = useState<TradeSide>('buy');
  const [orderType, setOrderType] = useState<OrderType>('market');
  const [unitsText, setUnitsText] = useState('1');
  const [limitText, setLimitText] = useState('');
  const [limitTouched, setLimitTouched] = useState(false);
  const [duration, setDuration] = useState<OrderDuration>(COOWN_DEFAULT_TIME_IN_FORCE === 'GTC90' ? 'gtc' : 'day');
  const [reviewing, setReviewing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Live mode: the review step runs on a real reservation — the server
  // preview + the held funds/units. Null in fixture mode (no reservation).
  const [preparing, setPreparing] = useState(false);
  const [prepared, setPrepared] = useState<PreparedLiveOrder | null>(null);
  // Ref mirror so unmount/back cleanup can release the live reservation.
  const preparedRef = useRef<PreparedLiveOrder | null>(null);
  const [receipt, setReceipt] = useState<PlaceOrderResult | null>(null);
  // First-trade education gate — mirrors native's educationCompleted check
  const [educated, setEducated] = useState(true);
  // Risk-disclosure acceptance is a server-side consent record
  const [riskAccepted, setRiskAccepted] = useState(false);
  const appliedSeq = useRef(-1);
  const attemptKey = useRef<string | null>(null);
  // 'unknown' — the order POST's response was lost mid-flight and the
  // by-key reconciliation stayed inconclusive. Honest state, not a
  // refusal: Check status re-reads the order record by idempotency key.
  const [orderOutcome, setOrderOutcome] = useState<'unknown' | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);

  const bestAsk = asks[0]?.unitPriceGbp ?? null;
  const bestBid = bids[0]?.unitPriceGbp ?? null;

  useEffect(() => {
    setEducated(
      window.localStorage.getItem('thryftverse:coown-onboarded') === '1',
    );
  }, []);

  const completeEducation = () => {
    window.localStorage.setItem('thryftverse:coown-onboarded', '1');
    setEducated(true);
  };

  const feeRate = asset.dossier?.tradingFeeRate ?? CO_OWN_FEE_RATE;
  const canBuy = asset.capabilities?.buy !== false;
  const canSell = asset.capabilities?.sell !== false;

  useEffect(() => {
    if (side === 'sell' && !canSell && canBuy) setSide('buy');
    else if (side === 'buy' && !canBuy && canSell) setSide('sell');
  }, [side, canBuy, canSell]);

  useEffect(() => {
    if (!prefill || prefill.seq === appliedSeq.current) return;
    appliedSeq.current = prefill.seq;
    setSide(prefill.side);
    setOrderType('limit');
    setLimitText(formatOrderPrice(prefill.price));
    setLimitTouched(true);
  }, [prefill]);

  useEffect(() => {
    if (orderType !== 'limit' || limitTouched) return;
    const ref = side === 'buy' ? bestAsk : bestBid;
    if (ref != null) setLimitText(formatOrderPrice(ref));
  }, [orderType, side, bestAsk, bestBid, limitTouched]);

  const units = Math.min(maxOrderUnits, Math.max(0, Number(unitsText) || 0));
  const limitPriceGbp =
    orderType === 'limit' && Number(limitText) > 0 ? Number(limitText) : null;

  const effectiveAsks = useMemo<OrderBookLevel[]>(
    () =>
      buildEffectiveAsks(
        asks,
        side,
        asset.availableUnits,
        asset.unitPriceGbp,
        DATA_MODE === 'live',
      ),
    [asks, side, asset.availableUnits, asset.unitPriceGbp],
  );

  const plan = useMemo<ExecutionPlan>(
    () =>
      planExecution({
        side,
        orderType,
        units,
        limitPriceGbp,
        bids,
        asks: effectiveAsks,
      }),
    [side, orderType, units, limitPriceGbp, bids, effectiveAsks],
  );

  const quote = useMemo<QuoteDisplay>(
    () => calculateQuote(plan, limitPriceGbp, side, orderType, feeRate),
    [plan, limitPriceGbp, side, orderType, feeRate],
  );

  const holdingUnits = position?.units ?? 0;
  const izeAvailable = wallet?.ize
    ? round2(wallet.ize.settled - wallet.ize.reserved)
    : null;
  // A fixture FX rate must never price or gate a live token reservation.
  const requiredIze = DATA_MODE === 'live'
    ? prepared ? prepared.reservation.reserved1zeUnits / 1000 : null
    : round2(plan.requiredGbp / GBP_PER_USD);

  const { canSubmit, reason, requireHold, holdReason } = evaluateTradeGate({
    units,
    maxOrderUnits,
    orderType,
    limitPriceGbp,
    isOffline,
    eligibility,
    isGuest,
    wallet,
    side,
    holdingUnits,
    filledUnits: plan.filledUnits,
    izeAvailable,
    requiredIze,
    deferFundingToServer: DATA_MODE === 'live',
    totalUnits: asset.totalUnits,
  });

  // ── Compliance-denial recovery ──
  // The gated state is a dead end unless the denial is self-resolvable:
  // the KYC family routes to identity verification (a pushed route —
  // Back returns to this ticket); the risk-disclosure code opens the
  // accept sheet, whose consent mutation records the server-side row that
  // satisfies the gate. The mapping keys off the probe's machine codes,
  // never its prose (coownComplianceDenials); non-resolvable denials
  // (sanctions, trading disabled, jurisdiction, limits, asset lifecycle)
  // keep the reason text-only.
  const denialRecovery = useMemo(
    () =>
      eligibility && !eligibility.eligible
        ? coOwnEligibilityRecovery(eligibility.reasonCodes)
        : null,
    [eligibility],
  );
  const [riskRecoveryOpen, setRiskRecoveryOpen] = useState(false);
  const openRiskRecovery = () => setRiskRecoveryOpen(true);
  const closeRiskRecovery = () => setRiskRecoveryOpen(false);

  /** The ONE recovery a denial may offer, as a toast action — used by the
   *  preview refusal path (the advisory gate renders its own inline
   *  control). Null when the code has no in-app fix. */
  const recoveryToastAction = (
    recovery: ReturnType<typeof coOwnComplianceRecovery>,
  ): { label: string; onPress: () => void } | undefined => {
    if (recovery === 'verify_identity') {
      return { label: 'Verify identity', onPress: () => router.push('/verification') };
    }
    if (recovery === 'accept_risk_disclosure') {
      return { label: 'Review disclosure', onPress: openRiskRecovery };
    }
    return undefined;
  };

  const bump = (delta: number) =>
    setUnitsText(String(Math.min(maxOrderUnits, Math.max(1, units + delta))));

  const releasePrepared = () => {
    const p = preparedRef.current;
    preparedRef.current = null;
    setPrepared(null);
    if (p) {
      void coownService
        .releaseCoOwnReservation(asset.id, p.reservation.id)
        .catch(() => {});
    }
  };

  useEffect(
    () => () => {
      const p = preparedRef.current;
      if (p) {
        void coownService
          .releaseCoOwnReservation(asset.id, p.reservation.id)
          .catch(() => {});
      }
    },
    [asset.id],
  );

  const openReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || submitting || preparing) return;
    if (!requireAuth('purchase')) return;
    attemptKey.current = coownService.newCoOwnOrderAttemptKey();
    if (DATA_MODE !== 'live') {
      setReviewing(true);
      return;
    }
    setPreparing(true);
    try {
      const p = await prepareOrder({
        asset,
        side,
        orderType,
        units,
        limitPriceGbp,
        duration,
        bids,
        asks: effectiveAsks,
      });
      preparedRef.current = p;
      setPrepared(p);
      setReviewing(true);
    } catch (err) {
      // A compliance refusal carries its recovery instead of being a
      // dead-end reason — the machine CODE decides, never the prose
      // (coownComplianceDenials). Sanctions, halt, jurisdiction and
      // limit denials have no in-app fix and stay text.
      const code =
        err instanceof ApiRequestError
          ? (err.details as { code?: string } | undefined)?.code
          : undefined;
      const action = recoveryToastAction(coOwnComplianceRecovery(code));
      show(
        err instanceof Error ? err.message : 'Could not prepare this order',
        'error',
        action,
      );
    } finally {
      setPreparing(false);
    }
  };

  const riskDoc = riskDisclosure?.document ?? null;
  const riskNeeded =
    DATA_MODE === 'live' &&
    riskDoc != null &&
    riskDisclosure?.accepted === false;

  const confirm = async () => {
    if (submitting || (riskNeeded && !riskAccepted)) return;
    setSubmitting(true);
    try {
      if (riskNeeded && riskDoc && user) {
        await coownService.acceptRiskDisclosure(user.id, riskDoc.id, {
          assetId: asset.id,
          surface: 'coown_trade_review',
        });
        void queryClient.invalidateQueries({
          queryKey: ['compliance', 'risk-disclosure'],
        });
        void queryClient.invalidateQueries({
          queryKey: ['coown', 'eligibility'],
        });
      }
      const result = await placeOrder({
        asset,
        side,
        orderType,
        units,
        limitPriceGbp,
        duration,
        bids,
        asks: effectiveAsks,
        prepared,
        idempotencyKey:
          attemptKey.current ?? coownService.newCoOwnOrderAttemptKey(),
      });
      preparedRef.current = null;
      setPrepared(null);
      setReceipt(result);
    } catch (err) {
      if (
        preparedRef.current &&
        Date.now() >= preparedRef.current.validUntilMs
      ) {
        preparedRef.current = null;
        setPrepared(null);
      }
      const code =
        err instanceof ApiRequestError
          ? (err.details as { code?: string } | undefined)?.code
          : undefined;
      // Pre-commit refusals (reservation missing/stale, no bound price)
      // fire before the POST leaves — they can never be an unknown
      // outcome. A rethrown refusal the lookup proved safe_to_retry is
      // tagged by the write path and likewise isn't unknown.
      const preCommit =
        code === 'RESERVATION_REQUIRED' ||
        code === 'RESERVATION_MISMATCH' ||
        code === 'NO_BOUND_PRICE';
      const stillSettling =
        code === 'ORDER_STILL_PROCESSING' ||
        (err instanceof ApiRequestError && err.status === 202);
      // OFFLINE_WRITE_NOT_SUBMITTED fired before any POST left the
      // client — a definitive "never sent", not an ambiguous outcome.
      const responseLost =
        err instanceof ApiRequestError &&
        !stillSettling &&
        !preCommit &&
        code !== 'OFFLINE_WRITE_NOT_SUBMITTED' &&
        (err as ApiRequestError & { safeToRetry?: boolean }).safeToRetry !== true &&
        (err.status === undefined || err.status >= 500);
      if (stillSettling || responseLost) {
        setReviewing(false);
        setOrderOutcome('unknown');
        return;
      }
      show(
        err instanceof Error
          ? err.message
          : side === 'sell'
            ? 'Order refused — check your holdings and try again'
            : 'Order refused — check your 1ZE balance and try again',
        'error',
      );
    } finally {
      setSubmitting(false);
    }
  };

  /** 'Check status' on the unknown outcome — the same by-key read the
   *  write path reconciles with. `acknowledged` proves the order placed
   *  and lands on its real receipt; `processing` (and any `safe_to_retry`
   *  an adapter wrongly emits — absence is never proof, the repaired
   *  lookup maps it to 'processing') stays honestly unknown with the key
   *  intact. */
  const checkOrderStatus = async () => {
    const key = attemptKey.current;
    if (checkingStatus || !key) return;
    setCheckingStatus(true);
    try {
      const lookup = await coownService.lookupCoOwnOrderByKey(asset.id, key);
      if (lookup.status === 'acknowledged') {
        for (const k of [
          ORDERS_KEY,
          POSITIONS_KEY,
          BOOK_KEY(asset.id),
          LEDGER_KEY(asset.id),
          TAPE_KEY,
          assetKey(asset.id),
          ASSETS_KEY,
          ACTIVITY_KEY(asset.id),
          walletKeys.root,
        ]) {
          void queryClient.invalidateQueries({ queryKey: [...k] });
        }
        preparedRef.current = null;
        setPrepared(null);
        setReceipt({ order: lookup.order, plan: null, aml: lookup.aml });
        setOrderOutcome(null);
        return;
      }
      // safe_to_retry falls through with processing: the order POST
      // commits its command and its order in one transaction behind the
      // asset lock, so absence is never proof — clearing the key here
      // would let a fresh-key retry commit a second order beside a
      // still-committing one. The outcome stays honestly unknown.
      show('The order is still settling — check open orders in a moment.', 'info');
    } catch {
      // Stay on unknown — the read itself dropped; nothing is claimed.
    } finally {
      setCheckingStatus(false);
    }
  };

  const onReservationExpired = () => {
    releasePrepared();
    setReviewing(false);
    show('That quote expired — review the order again', 'info');
  };

  const { liveBestPrice, marketMoved } = calculateQuoteDrift({
    prepared,
    reviewing,
    side,
    effectiveAsks,
    bestBid,
    limitPriceGbp,
  });

  const mark = coOwnMarkGbp(asset);

  return {
    wall,
    side,
    setSide,
    orderType,
    setOrderType,
    unitsText,
    setUnitsText,
    limitText,
    setLimitText,
    limitTouched,
    setLimitTouched,
    duration,
    setDuration,
    reviewing,
    setReviewing,
    submitting,
    preparing,
    prepared,
    receipt,
    setReceipt,
    educated,
    completeEducation,
    riskAccepted,
    setRiskAccepted,
    riskDoc,
    riskNeeded,
    bestAsk,
    bestBid,
    canBuy,
    canSell,
    units,
    limitPriceGbp,
    maxOrderUnits,
    quote,
    holdingUnits,
    izeAvailable,
    requiredIze,
    canSubmit,
    reason,
    requireHold,
    holdReason,
    denialRecovery,
    riskRecoveryOpen,
    openRiskRecovery,
    closeRiskRecovery,
    bump,
    releasePrepared,
    openReview,
    confirm,
    orderOutcome,
    setOrderOutcome,
    checkingStatus,
    checkOrderStatus,
    onReservationExpired,
    marketMoved,
    liveBestPrice,
    isGuest,
    wallet,
    mark,
  };
}
