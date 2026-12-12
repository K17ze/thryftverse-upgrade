import type { ThemeColors } from '../../theme/ThemeContext';
import { RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES, sellerReturnAction } from '../../utils/returnCase';
import type { ReturnCaseStatus } from '../../services/returnsApi';
import { namespaceT } from '../../i18n/i18n';
// One copy owner for the status label: utils/orderDetailLogic resolves it against
// the orders catalogue. This file used to carry a second implementation with its
// own twelve-line list of the statuses the catalogue has labels for, and the two
// drifted only when someone added a status and remembered one of them.
import { humaniseStatus } from '../../utils/orderDetailLogic';
import {
  TERMINAL_STATUSES,
  IN_TRANSIT_STATUSES,
  normaliseOrderStatus,
  classifyOrder,
  isTerminalStatus,
  isCancelledStatus,
  isInTransitStatus,
  needsBuyerAction,
  needsSellerAction,
  getStatusTone,
} from '../../../../packages/domain/orderStatus';
import type {
  OrderClassification,
  OrderRole,
  StatusTone,
} from '../../../../packages/domain/orderStatus';
import {
  resolveOrderCapabilityCore,
  resolveNextActionHintId,
  resolveExplanationId,
  resolveEtaWindow,
} from '../../../../packages/domain/orderCapabilities';
import type {
  FulfilmentSnapshot,
  DispatchExtension,
  OrderAction,
} from '../../../../packages/domain/orderCapabilities';

// The status vocabulary lives in packages/domain/orderStatus and the action
// rules in packages/domain/orderCapabilities — one definition shared with the
// web client. What stays here is what is genuinely the app's: the i18n'd
// projections (status label, hint strings, ETA window), the return-case
// overlay in needsAction, the theme badge colours, and the experience
// projection that composes them.
export type { OrderClassification, OrderRole, StatusTone };
export type { FulfilmentSnapshot, DispatchExtension };
export {
  normaliseOrderStatus,
  classifyOrder,
  isTerminalStatus,
  isCancelledStatus,
  isInTransitStatus,
  needsBuyerAction,
  needsSellerAction,
  getStatusTone,
  humaniseStatus,
};

/** Who an open return case on the order is waiting on (server-derived). */
export type ReturnCaseAwaiting = 'seller' | 'buyer' | null;

export function needsAction(
  status: string,
  role: OrderRole,
  returnCaseAwaiting: ReturnCaseAwaiting = null,
  returnCaseEvidenceRequested: boolean = false,
): boolean {
  // A return case waiting on the viewer is their work whatever the order's
  // own status - mirrors the backend needs_action predicate, so a page-scoped
  // fallback count agrees with the server count.
  if (returnCaseAwaiting === role) return true;
  // And so is a case that has asked the viewer for evidence it has not been
  // given, even though the decision on it still belongs to the other side.
  // Mirrors returnCaseOwesBuyerWorkSql, which composes exactly this for the
  // buyer and leaves the seller's side as the awaiting-party rule alone.
  if (role === 'buyer' && returnCaseEvidenceRequested === true) return true;
  return role === 'buyer'
    ? needsBuyerAction(status)
    : needsSellerAction(status);
}

/**
 * The one line a list row says about a return case that is waiting on the
 * viewer. The seller is told when the buyer can escalate - the date is the
 * reason to answer now; the buyer is told the decision is theirs. A case
 * waiting on the other party says nothing here: "Resolution in progress"
 * already covers it, and the viewer has nothing to do.
 *
 * The seller's line is additionally gated by `sellerReturnAction`, the client
 * mirror of the moves this case actually permits them. The server's
 * `returnCaseAwaitingPartySql` counts 'remedy_accepted' as waiting on the seller,
 * and that is true in the sense that the money has not moved - but executing the
 * refund requires operator or admin authority (routes/refunds.ts:712), so there is
 * nothing the seller can be told to do about it. A row that says "Return waiting
 * on you" in a state where the reader has no move is a row blaming them for
 * someone else's step, and the row already states the case's actual state.
 *
 * A request for more evidence is the one thing a row states for a viewer the case is *not*
 * waiting on for its decision. `awaiting` says the seller still owes the answer; the request says
 * the buyer owes an attachment first, and those are two facts about one case rather than one fact
 * twice - which is why this is checked on its own terms before the awaiting gate, not folded into
 * it. The seller keeps the deadline line unchanged, because asking for evidence is not an answer
 * to the request they were asked for and their window is still running. The buyer's line is gated
 * by the same bound the server's predicate uses (RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES): a row
 * may only offer the reader a step the case can still take.
 */
