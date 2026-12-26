import { fetchJson, ApiRequestError } from '../lib/apiClient';

/**
 * Returns domain client — mirrors backend `routes/returns.ts`.
 *
 * A return case is the authoritative record of a buyer's return/refund
 * request and its resolution state machine. The server is the source of
 * truth: the client renders the fields it receives and never invents
 * labels, windows, or amounts.
 */

/** Mirror of backend SELLER_RESPONSE_WINDOW_HOURS. The authoritative value
 * is always the server-provided `stepInEligibleAt` on the return case —
 * this constant exists for tests and copy that must state the window. */
export const SELLER_RESPONSE_WINDOW_HOURS = 72;

export type ReturnBasis = 'statutory' | 'protection' | 'voluntary';

export type ReturnCaseStatus =
  | 'requested'
  | 'evidence_review'
  | 'approved'
  | 'rejected'
  | 'reverse_shipped'
  | 'received'
  | 'inspected'
  | 'remedy_proposed'
  | 'remedy_accepted'
  | 'refund_confirmed'
  | 'appealed'
  | 'closed';

export type ReturnRemedy =
  | 'full_refund'
  | 'partial_refund'
  | 'replacement'
  | 'repair'
  | 'reject';

/**
 * Why a buyer ended a return they started — a code, with the note kept separate
 * in the request. This mirrors the server's vocabulary
 * (backend src/routes/returns.ts: RETURN_WITHDRAWAL_REASONS) and the shape the
 * reference apps use for the same act: eBay's ReturnCloseRequestParams carries a
 * `close_reason` code plus free-text `comments`, so the counterparty is told
 * why an obligation ended without anyone reading a paragraph.
 *
 * The server validates the code and rejects anything else; this list is the
 * rendering contract for the one form that offers it, so no screen invents its
 * own reason wording and a withdrawal never becomes a free-text shrug.
 */
export const RETURN_WITHDRAWAL_OPTIONS = [
  { code: 'keeping_item', label: 'I’ve decided to keep the item' },
  { code: 'arranged_with_seller', label: 'I’m sorting it out with the seller' },
  { code: 'mistake', label: 'The request was a mistake' },
  { code: 'other', label: 'Something else' },
] as const;

export type ReturnWithdrawalReason = (typeof RETURN_WITHDRAWAL_OPTIONS)[number]['code'];

/**
 * Why a return is being opened, as a code the record can be read back through, with the
 * buyer's own account kept separate in the request.
 *
 * The owner of this vocabulary is the server — RETURN_REQUEST_REASONS in backend
 * src/routes/returns.ts, which validates the code (`z.enum`) before an order row is even
 * locked, and migration 380_return_request_reason_taxonomy.sql, which moved the values this
 * route used to accept out of the column. What the server owns is the code; the wording of
 * each category belongs to the surfaces that show it, which is the split the withdrawal
 * vocabulary above already uses. This list is that wording for this app, and the server
 * re-checks every write.
 *
 * It is also what the two clients of this API already agree on. The merchant dashboard has
 * offered these categories since before this list existed
 * (web/src/lib/data/fixtures-commerce.ts RETURN_REASONS, sent as `reason: input.reasonId`
 * in web/src/lib/hooks/queries.ts) — the mobile app is the surface that was left sending
 * the literal string 'return' for every case, which is why a case could not state its own
 * reason to either party. The labels here match the dashboard's so one case is not named
 * two ways by two clients.
 *
 * The reference composes this as server-supplied selection data, not a client list:
 * `aftersales.rtn.wiremodel.ReturnReasonSelectionModule` carries a single domain field
 * `reasonsSelection: aftersales.common.wiremodel.SelectionComponent` (verified against the
 * shipped base.apk, ev_329a6fdfb40d355902374c3b5d28dc832c75dc0b3b7a8ec9d338ea74d56280f0),
 * composed by `ReturnReasonSelectionModuleTransformer`, and its evidence module keys its
 * guidance off the chosen reason (`PhotoModule.photoInstructionReturnReasons`,
 * `photoRequiredReturnReasons`).
 *
 * 'changed_mind' is the catch-all and the server requires a description with it, so the
 * category cannot become a way of opening a case with nothing said about it.
 *
 * `evidence` mirrors the photographs the server's RETURN_REQUEST_MEDIA_REQUIREMENTS asks for
 * before a claim of that kind can be decided, with this app's instruction for what to put in
 * them. The reference keeps that requirement on the server too: eBay's return evidence module
 * exposes `getMinimumPhotosRequired(): java.lang.Integer` - nullable, so a flow may ask for
 * none - alongside `getPhotoRequiredMessage()` and the reason lists it applies to,
 * `getPhotoRequiredReturnReasons()` and `getPhotoInstructionReturnReasons()`
 * (ev_105b4798c0680bd2fe23bad782d6824b68cb560be405dfa607c80b5a11b1b379). Before this, the
 * app's own screen held the policy in a map beside the form and it said a return needed no
 * photographs while the same screen showed a picker for a complaint about damage: the same
 * claim, asked differently depending on which door it came through. `null` here means the
 * claim does not turn on a photograph, which is what the server's absence of an entry means.
 * It is a mirror of a server list, the same way the labels are, and the guard in
 * __tests__/orderLifecycleContracts.test.ts fails if the two lists drift.
 */
