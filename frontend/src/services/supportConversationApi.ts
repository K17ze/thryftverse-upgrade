import { fetchJson } from '../lib/apiClient';
import type {
  SupportConversation,
  SupportMessage,
  SupportCase,
  SupportCaseEvent,
  SupportKnowledgeSearchResult,
  SupportArticle,
  SupportArticleVersion,
  SupportActionProposal,
  SupportHandoff,
  SupportFeedback,
  SupportEntryContext,
  SupportContextKind,
} from '../contracts/support';

// ============================================================================
// RESPONSE SHAPES
// ============================================================================

interface SupportBootstrapResponse {
  ok: true;
  context: Record<string, unknown> | null;
  recentConversations: SupportConversation[];
  recentCases: SupportCase[];
}

interface CreateSupportConversationResponse {
  ok: true;
  conversation: SupportConversation;
}

interface GetSupportConversationResponse {
  ok: true;
  conversation: SupportConversation;
}

interface ListSupportMessagesResponse {
  ok: true;
  messages: SupportMessage[];
}

interface SendSupportMessageResponse {
  ok: true;
  message: SupportMessage;
}

interface RequestSupportHandoffResponse {
  ok: true;
  handoff: SupportHandoff;
}

interface ConfirmSupportResolutionResponse {
  ok: true;
  conversation: SupportConversation;
}

interface SubmitSupportFeedbackResponse {
  ok: true;
  feedback: SupportFeedback;
}

interface ListSupportCasesResponse {
  ok: true;
  cases: SupportCase[];
}

interface GetSupportCaseResponse {
  ok: true;
  case: SupportCase;
  events: SupportCaseEvent[];
}

interface SendSupportCaseMessageResponse {
  ok: true;
  event: SupportCaseEvent;
}

interface AppealSupportCaseResponse {
  ok: true;
  event: SupportCaseEvent;
}

interface AcceptCaseResolutionResponse {
  ok: true;
  caseId: string;
  status: string;
}

interface GetSupportActionResponse {
  ok: true;
  action: SupportActionProposal;
}

interface ListSupportConversationActionsResponse {
  ok: true;
  actions: SupportActionProposal[];
}

interface ConfirmSupportActionResponse {
  ok: true;
}

interface RejectSupportActionResponse {
  ok: true;
}

interface SearchSupportKnowledgeResponse {
  ok: true;
  results: SupportKnowledgeSearchResult[];
}

interface GetSupportArticleResponse {
  ok: true;
  article: SupportArticle;
  version: SupportArticleVersion;
}

// ============================================================================
// BOOTSTRAP
// ============================================================================

export async function getSupportBootstrap(
  contextType?: SupportContextKind,
  contextId?: string
): Promise<{
  context: Record<string, unknown> | null;
  recentConversations: SupportConversation[];
  recentCases: SupportCase[];
}> {
  const params: string[] = [];
  if (contextType) params.push(`contextType=${encodeURIComponent(contextType)}`);
  if (contextId) params.push(`contextId=${encodeURIComponent(contextId)}`);
  const query = params.length > 0 ? `?${params.join('&')}` : '';
  const res = await fetchJson<SupportBootstrapResponse>(`/support/bootstrap${query}`);
  return {
    context: res.context,
    recentConversations: res.recentConversations,
    recentCases: res.recentCases,
  };
}

// ============================================================================
// CONVERSATIONS
// ============================================================================

/**
 * Maps a SupportEntryContext onto the wire shape the route expects:
 * `{ contextKind, contextId? }` — the discriminated-union id field
 * (orderId, listingId, …) collapses into a single contextId. The route
 * rejects non-general kinds without a contextId, so callers must supply
 * one; this returns the pair verbatim and lets the route enforce it.
 */