export function returnCaseActionLine(input: {
  role: OrderRole;
  awaiting: ReturnCaseAwaiting;
  status: string | null;
  respondBy: string | null;
  evidenceRequested?: boolean;
  now?: number;
  formatDate: (iso: string) => string;
}): { text: string; overdue: boolean } | null {
  // Resolved at call time — a locale change must reach the next render, not
  // the first import (see i18n/i18n.ts namespaceT contract).
  const tt = namespaceT('orders');
  if (
    input.role === 'buyer'
    && input.evidenceRequested === true
    && typeof input.status === 'string'
    && RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES.has(input.status as ReturnCaseStatus)
  ) {
    return { text: tt('returnCase.actionLine.evidenceRequested'), overdue: false };
  }
  if (!input.awaiting || input.awaiting !== input.role) return null;
  if (input.role === 'buyer') {
    return { text: tt('returnCase.actionLine.buyerOffer'), overdue: false };
  }
  if (typeof input.status !== 'string' || !sellerReturnAction(input.status as ReturnCaseStatus)) {
    return null;
  }
  const verb = input.status === 'requested' || input.status === 'evidence_review'
    ? tt('returnCase.actionLine.verbRespond')
    : tt('returnCase.actionLine.verbWaiting');
  if (!input.respondBy) return { text: verb, overdue: false };
  const due = new Date(input.respondBy).getTime();
  if (!Number.isFinite(due)) return { text: verb, overdue: false };
  if ((input.now ?? Date.now()) >= due) {
    return { text: tt('returnCase.actionLine.escalateNow', { verb }), overdue: true };
  }
  return { text: tt('returnCase.actionLine.byDate', { verb, date: input.formatDate(input.respondBy) }), overdue: false };
}

// The statuses the orders catalogue carries a label for, and the resolution of a
// status into the label a person reads, live in utils/orderDetailLogic — the
// copy owner the receipt, detail, fulfilment and success surfaces already read.
// Re-exported above so every order surface resolves the same words.

/**
 * `getStatusColor` was removed on 2026-11-13, and `getStatusBadgeColors` below is what replaced it.
 * Measured: `git grep getStatusColor` across `frontend`, `web` and `packages` found no call site — only this
 * declaration and comments naming it — while `getStatusBadgeColors` has two (the order ledger row and the
 * receipt screen) and resolves the same foreground for the same status through the same `getStatusTone`.
 *
 * What went with it was this file's only hardcoded colours: the `LEGACY_HEX` map and the `'#888'` default
 * that existed so a caller could pass a plain string instead of the theme. Every real caller passes the
 * theme. A fallback branch nobody arrives at is not an API, and it was the single reason an orders-domain
 * module sat in the visual gate's camera/poster colour-exemption list — the permission is gone with it,
 * and `frontend/scripts/visualGatePermissions.mjs` records that.
 */

/**
 * Status badge as a semantic token pair — background tint + foreground ink.
 *
 * Every order surface that renders a status pill (orders ledger row, receipt
 * stamp, detail header) must draw both halves from the theme's `*Subtle` /
 * `*Text` roles rather than concatenating an alpha suffix onto a resolved
 * colour (`${color}15` is a hex-alpha hack the token contract exists to
 * replace). This is now the only status→colour resolver in the order domain, so a badge cannot drift into
 * showing one colour on the dot and a different one on the label.
 *
 * Tone → token map:
 *  - success  → successSubtle  / successText
 *  - danger   → dangerSubtle   / dangerText
 *  - pending  → warningSubtle  / warningText
 *  - active   → commerceTrustSubtle / commerceTrust for pre-transit stages;
 *               discoverySubtle / social for in-transit stages (the rose
 *               accent family — discoverySubtle is its only published tint)
 *  - muted    → surfaceAlt     / textMuted (same neutral chip orderDetailLogic
 *               uses for unrecognised statuses)
 */
