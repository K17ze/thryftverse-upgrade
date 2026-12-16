/**
 * chatOutbox — durable local outbox for chat messages.
 *
 * P0.14: The UI promises messages will send after reconnect. This module
 * makes that promise real. When a send fails due to network unavailability,
 * the message is persisted to the local SQLite `mutation_outbox` table with
 * its `clientMessageId`. A drain function flushes pending messages when
 * connectivity returns, using the same idempotent `clientMessageId` so the
 * server deduplicates on retry.
 *
 * Lifecycle:
 *   1. User sends message → optimistic bubble painted with `clientMessageId`
 *   2. HTTP send fails (network error) → the message is enqueued to the
 *      outbox and the bubble enters a pending state that names the truth:
 *      `queued` when NetInfo reports the device offline (the send never
 *      left, or its reply was lost to the dropped link — "waiting for
 *      connection"), `reconciling` when the link was up (the server may or
 *      may not hold the message — "confirming delivery")
 *   3. NetInfo reconnect event → `drainChatOutbox()` fires (also app start,
 *      foreground, and conversation open)
 *   4. Each pending message is sent via the canonical API with its original
 *      `clientMessageId` → server replays or creates, returns server ID
 *   5. On success → outbox row deleted, settlement reported through
 *      `onReconciled` so the local bubble reaches `sent`
 *   6. On terminal refusal (400 scam block / invalid payload, 403 block or
 *      membership loss) → row deleted, settlement reported through
 *      `onRejected` so the local bubble fails visibly — retrying can never
 *      succeed, so backoff would promise an impossible delivery
 *   7. On transient failure → `attempt_count` incremented; the row stays
 *      pending for the next drain
 *   8. When the attempts reach `CHAT_OUTBOX_MAX_ATTEMPTS` the row settles
 *      as `failed` and leaves the pending set — settlement reported through
 *      `onExhausted` so the bubble shows the failure with its retry
 *      affordance instead of promising a delivery no automatic attempt will
 *      ever carry again. Unlike a terminal refusal, a MANUAL retry re-sends
 *      with the same `clientMessageId` and can still succeed.
 *
 * The drain never runs while the device is offline: an offline drain cannot
 * deliver anything, and every attempt it makes would burn an
 * `attempt_count` toward exhaustion for a send the device could not make.
 * It waits for the reconnect trigger instead.
 */
import NetInfo from '@react-native-community/netinfo';
import { getDb, isDbAvailable } from '../storage/db';
import { getAccountScope, isAccountScopeCurrent } from '../lib/accountScope';
type AccountScope = ReturnType<typeof getAccountScope>;
import { sendConversationMessageOnApi } from './chatApi';
import { ApiRequestError } from '../lib/apiClient';
import { useStore } from '../store/useStore';

export interface ChatOutboxEntry {
  seq: number;
  operationId: string;
  conversationId: string;
  clientMessageId: string;
  text: string;
  metadataJson: string | null;
  replyToMessageId: string | null;
  state: string;
  attemptCount: number;
  lastError: string | null;
  createdAt: number;
}

/**
 * Transient failures a chat send tolerates before the outbox entry settles
 * as `failed` and stops being retried automatically. The entry exhausts on
 * the attempt that brings its count to this number — the SQL in
 * `markChatOutboxEntryFailed` and its doc comment state the same threshold,
 * so the retry promise the bubble makes is the one this number keeps.
 */
const CHAT_OUTBOX_MAX_ATTEMPTS = 4;

/**
 * True when NetInfo reports the device disconnected right now. Two chat
 * paths ask it, and they ask opposite questions with the same answer:
 *
 * - the drain — an offline drain cannot deliver anything, so it returns
 *   without touching a row instead of burning `attempt_count` on sends the
 *   device could not make (the reconnect listener re-runs it when the link
 *   returns);
 * - the send-failure classifier in `useConversationMessages` — a send that
 *   failed with the link down is `queued` ("waiting for connection"), not
 *   `reconciling` ("confirming delivery"), because there is nothing to
 *   confirm until the connection returns.
 *
 * `isConnected === null` (unknown) is NOT offline — only a provable
 * disconnect blocks. NetInfo itself rejecting (bare bridge, web/test
 * runtime with no network module) is not offline either: a missing
 * detector must never block a drain that might deliver.
 */