export const RETURN_REQUEST_OPTIONS = [
  { code: 'not_as_described', label: 'Item not as described', guidance: 'Differs from the listing photos or description', evidence: { minimumCount: 1, hintKey: 'orderSupport.evidenceHintDiscrepancy' } },
  { code: 'damaged', label: 'Arrived damaged', guidance: 'Broken or damaged in transit', evidence: { minimumCount: 2, hintKey: 'orderSupport.evidenceHintDamage' } },
  { code: 'wrong_item', label: 'Wrong item sent', guidance: 'A different item arrived', evidence: { minimumCount: 2, hintKey: 'orderSupport.evidenceHintWrongItem' } },
  { code: 'authenticity', label: 'Authenticity concern', guidance: 'The item may not be genuine', evidence: { minimumCount: 2, hintKey: 'orderSupport.evidenceHintAuthenticity' } },
  { code: 'missing_contents', label: 'Missing contents', guidance: 'Something is missing from the parcel', evidence: { minimumCount: 1, hintKey: 'orderSupport.evidenceHintContents' } },
  { code: 'changed_mind', label: 'Other reason', guidance: 'Anything else — tell us what happened', evidence: null },
] as const;

export type ReturnRequestReason = (typeof RETURN_REQUEST_OPTIONS)[number]['code'];

/**
 * The statuses that end a return case. Mirror of the server's
 * RETURN_CASE_CLOSED_STATUSES (backend src/routes/returns.ts), where the decision
 * actually lives; the client cannot import that module, so this is the one place
 * a surface is allowed to restate it.
 *
 * 'rejected' is deliberately absent — a declined return is still appealable, so
 * the server still counts the case as open. Where a surface needs a wider
 * "does this case have an outcome to report" grouping, it extends this set in
 * the open instead of replacing it.
 */
export const RETURN_CASE_CLOSED_STATUSES: ReadonlySet<ReturnCaseStatus> = new Set<ReturnCaseStatus>([
  'closed',
  'refund_confirmed',
]);

/**
 * One attachment on a case's record (backend `return_case_evidence`,
 * 381_return_case_evidence_identity.sql). Each attachment is a row with its own
 * id — that id is what taking it back off is addressed to
 * (DELETE /return-cases/:id/evidence/:evidenceId), so a removal acts on the
 * attachment the reader pointed at rather than restating the list and hoping the
 * first match is the one they meant. `addedAt` is a recorded time for every row
 * the routes wrote; rows backfilled from the array the column used to be carry
 * the case's creation time, attributed and documented in the migration. No surface
 * renders it as a claim today, and none may present it as one.
 */
export interface ReturnCaseEvidenceItem {
  id: string;
  mediaUrl: string;
  addedAt: string;
}

