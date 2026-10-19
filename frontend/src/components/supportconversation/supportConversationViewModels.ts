import type {
  SupportConversation,
  SupportMessage,
  SupportMessageCitation,
  MessageAuthorRole,
  ConversationOwnershipState,
  SupportContextKind } from '../../contracts/support';

// ─── Pending message (optimistic local state) ───────────────────────────────
export interface PendingMessage {
  id: string;
  conversationId: string;
  authorId: string | null;
  authorRole: MessageAuthorRole;
  body: string;
  citations: SupportMessageCitation[];
  metadata: Record<string, unknown>;
  createdAt: string;
  status: 'sending' | 'failed';
}

export type DisplayMessage = SupportMessage | PendingMessage;

export function isPending(msg: DisplayMessage): msg is PendingMessage {
  return 'status' in msg;
}

// ─── FlashList item ──────────────────────────────────────────────────────────
export type ListItem =
  | { kind: 'loadMore' }
  | { kind: 'message'; message: DisplayMessage };

/** Minimal translator shape — matches useAppTranslation('support').t. */
export type SupportTranslator = (key: string, options?: Record<string, unknown>) => string;

// ─── Context icon mapping (labels resolve through the support namespace) ──
export const CONTEXT_ICONS: Record<SupportContextKind, string> = {
  general: 'help-circle-outline',
  order: 'bag-handle-outline',
  listing: 'document-text-outline',
  payout: 'card-outline',
  report: 'flag-outline',
  auction: 'trophy-outline',
  coown_asset: 'diamond-outline',
  catalog_import: 'download-outline',
  media_job: 'image-outline' };

const CONTEXT_LABEL_KEYS: Record<SupportContextKind, string> = {
  general: 'context.general',
  order: 'context.order',
  listing: 'context.listing',
  payout: 'context.payout',
  report: 'context.report',
  auction: 'context.auction',
  coown_asset: 'context.coownAsset',
  catalog_import: 'context.catalogImport',
  media_job: 'context.mediaJob' };

// ─── Helpers ─────────────────────────────────────────────────────────────────
export function authorLabel(role: MessageAuthorRole, t: SupportTranslator): string {
  switch (role) {
    case 'customer': return t('actor.customer');
    case 'agent_ai': return t('actor.agentAi');
    case 'agent_human': return t('actor.agentHuman');
    case 'system': return '';
  }
}

export function formatMessageTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function formatContextId(id: string): string {
  return `#${id.slice(-8).toUpperCase()}`;
}

// Header subtitle reflects who actually owns the conversation — never
// claims an AI assistant is answering after a human handoff or closure.
// 'awaiting_customer' is set by human operators awaiting a reply.
export function headerSubtitleFor(
  ownershipState: ConversationOwnershipState,
  t: SupportTranslator,
): string {
  return ownershipState === 'ai_active'
    ? t('conversation.subtitleAi')
    : ownershipState === 'human_queued'
      ? t('conversation.subtitleHumanQueued')
      : ownershipState === 'human_active' || ownershipState === 'awaiting_customer'
        ? t('conversation.subtitleHuman')
        : t('conversation.subtitleResolved');
}

export function stateBannerTextFor(
  ownershipState: ConversationOwnershipState,
  t: SupportTranslator,
): string | null {
  const bannerKey: Record<ConversationOwnershipState, string | null> = {
    ai_active: null,
    human_active: null,
    human_queued: 'conversation.bannerQueued',
    awaiting_customer: 'conversation.bannerAwaiting',
    // Rendered only after the customer has already answered the
    // resolved-confirmation prompt this session — otherwise the 'resolved'
    // branch shows the Yes/No question instead.
    resolved: 'conversation.bannerResolved',
    closed: 'conversation.bannerClosed' };
  const key = bannerKey[ownershipState];
  return key ? t(key) : null;
}

export interface SupportContextBarModel {
  contextKind: SupportContextKind;
  contextId: string | null;
  hasContext: boolean;
  label: string;
  icon: string;
}

export function resolveSupportContext(
  conversation: SupportConversation | null,
  routeContextKind: SupportContextKind | undefined,
  routeContextId: string | undefined,
  t: SupportTranslator,
): SupportContextBarModel {
  const contextKind: SupportContextKind =
    conversation?.contextKind ?? routeContextKind ?? 'general';
  const contextId = conversation?.contextId ?? routeContextId ?? null;
  const hasContext = contextKind !== 'general' && contextId !== null;
  return {
    contextKind,
    contextId,
    hasContext,
    label: t(CONTEXT_LABEL_KEYS[contextKind]),
    icon: CONTEXT_ICONS[contextKind] };
}

export function buildListData(messages: DisplayMessage[], hasMore: boolean): ListItem[] {
  const items: ListItem[] = messages.map(m => ({ kind: 'message' as const, message: m }));
  // Pagination is forward-only (created_at > cursor): a full first page
  // holds the oldest messages, so the continuation row sits at the END
  // and fetches newer messages, not earlier ones.
  if (hasMore) {
    items.push({ kind: 'loadMore' });
  }
  return items;
}

// ── Key extractor ──
export function listKeyExtractor(item: ListItem): string {
  if (item.kind === 'loadMore') return 'loadMore';
  return item.message.id;
}

// ── Item type (for FlashList recycling) ──
export function listItemType(item: ListItem): string {
  if (item.kind === 'loadMore') return 'loadMore';
  return item.message.authorRole;
}
