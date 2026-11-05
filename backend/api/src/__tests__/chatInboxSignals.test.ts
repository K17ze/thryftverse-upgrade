/**
 * The inbox badge producer must be a fact, not a decoration.
 *
 * The inbox row can render a reply-direction glyph and a repeat-trade chip, but for
 * rounds it had no server data behind them — the UI existed with no producer. These
 * are the two additions that make the badges real:
 *
 *   1. `lastMessageReplyType` — who wrote the newest visible message. Deliberately a
 *      pure direction fact from the message's own sender columns; it never claims an
 *      'offer' badge, because an active offer in the thread's context does not prove
 *      the last message *was* that offer.
 *   2. `counterparty.priorPurchasesFromSeller` — the buyer-side mirror of the
 *      existing "sold to this buyer before" count. Both are viewer-scoped and are
 *      emitted only when > 0, so a thread that cannot prove repeat trade carries no
 *      label.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const chatSource = readFileSync(path.join(SRC, 'routes', 'chat.ts'), 'utf8');

test('the context carries the buyer-side repeat-trade mirror', () => {
  assert.match(
    chatSource,
    /priorPurchasesFromSeller: number;/,
    'ConversationContextShape.counterparty must declare the buyer-side count',
  );
  // Scoped to the viewer as buyer and the DM counterparty as seller, terminal
  // success states only — the exact mirror of the seller-side rule.
  assert.match(chatSource, /o\.buyer_id = \$1/);
  assert.match(chatSource, /o\.seller_id = cm\.user_id/);
  assert.match(chatSource, /o\.status IN \('delivered', 'completed'\)/);
  assert.match(chatSource, /c\.type = 'dm'/);
});

test('both repeat-trade counts come from one statement each, not per row', () => {
  // Two batched aggregate queries (one per direction), both keyed on the page's
  // conversation ids — never a query inside the row mapper.
  const groupedCounts = chatSource.match(/GROUP BY cm\.conversation_id/g) ?? [];
  assert.ok(groupedCounts.length >= 2, `expected both direction aggregates; saw ${groupedCounts.length}`);
  assert.match(chatSource, /const priorPurchasesByConversation = new Map/);
});

test('the counterparty block is only emitted when trade can be proven', () => {
  assert.match(
    chatSource,
    /if \(priorCompletedOrders > 0 \|\| priorPurchasesFromSeller > 0\) \{\s*context\.counterparty = \{/,
    'an unproven/lapsed history must emit no counterparty block at all',
  );
});

test('reply direction is computed from the last message sender', () => {
  assert.match(chatSource, /last_message_sender_user_id: string \| null;/);
  assert.match(chatSource, /last_message_sender_bot_id: string \| null;/);
  assert.match(chatSource, /lm\.sender_user_id AS last_message_sender_user_id/);
  assert.match(chatSource, /lm\.sender_bot_id AS last_message_sender_bot_id/);

  const block = chatSource.slice(chatSource.indexOf('lastMessageReplyType:'));
  // Order: no visible message → none; bot → ai; viewer → user; anything else → not.
  assert.match(block, /row\.last_message_id\s*\?\s*row\.last_message_sender_bot_id\s*\?\s*'ai_replied'/);
  assert.match(block, /row\.last_message_sender_user_id === actorUserId\s*\?\s*'user_replied'/);
  assert.match(block, /:\s*'not_replied'/);
  assert.match(block, /:\s*'none'/);
});

test('the reply badge never claims an offer from thread context', () => {
  // 'offer' is accepted by the wire/client vocabulary for forward compatibility,
  // but the producer must not emit it: chat rows cannot prove that the newest
  // message is an offer, and a money badge on the wrong row is worse than none.
  const block = chatSource.slice(
    chatSource.indexOf('lastMessageReplyType:'),
    chatSource.indexOf('lastMessageReplyType:') + 900,
  );
  assert.equal(block.includes("'offer'"), false, 'producer must not emit offer');
  assert.match(chatSource, /There is no 'offer' member emitted here/);
});