export function getStatusBadgeColors(
  status: string,
  colors: ThemeColors,
): { background: string; foreground: string } {
  const key = normaliseOrderStatus(status);
  const tone = getStatusTone(key);
  switch (tone) {
    case 'success':
      return { background: colors.successSubtle, foreground: colors.successText };
    case 'danger':
      return { background: colors.dangerSubtle, foreground: colors.dangerText };
    case 'pending':
      return { background: colors.warningSubtle, foreground: colors.warningText };
    case 'active':
      if (IN_TRANSIT_STATUSES.has(key)) {
        return { background: colors.discoverySubtle, foreground: colors.social };
      }
      return { background: colors.commerceTrustSubtle, foreground: colors.commerceTrust };
    default:
      return { background: colors.surfaceAlt, foreground: colors.textMuted };
  }
}

// ─── Immutable fulfilment snapshot & dispatch extension ─────────────────────
//
// The buyer's selected shipping service must survive purchase as an immutable
// snapshot on the order (P0.2 / audit finding #2), and a seller who cannot
// meet the ship-by deadline may propose an extension the buyer must accept.
// Both record shapes live in packages/domain/orderCapabilities — the same
// types the web client resolves against — and are re-exported above so this
// module's public surface is unchanged.

// ─── Capability resolution ──────────────────────────────────────────────────

export interface OrderCapabilityContext {
  status: string;
  role: OrderRole;
  hasOpenResolution: boolean;
  hasReview: boolean;
  /**
   * TRUE when the order's review row is platform-generated auto feedback
   * (is_auto). Hints copy labels it "Automatic feedback recorded", never
   * "Review submitted" — the buyer did not author it.
   */
  reviewIsAuto?: boolean;
  hasTracking: boolean;
  /**
   * Immutable purchased-service snapshot. When present, the seller's guided
   * dispatch flow shows the exact service the buyer paid for and suppresses
   * the generic carrier picker.
   */
  fulfilmentSnapshot?: FulfilmentSnapshot | null;
  /**
   * Server-computed ship-by deadline on the order payload. Takes precedence
   * over `fulfilmentSnapshot.shipByDate` — the server already folds in any
   * accepted dispatch extension, so this is the authoritative deadline.
   */
  shipByDate?: string | null;
  /**
   * Latest pending dispatch extension (server-provided). Only 'pending'
   * extensions are surfaced on the order payload.
   */
  dispatchExtension?: DispatchExtension | null;
  /**
   * Server verdict that the bound item-verification record holds dispatch
   * (remote check not yet released). Null or absent means no hold — the
   * client never infers one from the verification path alone.
   */
  verificationBlocksDispatch?: boolean | null;
  isSubmitting?: boolean;
}

export interface OrderCapability {
  primaryAction: OrderAction | null;
  secondaryActions: OrderAction[];
  statusLabel: string;
  statusTone: StatusTone;
  nextActionHint: string | null;
  /** Ship-by deadline ISO string — server-computed value wins, snapshot is the fallback. */
  shipByDate: string | null;
  /** Human-readable ETA window, e.g. "2–3 days". */
  etaWindow: string | null;
  /** The exact service the buyer paid for (from the immutable snapshot). */
  serviceName: string | null;
  /** Whether the purchased service is carrier-integrated (label/QR) vs manual. */
  deliveryMode: FulfilmentSnapshot['deliveryMode'];
  canDispatch: boolean;
  /** Seller may propose a dispatch extension (paid, none already pending). */
  canProposeExtension: boolean;
  /** Buyer may accept/decline a pending dispatch extension. */
  canRespondExtension: boolean;
  canConfirmDelivery: boolean;
  canTrack: boolean;
  canInspect: boolean;
  canCancel: boolean;
  canReportIssue: boolean;
  shouldViewResolution: boolean;
  canReview: boolean;
  shouldViewReview: boolean;
  canViewReceipt: boolean;
  canContact: boolean;
}

export type { OrderAction } from '../../../../packages/domain/orderCapabilities';