export async function isDeviceOffline(): Promise<boolean> {
  try {
    const state = await NetInfo.fetch();
    return state.isConnected === false;
  } catch {
    return false;
  }
}

/**
 * Enqueue a chat message to the durable outbox. Called when the network
 * send fails and the bubble enters its pending state — `queued` when the
 * device is offline, `reconciling` when the outcome is genuinely unknown.
 * The row is what makes the pending state honest: the drain replays it
 * with the same `clientMessageId` when connectivity returns.
 */
export async function enqueueChatMessage(input: {
  conversationId: string;
  clientMessageId: string;
  text: string;
  metadata?: Record<string, unknown>;
  replyToMessageId?: string;
}): Promise<void> {
  if (!isDbAvailable()) return;
  const scope = getAccountScope();
  const db = await getDb(scope);
  if (!isAccountScopeCurrent(scope)) return;
  db.execute(
    `INSERT OR REPLACE INTO mutation_outbox
       (operation_id, entity_type, entity_id, operation, payload_json, base_rev, state, attempt_count, last_error)
     VALUES (?, 'chat_message', ?, 'send', ?, 0, 'pending', 0, NULL);`,
    input.clientMessageId,
    input.conversationId,
    JSON.stringify({
      conversationId: input.conversationId,
      clientMessageId: input.clientMessageId,
      text: input.text,
      metadata: input.metadata ?? null,
      replyToMessageId: input.replyToMessageId ?? null,
    }),
  );
}

/**
 * Read all pending chat message outbox entries, ordered by seq.
 */
export async function getPendingChatOutbox(scope: AccountScope = getAccountScope()): Promise<ChatOutboxEntry[]> {
  if (!isDbAvailable()) return [];
  const db = await getDb(scope);
  if (!isAccountScopeCurrent(scope)) return [];
  const result = db.execute(
    `SELECT seq, operation_id, entity_id, payload_json, state, attempt_count, last_error
     FROM mutation_outbox
     WHERE entity_type = 'chat_message' AND state IN ('pending', 'conflict')
     ORDER BY seq ASC;`,
  );

  const entries: ChatOutboxEntry[] = [];
  for (let i = 0; i < result.rows.length; i++) {
    const row = result.rows.item(i);
    let payload: { conversationId?: string; clientMessageId?: string; text?: string; metadata?: Record<string, unknown>; replyToMessageId?: string } = {};
    try {
      payload = JSON.parse(String(row.payload_json));
    } catch {
      continue;
    }
    entries.push({
      seq: Number(row.seq),
      operationId: String(row.operation_id),
      conversationId: payload.conversationId ?? String(row.entity_id),
      clientMessageId: payload.clientMessageId ?? String(row.operation_id),
      text: payload.text ?? '',
      metadataJson: payload.metadata ? JSON.stringify(payload.metadata) : null,
      replyToMessageId: payload.replyToMessageId ?? null,
      state: String(row.state),
      attemptCount: Number(row.attempt_count),
      lastError: row.last_error === null ? null : String(row.last_error),
      createdAt: 0,
    });
  }
  return entries;
}

/**
 * Remove an outbox entry after successful send.
 */
export async function removeChatOutboxEntry(operationId: string, scope: AccountScope = getAccountScope()): Promise<void> {
  if (!isDbAvailable()) return;
  const db = await getDb(scope);
  if (!isAccountScopeCurrent(scope)) return;
  db.execute(
    `DELETE FROM mutation_outbox WHERE operation_id = ?;`,
    operationId,
  );
}

/**
 * Mark an outbox entry as failed with an error message and incremented
 * attempt count. The entry exhausts — settles as `failed` and stops being
 * retried automatically — once its attempt count reaches
 * `CHAT_OUTBOX_MAX_ATTEMPTS`.
 *
 * Returns the state the row actually settled into, read back from the row
 * itself: the drain reports exhaustion from the row's real state, never by
 * re-deriving the threshold in a second place that could drift from the SQL.
 * With no database (or a stale account scope) nothing was recorded, so the
 * honest answer is `pending` — no settlement is reported for a row that
 * does not exist.
 */