function toConversationWireContext(
  context: SupportEntryContext
): { contextKind: SupportContextKind; contextId?: string } {
  switch (context.kind) {
    case 'general':
      return { contextKind: 'general' };
    case 'order':
      return { contextKind: 'order', contextId: context.orderId };
    case 'listing':
      return { contextKind: 'listing', contextId: context.listingId };
    case 'payout':
      return { contextKind: 'payout', contextId: context.payoutId };
    case 'report':
      return { contextKind: 'report', contextId: context.reportId };
    case 'auction':
      return { contextKind: 'auction', contextId: context.auctionId };
    case 'coown_asset':
      return { contextKind: 'coown_asset', contextId: context.assetId };
    case 'catalog_import':
      return { contextKind: 'catalog_import', contextId: context.importJobId };
    case 'media_job':
      return { contextKind: 'media_job', contextId: context.mediaJobId };
    default:
      return { contextKind: 'general' };
  }
}

export async function createSupportConversation(
  context: SupportEntryContext,
  locale?: string
): Promise<SupportConversation> {
  const { contextKind, contextId } = toConversationWireContext(context);
  const res = await fetchJson<CreateSupportConversationResponse>('/support/conversations', {
    method: 'POST',
    body: JSON.stringify({ contextKind, contextId, locale }),
  });
  return res.conversation;
}

export async function getSupportConversation(id: string): Promise<SupportConversation> {
  const res = await fetchJson<GetSupportConversationResponse>(
    `/support/conversations/${encodeURIComponent(id)}`
  );
  return res.conversation;
}

/**
 * Pages messages oldest→newest (ASC). The route returns `{ messages }`
 * with no cursor envelope, so the next cursor is the createdAt of the
 * last message of a full page — `null` once a short page arrives.
 */
export async function listSupportMessages(
  conversationId: string,
  limit?: number,
  cursor?: string | null
): Promise<{ items: SupportMessage[]; nextCursor: string | null }> {
  const params: string[] = [];
  if (limit !== undefined) params.push(`limit=${limit}`);
  if (cursor) params.push(`cursor=${encodeURIComponent(cursor)}`);
  const query = params.length > 0 ? `?${params.join('&')}` : '';
  const res = await fetchJson<ListSupportMessagesResponse>(
    `/support/conversations/${encodeURIComponent(conversationId)}/messages${query}`
  );
  const items = res.messages;
  const last = items[items.length - 1];
  const nextCursor =
    limit !== undefined && items.length === limit && last
      ? `sm1|${last.createdAt}|${last.id}`
      : null;
  return { items, nextCursor };
}

export async function sendSupportMessage(
  conversationId: string,
  body: string,
  attachments?: string[]
): Promise<SupportMessage> {
  const res = await fetchJson<SendSupportMessageResponse>(
    `/support/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({ body, attachments }),
    }
  );
  return res.message;
}

export async function requestSupportHandoff(
  conversationId: string,
  reason?: string
): Promise<SupportHandoff> {
  const res = await fetchJson<RequestSupportHandoffResponse>(
    `/support/conversations/${encodeURIComponent(conversationId)}/handoff`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }
  );
  return res.handoff;
}

export async function confirmSupportResolution(
  conversationId: string,
  resolved: boolean
): Promise<SupportConversation> {
  const res = await fetchJson<ConfirmSupportResolutionResponse>(
    `/support/conversations/${encodeURIComponent(conversationId)}/resolution`,
    {
      method: 'POST',
      body: JSON.stringify({ resolved }),
    }
  );
  return res.conversation;
}

export async function submitSupportFeedback(
  conversationId: string,
  rating: 'helpful' | 'unhelpful',
  reason?: string,
  messageId?: string
): Promise<SupportFeedback> {
  const res = await fetchJson<SubmitSupportFeedbackResponse>(
    `/support/conversations/${encodeURIComponent(conversationId)}/feedback`,
    {
      method: 'POST',
      body: JSON.stringify({ rating, reason, messageId }),
    }
  );
  return res.feedback;
}

// ============================================================================
// CASES
// ============================================================================

/**
 * Pages cases newest→oldest (DESC). The route returns `{ cases }` with no
 * cursor envelope, so the next cursor is the createdAt of the last case
 * of a full page — `null` once a short page arrives.
 */
export async function listSupportCases(
  limit?: number,
  cursor?: string | null
): Promise<{ items: SupportCase[]; nextCursor: string | null }> {
  const params: string[] = [];
  if (limit !== undefined) params.push(`limit=${limit}`);
  if (cursor) params.push(`cursor=${encodeURIComponent(cursor)}`);
  const query = params.length > 0 ? `?${params.join('&')}` : '';
  const res = await fetchJson<ListSupportCasesResponse>(`/support/cases${query}`);
  const items = res.cases;
  const nextCursor =
    limit !== undefined && items.length === limit && items.length > 0
      ? items[items.length - 1].createdAt
      : null;
  return { items, nextCursor };
}

export async function getSupportCase(
  id: string
): Promise<{ case: SupportCase; events: SupportCaseEvent[] }> {
  const res = await fetchJson<GetSupportCaseResponse>(`/support/cases/${encodeURIComponent(id)}`);
  return { case: res.case, events: res.events };
}

export async function sendSupportCaseMessage(
  caseId: string,
  body: string
): Promise<SupportCaseEvent> {
  const res = await fetchJson<SendSupportCaseMessageResponse>(
    `/support/cases/${encodeURIComponent(caseId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({ body }),
    }
  );
  return res.event;
}

export async function appealSupportCase(
  caseId: string,
  reason: string
): Promise<SupportCaseEvent> {
  const res = await fetchJson<AppealSupportCaseResponse>(
    `/support/cases/${encodeURIComponent(caseId)}/appeal`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }
  );
  return res.event;
}