export interface ReturnCase {
  id: string;
  orderId: string;
  buyerId: string;
  sellerId: string;
  basis: ReturnBasis;
  status: ReturnCaseStatus;
  reason: string;
  description: string | null;
  /** The attachments the record holds, ordered as it lists them, each named by the
   *  id its row carries. This replaced a flat `evidenceMediaUrls` array whose
   *  entries had no identity — the reason a removal used to be "restate the whole
   *  list minus one address" and could take the wrong one off when a buyer attached
   *  the same photograph twice. */
  evidence: ReturnCaseEvidenceItem[];
  /** What this case's own reason asks for as evidence, supplied by the server
   *  (RETURN_REQUEST_MEDIA_REQUIREMENTS and evidenceExpectationForReason in backend
   *  src/routes/returns.ts). Null means the reason asks for nothing; absent means this read
   *  predates the field. Either way a surface says nothing about a shortfall - it never
   *  forms its own opinion about what a return should have included (§11). */
  evidenceExpectation?: { minimumCount: number } | null;
  returnWindowDeadline: string | null;
  returnCarrier: string | null;
  returnTrackingNumber: string | null;
  /** Platform/seller-issued return label. Null until one is provided —
   * render only when present, never fabricate. */
  returnLabelUrl: string | null;
  inspectionNotes: string | null;
  inspectionCondition: string | null;
  proposedRemedy: ReturnRemedy | null;
  remedyAmountGbp: number | null;
  /** Buyer's requested refund amount. Null means a full refund request. */
  requestedAmountGbp: number | null;
  /** When the platform step-in becomes available (seller response window
   * elapsed). Null once the seller has responded or the case has moved on. */
  stepInEligibleAt: string | null;
  resolutionNotes: string | null;
  resolvedAt: string | null;
  appealReason: string | null;
  appealedAt: string | null;
  /**
   * Set only when the buyer ended their own request
   * (POST /return-cases/:id/withdraw). The case is a closed case either way —
   * these two fields are what lets a surface say "return withdrawn" instead of
   * "case closed", and what tells a buyer they may open another request while
   * their return window is still open. Absent on a read that did not carry them,
   * which renders nothing rather than a claim about how the case ended.
   */
  withdrawnAt?: string | null;
  withdrawalReason?: ReturnWithdrawalReason | null;
  operatorId: string | null;
  operatorReason: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * The seller's declared absence, resolved by the server from the same
   * predicate that pauses new purchase intent and shifts the seller's dispatch
   * deadlines (backend src/lib/sellerAway.ts), and carried with the case it
   * applies to. Only the order-side case read resolves the counterparty, so
   * null/absent means "not read here" and renders nothing; { active: false }
   * means the seller was read and is not away.
   *
   * It is not a change to the buyer's own timeline: `stepInEligibleAt` above
   * remains the authority for when this case can be escalated, and being away
   * does not extend it.
   */
  sellerAway?: { active: boolean; until: string | null } | null;
  /**
   * The seller's declared return destination (migration 436) — where the buyer
   * sends an approved return. Carried by the order-side case read only, and
   * null/absent means "not read here, or the seller declared none": a surface
   * says nothing about it rather than inventing an address (§11).
   */
  sellerReturnAddress?: SellerReturnAddress | null;
}

/**
 * A seller's declared return address (GET/PUT/DELETE /users/me/return-address).
 * One per seller; the save replaces it. Mirrors backend
 * routes/returns.ts returnAddressBodySchema — the server trims and bounds every
 * field, and the CHECK constraints in migration 436 are the durable floor.
 */
export interface SellerReturnAddress {
  name: string;
  street: string;
  city: string;
  postcode: string;
}