/**
 * The single canonical capability resolver for order actions.
 *
 * Every surface that renders an order action — Order Detail, Orders list rows,
 * Chat transaction strip, Seller Hub, notifications — MUST consume this
 * resolver. Screens must not independently recompute canShip/canDeliver/
 * canCancel condition trees (audit finding #3).
 *
 * Key semantic rules (informed by Vinted/Depop August 2026 research):
 *
 *  - Seller paid → primary is `dispatch` (guided fulfilment), NEVER a direct
 *    generic "mark shipped" mutation. The guided flow knows the buyer-selected
 *    service, deadline, and label/QR requirements.
 *  - Buyer in-transit → primary is `track_order`. Receipt confirmation is
 *    NOT available during transit — it releases escrowed funds and must
 *    only be available after authoritative delivery.
 *  - Buyer delivered → primary is `inspect` (check your item). Only after the
 *    inspection window does the review become primary. This mirrors Vinted's
 *    2-day buyer protection window after delivery.
 */
export function resolveCapabilities(ctx: OrderCapabilityContext): OrderCapability {
  // The action rules live in packages/domain/orderCapabilities — shared with
  // the web client so the two cannot drift (the web copy once lacked the
  // verification-dispatch hold entirely). This wrapper adds only the app's
  // display projections: the i18n'd status label, the hint string for the
  // semantic hint id, the tone, and the formatted ETA window.
  const core = resolveOrderCapabilityCore(ctx);
  const { nextActionHintId, etaMinDays, etaMaxDays, ...rest } = core;
  // The status vocabulary the API persists is `delivery_failed`; the tone resolver
  // reads the normalised form (`delivery failed`), the same form the shared core
  // normalises to at its own entry point. Feeding it the raw string quietly
  // resolved every carrier-failure order to 'muted', so the chat strip painted a
  // failed delivery in grey — the opposite of the rule its own comment states.
  // `humaniseStatus` normalises internally; the tone must not be the exception.
  const statusKey = normaliseOrderStatus(ctx.status);
  return {
    ...rest,
    statusLabel: humaniseStatus(ctx.status),
    statusTone: getStatusTone(statusKey),
    nextActionHint: nextActionHintId == null
      ? null
      : namespaceT('orders')(`hint.${nextActionHintId}`),
    etaWindow: formatEtaWindow(etaMinDays, etaMaxDays),
  };
}

function formatEtaWindow(minDays: number | null, maxDays: number | null): string | null {
  // The window rule lives in packages/domain/orderCapabilities with the action
  // rules. This projection only words it — and words it with `eta.window.*`,
  // the ETA vocabulary every supported locale carries. It used to word it with
  // `hint.etaDay*`, a second copy of the same sentence inside the same
  // namespace, so an order's list row and its detail header could disagree.
  const window = resolveEtaWindow({ minDays, maxDays });
  if (!window) return null;
  const t = namespaceT('orders');
  return window.kind === 'range'
    ? t('eta.window.range', { min: window.minDays, max: window.maxDays })
    : t('eta.window.day', { count: window.days });
}

function getNextActionHintInternal(
  key: string,
  role: OrderRole,
  hasOpenResolution: boolean,
  hasReview: boolean,
  reviewIsAuto: boolean,
  isInTransit: boolean,
  isDelivered: boolean,
): string | null {
  // The state → hint decision is shared with the web client through
  // packages/domain/orderCapabilities; this projection only resolves the
  // semantic id to the app's i18n string.
  const id = resolveNextActionHintId({
    key, role, hasOpenResolution, hasReview, reviewIsAuto, isInTransit, isDelivered,
  });
  return id == null ? null : namespaceT('orders')(`hint.${id}`);
}

export function getNextActionHint(
  status: string,
  role: OrderRole
): string | null {
  const key = normaliseOrderStatus(status);
  return getNextActionHintInternal(
    key, role, false, false, false,
    IN_TRANSIT_STATUSES.has(key),
    key === 'delivered' || key === 'completed',
  );
}