export async function markChatOutboxEntryFailed(
  operationId: string,
  error: string,
  scope: AccountScope = getAccountScope(),
): Promise<'failed' | 'pending'> {
  if (!isDbAvailable()) return 'pending';
  const db = await getDb(scope);
  if (!isAccountScopeCurrent(scope)) return 'pending';
  // `attempt_count + 1` states the post-increment count explicitly: the
  // entry exhausts when the count THIS failure produces reaches the
  // threshold, not one attempt earlier or later.
  db.execute(
    `UPDATE mutation_outbox
     SET attempt_count = attempt_count + 1,
         last_error = ?,
         state = CASE WHEN attempt_count + 1 >= ${CHAT_OUTBOX_MAX_ATTEMPTS} THEN 'failed' ELSE 'pending' END
     WHERE operation_id = ?;`,
    error,
    operationId,
  );
  const settled = db.execute(
    `SELECT state FROM mutation_outbox WHERE operation_id = ?;`,
    operationId,
  );
  const row = settled.rows.length > 0 ? settled.rows.item(0) : undefined;
  return row !== undefined && String(row.state) === 'failed' ? 'failed' : 'pending';
}

/**
 * Apply a drained send's outcome to the conversation store so the local
 * bubble reaches its honest state without waiting for the next thread
 * sync: 'sent' when the server confirmed (or replayed) the message,
 * 'failed' when the drain met a terminal refusal (400 scam block / invalid
 * payload, 403 recipient block / membership loss) or the entry's transient
 * retries ran out. Matched by `clientMessageId`; a no-op when the row is
 * not in the store — the settlement never fabricates one.
 */
export function settleDrainedChatMessage(
  conversationId: string,
  clientMessageId: string,
  outcome: 'sent' | 'failed',
): void {
  useStore.getState().patchConversationMessage(
    conversationId,
    { clientMessageId },
    { status: outcome },
  );
}

/**
 * Drain the chat outbox — attempt to send all pending messages.
 * Called on NetInfo reconnect, app foreground and conversation open.
 *
 * Uses the original `clientMessageId` for idempotent replay: the server
 * will either return the already-created message (if the original send
 * actually succeeded) or create it now.
 *
 * Outcome honesty (wave 9 R2): a 400 (scam-blocked / invalid payload) and
 * a 403 (recipient block / membership loss) are terminal refusals — the
 * send paths' own assertions say retrying can never succeed. Silently
 * deleting the row would leave the local bubble 'reconciling' forever
 * (400), and backoff retries on an impossible delivery are a promise the
 * server already broke (403). Both stop here and report the settlement
 * through `onRejected` so the caller can fail the bubble visibly.
 *
 * Exhaustion (messages department, outbox-truth wave): when transient
 * failures reach `CHAT_OUTBOX_MAX_ATTEMPTS` the row settles as `failed`
 * and leaves the pending set — no automatic attempt will ever carry it
 * again. The settlement is reported through `onExhausted` so the bubble
 * shows the failure with its retry affordance instead of sitting in
 * 'reconciling' forever. This is NOT a terminal refusal: a manual retry
 * re-sends with the same `clientMessageId` and can still succeed, which
 * is why it settles through its own callback instead of `onRejected`.
 */