export interface ReturnCaseEvent {
  id: string;
  returnCaseId: string;
  fromStatus: ReturnCaseStatus | null;
  toStatus: ReturnCaseStatus;
  actorId: string;
  actorRole: string;
  reason: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

/**
 * A case read, and the account of itself that the same read carries.
 *
 * Both case reads answer with the case and the record of every transition it has
 * been through — `fetchEvents` and `serializeEvent` in backend src/routes/returns.ts,
 * returned beside the case by GET /orders/:orderId/return-case and
 * GET /return-cases/:id — so the account is part of reading a case, not something a
 * surface asks for afterwards. It is named here so a surface that opens a case for
 * action can take the whole read: a contract that carries only the case is how a
 * record gets discarded at the boundary without anyone deciding to discard it.
 */
export interface ReturnCaseRead {
  returnCase: ReturnCase;
  events: ReturnCaseEvent[];
}

export interface RequestReturnInput {
  /** A category the server recognises, never free text: see RETURN_REQUEST_OPTIONS.
   *  The buyer's own words belong in `description`. */
  reason: ReturnRequestReason;
  description?: string;
  evidenceMediaUrls?: string[];
  /** Partial refund request in GBP. Omit for a full refund request. */
  requestedAmountGbp?: number;
}

interface ReturnRequestResponse {
  ok: true;
  returnCaseId: string;
  status: ReturnCaseStatus;
  basis: ReturnBasis;
  returnWindowDeadline: string;
  requestedAmountGbp: number | null;
  stepInEligibleAt: string | null;
  /** The requirement travels with the case it just opened: the same field every case read
   *  carries, so a surface does not have to fetch the case again to know what it asked for. */
  evidenceExpectation: { minimumCount: number } | null;
}

interface OrderReturnCaseResponse {
  ok: true;
  returnCase: ReturnCase;
  events: ReturnCaseEvent[];
}

interface ReturnCaseListResponse {
  ok: true;
  items: ReturnCaseListItem[];
  total: number;
  /** How many of those cases are still open (not closed, not refunded). */
  openTotal: number;
  /** How many are waiting on the side the request asked as. Null when the
   *  request was not role-scoped — the server declines to guess a side. */
  awaitingViewerCount: number | null;
  /** Answered by the read itself (limit+1 probing), not derived from `total`.
   *  Optional because the field post-dates some deployed builds; an absent
   *  answer is treated as "no further page confirmed", never as "more exists". */
  hasMore?: boolean;
  nextOffset?: number | null;
  limit: number;
  offset: number;
}

/** What a case looks like as a row: the item it was raised against, both
 *  parties, and which side the case is waiting on. Supplied by the list read
 *  only. A null field means the list could not read it — a listing deleted
 *  after the order completed — not that the case has no item. */
export interface ReturnCaseListContext {
  itemTitle: string | null;
  itemImageUrl: string | null;
  /** The paid order total, so a request with no stated amount can still be
   *  priced: a null `requestedAmountGbp` is a request for this figure. Null
   *  only when the list could not read the order the case belongs to. */
  orderTotalGbp: number | null;
  awaiting: 'seller' | 'buyer' | null;
  /** Whether a request for more evidence is standing on this case unanswered. Computed by the
   *  same expression this list ranks and counts on, so a case the header counted as waiting on
   *  the reader and the line the row renders answer one question (backend routes/returns.ts,
   *  returnCaseEvidenceAskOpenSql). It says only that something was asked and not yet given -
   *  what was asked is in the case's own account, which a list of cases does not read. */
  evidenceRequested: boolean;
  buyerUsername: string | null;
  sellerUsername: string | null;
}

export interface ReturnCaseListItem extends ReturnCase {
  listContext: ReturnCaseListContext;
}

interface StepInResponse {
  ok: true;
  returnCaseId: string;
  status: ReturnCaseStatus;
  appealedAt: string;
}

/** Buyer initiates a return. `requestedAmountGbp` bounds a partial refund
 * request to the paid order total; the server validates it again. */
export async function requestReturn(
  orderId: string,
  input: RequestReturnInput,
  idempotencyKey?: string,
): Promise<ReturnRequestResponse> {
  return fetchJson<ReturnRequestResponse>(
    `/orders/${encodeURIComponent(orderId)}/return-request`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: JSON.stringify(input),
    },
  );
}

/** Fetches the active return case for an order. Returns null when the
 * order has no return case (404) so callers can render the no-case state. */
