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
 *   2. HTTP send fails (network error) → message enters `reconciling` state
 *   3. If still failing after retry → message is enqueued to the outbox
 *   4. NetInfo reconnect event → `drainChatOutbox()` fires
 *   5. Each pending message is sent via the canonical API with its original
 *      `clientMessageId` → server replays or creates, returns server ID
 *   6. On success → outbox row deleted, local message reconciled to `sent`
 *   7. On terminal refusal (400 scam block / invalid payload, 403 block or
 *      membership loss) → row deleted, settlement reported through
 *      `onRejected` so the local bubble fails visibly — retrying can never
 *      succeed, so backoff would promise an impossible delivery
 *   8. On transient failure → exponential backoff, `attempt_count` incremented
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
 * Enqueue a chat message to the durable outbox. Called when the network
 * send fails and the message enters the "reconciling" → "queued" path.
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
 * attempt count. After 5 attempts, the entry is marked as 'failed' and
 * stops being retried automatically.
 */
export async function markChatOutboxEntryFailed(
  operationId: string,
  error: string,
  scope: AccountScope = getAccountScope(),
): Promise<void> {
  if (!isDbAvailable()) return;
  const db = await getDb(scope);
  if (!isAccountScopeCurrent(scope)) return;
  db.execute(
    `UPDATE mutation_outbox
     SET attempt_count = attempt_count + 1,
         last_error = ?,
         state = CASE WHEN attempt_count >= 4 THEN 'failed' ELSE 'pending' END
     WHERE operation_id = ?;`,
    error,
    operationId,
  );
}

/**
 * Apply a drained send's outcome to the conversation store so the local
 * bubble reaches its honest state without waiting for the next thread
 * sync: 'sent' when the server confirmed (or replayed) the message,
 * 'failed' when the drain met a terminal refusal (400 scam block / invalid
 * payload, 403 recipient block / membership loss). Matched by
 * `clientMessageId`; a no-op when the row is not in the store — the
 * settlement never fabricates one.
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
 * Called on NetInfo reconnect and on app foreground.
 *
 * Uses the original `clientMessageId` for idempotent replay: the server
 * will either return the already-created message (if the original send
 * actually succeeded) or create it now.
 *
 * Outcome honesty (wave 9 R2): a 400 (scam-blocked / invalid payload) and
 * a 403 (recipient block / membership loss) are terminal refusals — the
 * send paths' own assertions say retrying can never succeed. Silently
 * deleting the row would leave the local bubble 'reconciling' forever
 * (400), and five backoff retries on an impossible delivery are a promise
 * the server already broke (403). Both stop here and report the settlement
 * through `onRejected` so the caller can fail the bubble visibly.
 */
export async function drainChatOutbox(
  onReconciled?: (conversationId: string, clientMessageId: string) => void,
  onRejected?: (conversationId: string, clientMessageId: string, reason: 'invalid' | 'forbidden') => void,
): Promise<void> {
  const scope = getAccountScope();
  if (!scope.ownerId) return;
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
      await markChatOutboxEntryFailed(entry.operationId, errorMsg, scope);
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
): void {
  if (unsubscribeNetInfo) return;

  unsubscribeNetInfo = NetInfo.addEventListener((state) => {
    if (state.isConnected && !isDraining) {
      isDraining = true;
      drainChatOutbox(onReconciled, onRejected)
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
