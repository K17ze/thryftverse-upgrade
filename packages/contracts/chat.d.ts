/**
 * Chat wire contracts — the `/chat/*` conversation and message payloads
 * shared by the mobile app, the web app and the API.
 *
 * Source of truth: backend/api/src/routes/chat.ts —
 *  - GET /chat/conversations (~L1857) emits the inbox list rows.
 *  - GET /chat/conversations/:id/messages (~L2324) emits the keyset-paged
 *    message window plus the slim conversation header.
 *  - `serializeChatMessageRows` (~L752) is the single message serializer —
 *    every message response is built by it.
 *
 * Type-only module: consumers use `import type`.
 */

export type ChatConversationType = 'dm' | 'group';
export type ChatSenderType = 'user' | 'bot' | 'system';

// ── Conversation context ────────────────────────────────────────────────────
// Server-derived transaction context bound to a thread — listing card,
// live offer/order/protection state and the counterparty's seller-scoped
// commerce history. Emitted on conversation rows and the messages-page
// header; null when the thread has no resolvable context.

export interface ChatConversationContext {
  listing?: {
    id: string;
    title: string;
    price: number;
    currency: string;
    imageUrl?: string;
    /** The backend's full listing-status range (routes/chat.ts mapListingStatus):
     *  a draft or a risk-pending listing is a real state a thread can hold. */
    status:
      | 'active'
      | 'sold'
      | 'paused'
      | 'deleted'
      | 'draft'
      | 'risk_pending';
    condition?: string;
    /** The listing's owner — the seat every seller affordance in the thread
     *  is gated on. */
    sellerId?: string;
    /** The owner's published standing, read server-side from the same
     *  published-review rule the shared-listing card uses. A rating of null
     *  means no scored review exists and nothing renders; absent means the
     *  standing was not read. */
    sellerRating?: number | null;
    sellerReviewCount?: number;
  };
  offer?: {
    id: string;
    amount: number;
    currency: string;
    status:
      | 'pending'
      | 'countered'
      | 'accepted'
      | 'rejected'
      | 'expired'
      | 'withdrawn';
    expiresAt: string;
  };
  order?: {
    id: string;
    status:
      | 'pending'
      | 'paid'
      | 'shipped'
      | 'delivered'
      | 'completed'
      | 'cancelled'
      | 'refunded';
    totalAmount: number;
    currency: string;
    createdAt: string;
  };
  protection?: {
    status: 'active' | 'expired' | 'claimed' | 'resolved';
    expiresAt?: string;
  };
  counterparty?: {
    /** Seller-view only: delivered/completed orders where the viewer sold
     *  to this DM counterparty. Server-scoped to seller_id = viewer and
     *  emitted only when > 0 — a buyer or a group thread never carries it. */
    priorCompletedOrders: number;
    /** Buyer-view mirror: delivered/completed orders where the viewer bought
     *  from this counterparty. Also viewer-scoped and emitted only when > 0. */
    priorPurchasesFromSeller?: number;
  };
}

// ── Conversation rows (GET /chat/conversations items[]) ─────────────────────

/** Lightweight member profile joined onto each conversation row — drives
 *  the member mosaic, sender labels and member counts without a per-user
 *  fetch. */
export interface ChatParticipantProfile {
  id: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  emailVerified: boolean;
  identityVerified?: boolean;
}

/** Which side wrote the newest visible message — the inbox row's reply
 *  badge. A pure direction fact, not an interpretation: 'user_replied' when
 *  the viewer wrote it, 'ai_replied' when a bot did, 'not_replied' when the
 *  counterparty wrote it, 'none' when the thread has no visible message.
 *  'offer' is in the vocabulary for forward compatibility but is not
 *  emitted — chat rows cannot prove the last message was an offer. */
export type ChatLastMessageReplyType =
  | 'ai_replied'
  | 'not_replied'
  | 'user_replied'
  | 'offer'
  | 'none';

/** Per-viewer conversation state — `requestStatus` is the DM-request
 *  lifecycle ('pending' threads land in requests), `pinnedRank` is the
 *  authoritative cross-device pin, `markedUnread` is the manual unread
 *  marker. */
export interface ChatConversationPayload {
  id: string;
  type: ChatConversationType;
  title: string | null;
  ownerId: string | null;
  /** Marketplace listing the thread is bound to, when it has one. */
  itemId: string | null;
  description?: string | null;
  avatar?: string | null;
  coverPhoto?: string | null;
  participantIds: string[];
  /** userId → 'owner' | 'admin' | 'member' (group threads). */
  memberRoles?: Record<string, string>;
  participantProfiles?: ChatParticipantProfile[];
  botIds: string[];
  lastMessage: string;
  lastMessageTime: string;
  /** Derived from the authoritative unread count — a NULL last_read_at
   *  means the viewer never opened the thread. */
  unread: boolean;
  /** Server-derived count of messages after the viewer's last_read_at. */
  unreadCount?: number;
  /** Server-derived count of shared media — same visibility predicates as
   *  GET /conversations/:id/media. Only the detail endpoint emits it. */
  mediaCount?: number;
  isMuted?: boolean;
  /** Moderation ladder state vs the DM counterparty — viewer-scoped.
   *  `isRestricted` mirrors `isAuthorRestricted` on DM threads. */
  isBlocked?: boolean;
  isRestricted?: boolean;
  isAuthorMuted?: boolean;
  isAuthorRestricted?: boolean;
  isArchived?: boolean;
  requestStatus?: 'pending' | 'accepted' | 'declined';
  pinnedRank?: number;
  markedUnread?: boolean;
  lastMessageReplyType?: ChatLastMessageReplyType;
  /** Server-derived transaction context (listing/offer/order/protection)
   *  plus seller-scoped counterparty commerce history. */
  context?: ChatConversationContext | null;
}