export async function getOrderReturnCase(
  orderId: string,
): Promise<ReturnCaseRead | null> {
  try {
    const payload = await fetchJson<OrderReturnCaseResponse>(
      `/orders/${encodeURIComponent(orderId)}/return-case`,
    );
    return { returnCase: payload.returnCase, events: payload.events };
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

/**
 * One return case by its own id, with the history the server recorded for it.
 *
 * GET /orders/:orderId/return-case answers whichever case the order is currently
 * pointing at, which is not the same question as "this case": an order can hold
 * a settled case and an open one, and a reader who chose a case off their returns
 * list asked about that one. The server answers both reads with the same case
 * shape and the same events, including the seller's declared absence, so a case
 * is explained the same way whichever way it was reached. 404 maps to null — a
 * case that is not there is a state a caller can render, not an error to invent
 * a fallback for.
 */
export async function getReturnCaseById(
  returnCaseId: string,
): Promise<ReturnCaseRead | null> {
  try {
    const payload = await fetchJson<OrderReturnCaseResponse>(
      `/return-cases/${encodeURIComponent(returnCaseId)}`,
    );
    return { returnCase: payload.returnCase, events: payload.events };
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

/**
 * The reader's own return cases, newest first with the ones waiting on them at
 * the top. `role` says which side the reader is asking as: 'buyer' is the
 * returns the reader raised, 'seller' is the returns raised against them, and
 * both are what the server orders and counts relative to. A seller already has
 * their queue in the Seller Hub; this read is what makes a buyer's open returns
 * visible in one place.
 */
export async function listReturnCases(input: {
  role?: 'buyer' | 'seller';
  status?: ReturnCaseStatus;
  limit?: number;
  offset?: number;
} = {}): Promise<{
  items: ReturnCaseListItem[];
  total: number;
  openTotal: number;
  awaitingViewerCount: number | null;
  hasMore: boolean;
  nextOffset: number | null;
}> {
  const params = new URLSearchParams();
  if (input.role) params.set('role', input.role);
  if (input.status) params.set('status', input.status);
  if (input.limit !== undefined) params.set('limit', String(input.limit));
  if (input.offset !== undefined) params.set('offset', String(input.offset));
  const query = params.toString();
  const payload = await fetchJson<ReturnCaseListResponse>(
    `/users/me/return-cases${query ? `?${query}` : ''}`,
  );
  return {
    items: payload.items,
    total: payload.total,
    openTotal: payload.openTotal,
    awaitingViewerCount: payload.awaitingViewerCount ?? null,
    // Fail-closed: a server that does not answer the continuation question is
    // read as "there is nothing more", so no load-more control is offered on a
    // list whose end the server has not actually confirmed.
    hasMore: payload.hasMore ?? false,
    nextOffset: payload.nextOffset ?? null,
  };
}

/** Buyer asks the platform to step in after the seller response window.
 * The server rejects with STEP_IN_NOT_YET_ELIGIBLE until the
 * `stepInEligibleAt` timestamp has passed. */
export async function requestReturnStepIn(
  returnCaseId: string,
  reason?: string,
): Promise<StepInResponse> {
  return fetchJson<StepInResponse>(
    `/return-cases/${encodeURIComponent(returnCaseId)}/step-in`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reason ? { reason } : {}),
    },
  );
}

// ── State-machine transitions ────────────────────────────────────────────
// Each wrapper mirrors one backend route in routes/returns.ts. The server
// validates role + transition legality (409 on an illegal move) — the
// client only renders actions the current status/role permits.

/** The shape both evidence mutations answer with: the attachments the record holds
 *  after the act, each with its row's id, plus the expectation the case's reason
 *  carries. The response answers with the whole record rather than only what this
 *  call carried so a surface can redraw the tiles it just changed — including the
 *  removal control every attachment now has — without re-deriving anything. */
interface ReturnCaseEvidenceMutationResponse {
  ok: true;
  returnCaseId: string;
  status: ReturnCaseStatus;
  evidence: ReturnCaseEvidenceItem[];
  /** What the case's reason asks for, stated by the same read that states it everywhere
   *  else. This is the response a surface has just changed evidence on, so it is the one
   *  where "still short of what this claim needs" can be answered without any client
   *  arithmetic — in both directions: after an addition, and after a removal, which is
   *  exactly when the reader who just took something off is entitled to know what that
   *  leaves the case short of. */
  evidenceExpectation: { minimumCount: number } | null;
}

/** Buyer adds attachments to a case while it is open (requested / evidence_review).
 *  An append must name at least one attachment; a list that would take the case past
 *  what one case holds is refused by the record, not by this client. */
export async function submitReturnEvidence(
  returnCaseId: string,
  evidenceMediaUrls: string[],
): Promise<ReturnCaseEvidenceMutationResponse> {
  return fetchJson(
    `/return-cases/${encodeURIComponent(returnCaseId)}/evidence`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ evidenceMediaUrls }),
    },
  );
}

