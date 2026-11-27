/**
 * Read-state contract for manual unread marks. A full read clears the user's
 * explicit mark with the server read cursor; partial viewport reads preserve
 * it until the user has read the whole thread.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const chatSource = readFileSync(path.join(SRC, 'routes', 'chat.ts'), 'utf8');
const readRouteStart = chatSource.indexOf("app.post('/chat/conversations/:conversationId/read'");
const readRouteEnd = chatSource.indexOf("app.post('/chat/conversations/:conversationId/messages/:messageId/read'", readRouteStart);
const readRoute = chatSource.slice(readRouteStart, readRouteEnd);

test('full conversation reads clear the per-user manual unread marker atomically', () => {
  assert.ok(readRouteStart >= 0 && readRouteEnd > readRouteStart, 'conversation read route must be locatable');
  assert.match(readRoute, /const isFullRead = !body\?\.upToMessageId && !body\?\.upToTimestamp/);
  assert.match(readRoute, /WITH advanced AS \([\s\S]*?UPDATE chat_members[\s\S]*?RETURNING conversation_id[\s\S]*?clear_manual_unread AS \(/);
  assert.match(readRoute, /INSERT INTO chat_conversation_user_state[\s\S]*?marked_unread_message_id, updated_at[\s\S]*?FROM advanced\s+WHERE \$4::boolean[\s\S]*?DO UPDATE SET marked_unread_message_id = NULL/);
  assert.match(readRoute, /\[conversationId, actorUserId, cursorCreatedAt \?\? new Date\(\)\.toISOString\(\), isFullRead\]/);
});

test('partial message and timestamp reads do not clear the manual unread marker', () => {
  assert.match(readRoute, /const isFullRead = !body\?\.upToMessageId && !body\?\.upToTimestamp/);
  assert.match(readRoute, /WHERE \$4::boolean[\s\S]*?DO UPDATE SET marked_unread_message_id = NULL/);
  assert.match(readRoute, /upToMessageId: z\.string\(\)\.min\(2\)\.max\(120\)\.optional\(\)/);
  assert.match(readRoute, /upToTimestamp: z\.string\(\)\.min\(2\)\.max\(120\)\.optional\(\)/);
});

test('an unresolved message cursor returns before advancing the read position', () => {
  const rejectedCursor = readRoute.indexOf('if (!cursor) {');
  const write = readRoute.indexOf('WITH advanced AS (');
  assert.ok(rejectedCursor > 0 && rejectedCursor < write);
  assert.match(readRoute.slice(rejectedCursor, write), /reply\.code\(404\);\s*return \{ ok: false/);
});