// ─── Canonical order experience projection ───────────────────────────────────
//
// Per P0-3: "Create one domain projection: resolveOrderExperience(...)"
// Screens consume the projection; they do not reinterpret status strings.
// This eliminates the semantic duplication between orderCapabilities.ts
// and OrderDetailScreen.tsx (local status normalization, labels, tones,
// terminal sets, timeline mapping).

export interface OrderExperienceContext {
  status: string;
  role: OrderRole;
  hasOpenResolution: boolean;
  hasReview: boolean;
  hasTracking: boolean;
  fulfilmentSnapshot?: FulfilmentSnapshot | null;
  /** Server-computed ship-by deadline on the order payload (wins over snapshot). */
  shipByDate?: string | null;
  /** Latest pending dispatch extension (server-provided). */
  dispatchExtension?: DispatchExtension | null;
  isSubmitting?: boolean;
  /** Server-provided inspection window deadline (ISO). */
  inspectionDeadlineAt?: string | null;
  /** Server-provided estimated delivery date (ISO). */
  estimatedDeliveryAt?: string | null;
  /** Server-provided escrow release estimate (ISO). */
  estimatedReleaseAt?: string | null;
}

export interface OrderExperience {
  /** Canonical state key (normalised status). */
  stateKey: string;
  /** Human-readable display label. */
  label: string;
  /** Visual tone for badges/indicators. */
  tone: StatusTone;
  /** Whether this is a terminal state. */
  terminal: boolean;
  /** Passive explanation of the current state. */
  explanation: string;
  /** Next action hint for the viewer. */
  nextActionHint: string | null;
  /** Primary action for the viewer. */
  primaryAction: OrderAction | null;
  /** Secondary actions, ordered by relevance. */
  secondaryActions: OrderAction[];
  /** Capabilities (same as resolveCapabilities). */
  capabilities: OrderCapability;
  /** Server-derived inspection deadline (ISO), if available. */
  inspectionDeadlineAt: string | null;
  /** Server-derived estimated delivery (ISO), if available. */
  estimatedDeliveryAt: string | null;
  /** Server-derived escrow release estimate (ISO), if available. */
  estimatedReleaseAt: string | null;
  /** Whether the inspection window is open. */
  inspectionWindowOpen: boolean;
}

function getExplanation(key: string, role: OrderRole): string {
  // The state → explanation decision is shared with the web client through
  // packages/domain/orderCapabilities; this projection only resolves the
  // semantic id to the app's i18n string.
  const id = resolveExplanationId(key, role);
  return id == null ? '' : namespaceT('orders')(`explanation.${id}`);
}

/**
 * The single canonical order experience projection.
 *
 * Every surface that renders order state — Order Detail, My Orders, Chat
 * transaction strip, Seller Hub, notifications — MUST consume this
 * projection. Screens must not independently normalize status strings,
 * compute labels, tones, or terminal sets.
 *
 * Per P0-3: "No route screen may normalize status strings independently."
 */
export function resolveOrderExperience(ctx: OrderExperienceContext): OrderExperience {
  const capabilities = resolveCapabilities(ctx);
  const key = normaliseOrderStatus(ctx.status);
  const terminal = TERMINAL_STATUSES.has(key);
  const inspectionDeadlineAt = ctx.inspectionDeadlineAt ?? null;
  const estimatedDeliveryAt = ctx.estimatedDeliveryAt ?? null;
  const estimatedReleaseAt = ctx.estimatedReleaseAt ?? null;

  // Inspection window is open only after delivery and before the deadline.
  const isDelivered = key === 'delivered' || key === 'completed';
  const inspectionWindowOpen = isDelivered && !ctx.hasReview && (
    inspectionDeadlineAt == null || new Date(inspectionDeadlineAt).getTime() > Date.now()
  );

  return {
    stateKey: key,
    label: capabilities.statusLabel,
    tone: capabilities.statusTone,
    terminal,
    explanation: getExplanation(key, ctx.role),
    nextActionHint: capabilities.nextActionHint,
    primaryAction: capabilities.primaryAction,
    secondaryActions: capabilities.secondaryActions,
    capabilities,
    inspectionDeadlineAt,
    estimatedDeliveryAt,
    estimatedReleaseAt,
    inspectionWindowOpen,
  };
}