/**
 * Buyer takes one named attachment back off a case.
 *
 * Addressed by the attachment's id — the whole point of the record giving each one
 * a row (381_return_case_evidence_identity.sql). The case does not move: the
 * removal records itself in the case's account and leaves the state and the
 * seller's response window where they were, and the server answers 404 when no
 * attachment on this case carries that id, 403 to anyone but the buyer, and 409
 * outside the two states evidence can still change in.
 */
export async function removeReturnCaseEvidence(
  returnCaseId: string,
  evidenceId: string,
): Promise<ReturnCaseEvidenceMutationResponse> {
  return fetchJson(
    `/return-cases/${encodeURIComponent(returnCaseId)}/evidence/${encodeURIComponent(evidenceId)}`,
    { method: 'DELETE' },
  );
}

/**
 * The seller asks for more evidence before deciding.
 *
 * The state this lands on is the one the case's own state table already names -
 * 'evidence_review', a return waiting on evidence - which until now could only be reached by
 * the buyer uploading, so the state described a request the application could not make
 * (POST /return-cases/:id/evidence-request in backend src/routes/returns.ts). The note is
 * required by the route and says what the seller needs; it lands in the transition's `reason`,
 * which is the column that holds what a person said, and it is what the case's account quotes
 * back as the seller's. A request at 'evidence_review' leaves the case where it is and records
 * the ask, exactly as a corrected tracking number or an attachment taken back off does.
 */
export async function requestReturnCaseEvidence(
  returnCaseId: string,
  note: string,
): Promise<{
  ok: true;
  returnCaseId: string;
  status: ReturnCaseStatus;
  evidenceRequested: true;
  /** Stated with the ask, from the same authority that states it on every case read: this is
   *  the response the buyer's surface re-reads, and whether the case is still short of what its
   *  reason asks for is part of what the buyer is being asked to answer. */
  evidenceExpectation: { minimumCount: number } | null;
}> {
  return fetchJson(
    `/return-cases/${encodeURIComponent(returnCaseId)}/evidence-request`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    },
  );
}

/** Seller decision on a pending return request — approved moves the case
 *  to 'approved' (awaiting reverse shipment); rejected to 'rejected'
 *  (buyer may then appeal). */