export async function drainChatOutbox(
  onReconciled?: (conversationId: string, clientMessageId: string) => void,
  onRejected?: (conversationId: string, clientMessageId: string, reason: 'invalid' | 'forbidden') => void,
  onExhausted?: (conversationId: string, clientMessageId: string, lastError: string) => void,
): Promise<void> {
  const scope = getAccountScope();
  if (!scope.ownerId) return;
  // Connectivity guard: an offline drain cannot deliver anything, and
  // every attempt it makes would burn an `attempt_count` toward
  // exhaustion for a send the device could not make. Wait for the
  // reconnect trigger instead — the rows are durable, nothing is lost.
  if (await isDeviceOffline()) return;
  const entries = await getPendingChatOutbox(scope);
  if (!isAccountScopeCurrent(scope)) return;
  if (entries.length === 0) return;

  for (const entry of entries) {
    if (!isAccountScopeCurrent(scope)) return;
    try {
      const metadata = entry.metadataJson ? JSON.parse(entry.metadataJson) : undefined;
      const meta = metadata ?? {};
      // The backend send route requires top-level `type` and `mediaUri` for
      // image/video/voice messages — they cannot be replayed from metadata
      // alone. Extract them from the durable metadata so the drain call
      // mirrors the original optimistic send shape.
      const options: {
        type?: 'text' | 'image' | 'video' | 'voice';
        mediaUri?: string;
        replyToMessageId?: string;
      } = {};
      if (entry.replyToMessageId) {
        options.replyToMessageId = entry.replyToMessageId;
      }
      const metaType = meta.type;
      if (metaType === 'image' || metaType === 'video' || metaType === 'voice') {
        options.type = metaType;
        if (typeof meta.mediaUri === 'string') {
          options.mediaUri = meta.mediaUri;
        }
      }
      await sendConversationMessageOnApi(
        entry.conversationId,
        entry.text,
        metadata,
        entry.clientMessageId,
        options,
      );
      if (!isAccountScopeCurrent(scope)) return;
      await removeChatOutboxEntry(entry.operationId, scope);
      if (!isAccountScopeCurrent(scope)) return;
      onReconciled?.(entry.conversationId, entry.clientMessageId);
    } catch (error) {
      if (!isAccountScopeCurrent(scope)) return;
      // Terminal refusals — never backoff-retried, never silently dropped.
      // The row stops here and the settlement is reported so the local
      // bubble fails visibly instead of promising an impossible delivery.
      if (error instanceof ApiRequestError && (error.status === 400 || error.status === 403)) {
        await removeChatOutboxEntry(entry.operationId, scope);
        if (!isAccountScopeCurrent(scope)) return;
        onRejected?.(
          entry.conversationId,
          entry.clientMessageId,
          error.status === 400 ? 'invalid' : 'forbidden',
        );
        continue;
      }
      const errorMsg = error instanceof Error ? error.message : String(error);
      const settled = await markChatOutboxEntryFailed(entry.operationId, errorMsg, scope);
      if (!isAccountScopeCurrent(scope)) return;
      // The retries ran out: the row left the pending set, so no automatic
      // attempt will ever carry it again. Report the settlement so the
      // bubble can stop promising a delivery and show the failure with its
      // retry affordance — the retry is the user's, and it re-sends with
      // the same `clientMessageId`.
      if (settled === 'failed') {
        onExhausted?.(entry.conversationId, entry.clientMessageId, errorMsg);
      }
    }
  }
}

let unsubscribeNetInfo: (() => void) | null = null;
let isDraining = false;

/**
 * Subscribe to NetInfo reconnect events and drain the outbox when
 * connectivity returns. Call this once at app startup.
 */
export function initChatOutboxDrain(
  onReconciled?: (conversationId: string, clientMessageId: string) => void,
  onRejected?: (conversationId: string, clientMessageId: string, reason: 'invalid' | 'forbidden') => void,
  onExhausted?: (conversationId: string, clientMessageId: string, lastError: string) => void,
): void {
  if (unsubscribeNetInfo) return;

  unsubscribeNetInfo = NetInfo.addEventListener((state) => {
    if (state.isConnected && !isDraining) {
      isDraining = true;
      drainChatOutbox(onReconciled, onRejected, onExhausted)
        .catch(() => undefined)
        .finally(() => {
          isDraining = false;
        });
    }
  });
}

/**
 * Stop the NetInfo subscription. Call on app teardown.
 */
export function teardownChatOutboxDrain(): void {
  if (unsubscribeNetInfo) {
    unsubscribeNetInfo();
    unsubscribeNetInfo = null;
  }
}