export interface ChatConversationsResponse {
  ok: true;
  items: ChatConversationPayload[];
}

// ── Message rows (serializeChatMessageRows) ─────────────────────────────────

export interface ChatMessageReaction {
  emoji: string;
  userIds: string[];
}

/** Embedded poll — `chat_polls` joined at serialize time; `voteCounts` is
 *  the per-option tally and `myVotes` the viewer's own option indexes.
 *  Anonymous polls never carry voter identity past this projection — the
 *  realtime broadcast strips it. */
export interface ChatPollPayload {
  id: string;
  question: string;
  options: string[];
  allowMultiple: boolean;
  isAnonymous: boolean;
  closesAt?: string;
  voteCounts: number[];
  myVotes: number[];
}

/** Canonical voice metadata joined from `voice_messages` — the client
 *  renders a real waveform from `waveform.samples` or an honest progress
 *  line when `waveform` is null (never fake bars). */
export interface VoiceMessageReceipt {
  id: string;
  durationMs: number;
  bytes: number;
  container: 'm4a' | 'ogg' | 'webm' | 'mp4';
  codec: 'aac' | 'opus' | 'mp3';
  waveform: {
    samples: number[];
    sampleCount: number;
    algorithmVersion: number;
  } | null;
  moderationState: 'pending' | 'allowed' | 'limited' | 'blocked';
}

export interface VoiceTranscriptionReceipt {
  id: string;
  state:
    | 'queued'
    | 'processing'
    | 'complete'
    | 'failed_retryable'
    | 'failed_final'
    | 'unsupported';
  text: string | null;
  language: string | null;
  rating: 'good' | 'bad' | null;
  failureReason: string | null;
  derived: true;
}

/** One chat_messages row as `serializeChatMessageRows` emits it. Message
 *  flavour (media/offer/listing-share/document/voice/commerce card) lives
 *  in `metadata` — the serializer stamps `voice`, `poll`, `savedBy`,
 *  `scamWarning` and `moderationState` as top-level fields when present. */
export interface ChatMessagePayload {
  id: string;
  senderType: ChatSenderType;
  senderUserId: string | null;
  senderBotId: string | null;
  body: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  clientMessageId?: string;
  replyToMessageId?: string;
  deletedForEveryoneAt?: string;
  editVersion?: number;
  editedAt?: string;
  reactions?: ChatMessageReaction[];
  /** Reader user ids — filtered by read-receipt privacy rules; the viewer
   *  always sees their own receipt (isReadByMe still works). */
  readBy?: string[];
  isReadByMe?: boolean;
  /** Server moderation verdict for the sender's own row. Present only when
   *  the message was held; other participants never receive the row. */
  moderationState?: 'quarantined';
  scamWarning?: boolean;
  /** Save-in-chat shared state — user IDs that currently have the message
   *  saved; present only when non-empty. */
  savedBy?: string[];
  /** ISO timestamp of the first save. */
  savedAt?: string | null;
  /** Canonical voice receipt — present on voice messages. */
  voice?: VoiceMessageReceipt;
  /** Embedded poll — present on poll messages. */
  poll?: ChatPollPayload;
}

/** Slim conversation header emitted on the messages-page response. */
export interface ChatConversationHeader {
  id: string;
  type: ChatConversationType;
  title: string | null;
  ownerId: string | null;
  itemId: string | null;
  context: ChatConversationContext | null;
}

/** GET /chat/conversations/:conversationId/messages — keyset-paged window.
 *  Default returns the NEWEST page (reversed to chronological ASC);
 *  `before` fetches older, `after` newer, `aroundMessageId` a centred
 *  window. Cursors are composite `createdAt|id` strings. */
export interface ChatMessagesPageResponse {
  ok: true;
  conversation: ChatConversationHeader;
  items: ChatMessagePayload[];
  hasMore: boolean;
  oldestCursor: string | null;
  newestCursor: string | null;
}

// ── Group administration ────────────────────────────────────────────────────

export type GroupPermissionScope = 'admins' | 'everyone';

export interface GroupSettings {
  editGroupInfo: GroupPermissionScope;
  sendMessages: GroupPermissionScope;
  addMembers: GroupPermissionScope;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface GroupSettingsCapabilities {
  canManage: boolean;
  canEditGroupInfo: boolean;
  canAddMembers: boolean;
  canSendMessages: boolean;
}

export interface GroupInviteLink {
  id: string;
  inviteLink: string;
  tokenPreview: string;
  createdBy: string;
  ownerId: string;
  expiresAt: string;
  maxUses: number;
  useCount: number;
  isExpired?: boolean;
  isRevoked?: boolean;
}