export async function respondToReturnCase(
  returnCaseId: string,
  input: { decision: 'approved' | 'rejected'; reason: string },
): Promise<{ ok: true; returnCaseId: string; status: ReturnCaseStatus; decision: 'approved' | 'rejected' }> {
  return fetchJson(
    `/return-cases/${encodeURIComponent(returnCaseId)}/decision`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

/**
 * What the case's record said the call did.
 *
 * The endpoint is asked for two different acts with the same three fields — put a
 * parcel into the network, or restate one that is already in it — and the server
 * decides which one it received (routes/returns.ts decideReverseShipment), including
 * the case where what was asked for is what is already recorded. 'unchanged' is
 * reported rather than folded into 'record' because a caller that said "added" for
 * all three would claim a change that did not happen (§11).
 */
export type ReverseShipmentDecision = 'record' | 'correct' | 'unchanged';

/** Seller provides return shipping details — carrier + tracking, and
 *  optionally a hosted return label URL. Moves the case to
 *  'reverse_shipped', or restates the parcel on a case that is already there;
 *  `decision` says which of the two the record took it to be. */
export async function provideReturnShipment(
  returnCaseId: string,
  input: { carrier: string; trackingNumber: string; labelUrl?: string },
): Promise<{
  ok: true;
  decision: ReverseShipmentDecision;
  returnCaseId: string;
  status: ReturnCaseStatus;
  returnCarrier: string;
  returnTrackingNumber: string;
}> {
  return fetchJson(
    `/return-cases/${encodeURIComponent(returnCaseId)}/reverse-shipment`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

/** Seller confirms the returned item has arrived. */
export async function confirmReturnReceipt(
  returnCaseId: string,
): Promise<{ ok: true; returnCaseId: string; status: ReturnCaseStatus }> {
  return fetchJson(
    `/return-cases/${encodeURIComponent(returnCaseId)}/receipt`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  );
}

/** Seller records the inspection outcome (notes + condition) before
 *  proposing a remedy. */
export async function recordReturnInspection(
  returnCaseId: string,
  input: { notes: string; condition: string },
): Promise<{ ok: true; returnCaseId: string; status: ReturnCaseStatus }> {
  return fetchJson(
    `/return-cases/${encodeURIComponent(returnCaseId)}/inspection`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

/** Seller proposes a remedy after inspection. `amountGbp` is required for
 *  'partial_refund' and must not be sent for any other remedy — the server
 *  rejects a non-partial remedy that carries an explicit amount. */
export async function proposeReturnRemedy(
  returnCaseId: string,
  input: { remedy: ReturnRemedy; amountGbp?: number; notes?: string },
): Promise<{ ok: true; returnCaseId: string; status: ReturnCaseStatus }> {
  return fetchJson(
    `/return-cases/${encodeURIComponent(returnCaseId)}/remedy`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

/** Buyer accepts the proposed remedy — moves to 'remedy_accepted' while
 *  the refund/replacement executes. */
export async function acceptReturnRemedy(
  returnCaseId: string,
): Promise<{ ok: true; returnCaseId: string; status: ReturnCaseStatus }> {
  return fetchJson(
    `/return-cases/${encodeURIComponent(returnCaseId)}/remedy/accept`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  );
}

/** Buyer rejects the proposed remedy — escalates the case to 'appealed'
 *  for platform review. */
export async function rejectReturnRemedy(
  returnCaseId: string,
  reason: string,
): Promise<{ ok: true; returnCaseId: string; status: ReturnCaseStatus }> {
  return fetchJson(
    `/return-cases/${encodeURIComponent(returnCaseId)}/remedy/reject`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    },
  );
}

/** Buyer appeals a rejected return — moves the case to 'appealed' for
 *  platform review. */
export async function appealReturnCase(
  returnCaseId: string,
  reason: string,
): Promise<{ ok: true; returnCaseId: string; status: ReturnCaseStatus }> {
  return fetchJson(
    `/return-cases/${encodeURIComponent(returnCaseId)}/appeal`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    },
  );
}

/**
 * Buyer withdraws a return they opened (POST /return-cases/:id/withdraw). The
 * case becomes a closed case and the seller is told their obligation ended.
 *
 * The server accepts this only while the item is still with the buyer —
 * 'requested', 'evidence_review' or 'approved' — and answers 409 with its own
 * reason once the item is on its way back, so the caller must surface the
 * server's wording rather than assume the move was legal.
 */
export async function withdrawReturnCase(
  returnCaseId: string,
  reason: ReturnWithdrawalReason,
  note?: string,
): Promise<{
  ok: true;
  returnCaseId: string;
  status: ReturnCaseStatus;
  withdrawnAt: string;
  withdrawalReason: ReturnWithdrawalReason;
}> {
  return fetchJson(
    `/return-cases/${encodeURIComponent(returnCaseId)}/withdraw`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason, note: note?.trim() || undefined }),
    },
  );
}

// ── Seller return address (migration 436) ─────────────────────────────────
// The seller's declared return destination. Owner-scoped reads/writes; the
// buyer sees one only through the order-side case read
// (ReturnCase.sellerReturnAddress). `address: null` is the honest undeclared
// state — callers render nothing, never a fabricated destination.

/** GET /users/me/return-address — the signed-in seller's declared address, or null. */
export async function getMyReturnAddress(): Promise<{
  ok: true;
  address: SellerReturnAddress | null;
}> {
  return fetchJson('/users/me/return-address');
}

/** PUT /users/me/return-address — declare or replace the address (upsert). */
export async function saveMyReturnAddress(
  address: SellerReturnAddress,
): Promise<{ ok: true; address: SellerReturnAddress }> {
  return fetchJson('/users/me/return-address', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(address),
  });
}

/** DELETE /users/me/return-address — remove the declaration. */
export async function deleteMyReturnAddress(): Promise<{ ok: true; removed: boolean }> {
  return fetchJson('/users/me/return-address', { method: 'DELETE' });
}