/**
 * POST /support/cases/:id/accept-resolution — owner-scoped; valid only
 * while operationalState === 'resolved'. Responds { ok, caseId,
 * status: 'closed' }; a 409 CASE_CLOSED means the case already closed
 * (converge locally), CASE_NOT_RESOLVED means the decision is no longer
 * open to acceptance — refetch rather than write a fake closed state.
 */
export async function acceptCaseResolution(
  caseId: string
): Promise<{ caseId: string; status: string }> {
  const res = await fetchJson<AcceptCaseResolutionResponse>(
    `/support/cases/${encodeURIComponent(caseId)}/accept-resolution`,
    {
      method: 'POST',
    }
  );
  return { caseId: res.caseId, status: res.status };
}

// ============================================================================
// ACTIONS
// ============================================================================

export async function getSupportAction(id: string): Promise<SupportActionProposal> {
  const res = await fetchJson<GetSupportActionResponse>(`/support/actions/${encodeURIComponent(id)}`);
  return res.action;
}

export async function fetchSupportConversationActions(id: string): Promise<SupportActionProposal[]> {
  const res = await fetchJson<ListSupportConversationActionsResponse>(
    `/support/conversations/${encodeURIComponent(id)}/actions`
  );
  return res.actions;
}

export async function confirmSupportAction(id: string): Promise<void> {
  await fetchJson<ConfirmSupportActionResponse>(
    `/support/actions/${encodeURIComponent(id)}/confirm`,
    {
      method: 'POST',
    }
  );
}

export async function rejectSupportAction(id: string): Promise<void> {
  await fetchJson<RejectSupportActionResponse>(
    `/support/actions/${encodeURIComponent(id)}/reject`,
    {
      method: 'POST',
    }
  );
}

// ============================================================================
// KNOWLEDGE BASE
// ============================================================================

export async function searchSupportKnowledge(
  query: string,
  limit?: number
): Promise<SupportKnowledgeSearchResult[]> {
  const params: string[] = [`q=${encodeURIComponent(query)}`];
  if (limit !== undefined) params.push(`limit=${limit}`);
  const res = await fetchJson<SearchSupportKnowledgeResponse>(
    `/support/knowledge/search?${params.join('&')}`
  );
  return res.results;
}

export async function getSupportArticle(
  slug: string
): Promise<{ article: SupportArticle; version: SupportArticleVersion }> {
  const res = await fetchJson<GetSupportArticleResponse>(
    `/support/knowledge/articles/${encodeURIComponent(slug)}`
  );
  return { article: res.article, version: res.version };
}
