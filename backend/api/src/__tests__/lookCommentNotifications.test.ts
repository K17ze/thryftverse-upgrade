/**
 * Look-comment engagement notifications — POST /looks/:lookId/comments.
 *
 * Comments are two-way (the sheet carries replies and tombstones) and the
 * comment's author was never notified: no look-engagement emitter existed.
 * The LIKES exclusion stays deliberate (notificationViewModels.ts) — this
 * file covers comments only.
 *
 * What the tests pin:
 *   - a root comment notifies the LOOK'S CREATOR as 'look_commented', with
 *     the look as the object (id/title/image in the payload) and the
 *     LookDetail route as the deep link;
 *   - a reply notifies the RESOLVED root thread's author as
 *     'look_comment_replyed' — a reply-to-reply tells the root's author,
 *     not the comment it tapped (the sheet flattens to two levels);
 *   - self-comments notify nobody;
 *   - the idempotency key is windowed per (look, actor): two comments in
 *     the same window carry the SAME key, so the queue collapses the burst
 *     into one row (aggregation at the source, not a second push);
 *   - a notification failure never fails the comment — the 201 stands;
 *   - a harness without a queue implementation persists the comment with
 *     no emit and no crash;
 *   - the event types are registered end-to-end: V2 registry semantics
 *     (social role, per-(look, actor) aggregation key, look objectRef),
 *     the 'followers' push category, and the social filter bucket.
 *
 * Dialect: node:test (scripts/run-unit-tests.mjs classifies by the import).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';

import { registerLookRoutes } from '../routes/looks.js';
import {
  NOTIFICATION_EVENT_REGISTRY,
  NOTIFICATION_FILTER_EVENT_TYPES,
} from '../lib/notificationEventRegistry.js';
import { mapEventToPushCategory } from '../lib/workerHelpers.js';

// ── Harness ──────────────────────────────────────────────────────────────────

type RouteHandler = (request: any, reply: any) => Promise<any>;

function createRouteHarness() {
  const handlers = new Map<string, RouteHandler>();
  const app = {
    get(path: string, handler: RouteHandler) { handlers.set(`GET ${path}`, handler); },
    post(path: string, handler: RouteHandler) { handlers.set(`POST ${path}`, handler); },
    patch(path: string, handler: RouteHandler) { handlers.set(`PATCH ${path}`, handler); },
    delete(path: string, handler: RouteHandler) { handlers.set(`DELETE ${path}`, handler); },
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;
  return { app, handlers };
}

interface CommentRow {
  id: string;
  look_id: string;
  author_id: string;
  body: string;
  parent_id: string | null;
  deleted_at: string | null;
}

interface CommentModel {
  lookId: string;
  creatorId: string;
  lookTitle: string;
  lookImage: string;
  comments: CommentRow[];
}

function createCommentPool(model: CommentModel) {
  const created: CommentRow[] = [];

  const query = async (sql: string, params: unknown[] = []) => {
    const text = sql.replace(/\s+/g, ' ').trim();

    // The shared access gate (getAccessibleLook).
    if (text.includes('FROM looks l LEFT JOIN users u') && text.includes('creator_private')) {
      return {
        rows: [{
          id: model.lookId,
          creator_id: model.creatorId,
          status: 'published',
          visibility: 'public',
          creator_private: false,
          viewer_follows_creator: false,
          title: model.lookTitle,
          media_url: model.lookImage,
        }],
        rowCount: 1,
      };
    }

    // The parent lookup (reply validation) — includes author_id.
    if (text.includes('FROM look_comments WHERE id = $1 AND look_id = $2 LIMIT 1')) {
      const parent = model.comments.find((c) => c.id === params[0] && c.look_id === params[1] && !c.deleted_at);
      return parent
        ? { rows: [{ id: parent.id, parent_id: parent.parent_id, deleted_at: parent.deleted_at, author_id: parent.author_id }], rowCount: 1 }
        : { rows: [], rowCount: 0 };
    }

    // The resolved-root author lookup (flatten path).
    if (text.includes('deleted_at IS NULL LIMIT 1')) {
      const root = model.comments.find((c) => c.id === params[0] && c.look_id === params[1]);
      return root
        ? { rows: [{ author_id: root.author_id }], rowCount: 1 }
        : { rows: [], rowCount: 0 };
    }

    // The insert — a fake pool has no conflicts; record the write.
    if (text.includes('INSERT INTO look_comments')) {
      const [id, lookId, authorId, body, parentId] = params as string[];
      const row: CommentRow = { id, look_id: lookId, author_id: authorId, body, parent_id: parentId, deleted_at: null };
      model.comments.push(row);
      created.push(row);
      return { rows: [], rowCount: 1 };
    }

    // The comment read-back (author identity + verification evidence).
    if (text.includes('author_verified')) {
      const row = model.comments.find((c) => c.id === params[0]);
      return row
        ? {
            rows: [{
              id: row.id,
              author_id: row.author_id,
              parent_id: row.parent_id,
              body: row.body,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              author_username: row.author_id,
              author_avatar: null,
              author_verified: false,
            }],
            rowCount: 1,
          }
        : { rows: [], rowCount: 0 };
    }

    return { rows: [], rowCount: 0 };
  };

  return { pool: { query } as unknown as Pool, created };
}

interface QueueCall {
  userId: string;
  title: string;
  body: string;
  payload?: Record<string, unknown>;
  eventType?: string;
  actorUserId?: string;
  imageUrl?: string;
  route?: Record<string, unknown>;
  idempotencyKey?: string;
}

function createQueueRecorder(behaviour: 'record' | 'throw' = 'record') {
  const calls: QueueCall[] = [];
  const fn = async (input: QueueCall): Promise<string | null> => {
    if (behaviour === 'throw') throw new Error('queue down');
    calls.push(input);
    return `notif_${calls.length}`;
  };
  return { calls, fn };
}

function postComment(opts: {
  model: CommentModel;
  actorId: string;
  queueNotification?: (input: QueueCall) => Promise<string | null>;
  commentId?: string;
  body?: string;
  parentId?: string;
}) {
  const { pool } = createCommentPool(opts.model);
  const { app, handlers } = createRouteHarness();
  registerLookRoutes({
    app,
    db: pool,
    resolveAuthenticatedUserId: () => opts.actorId,
    ...(opts.queueNotification ? { queueNotification: opts.queueNotification } : {}),
  });
  const handler = handlers.get('POST /looks/:lookId/comments')!;
  let statusCode = 0;
  const reply = { code(code: number) { statusCode = code; return reply; } };
  const request = {
    authUser: { userId: opts.actorId },
    params: { lookId: opts.model.lookId },
    body: {
      id: opts.commentId ?? 'cmt_1',
      body: opts.body ?? 'Love this styling',
      ...(opts.parentId ? { parentId: opts.parentId } : {}),
    },
  };
  return { run: () => handler(request, reply), statusCode: () => statusCode };
}

const baseModel = (): CommentModel => ({
  lookId: 'look_n1',
  creatorId: 'creator_a',
  lookTitle: 'Vintage denim study',
  lookImage: 'https://cdn.test/look_n1.jpg',
  comments: [
    { id: 'cmt_root', look_id: 'look_n1', author_id: 'creator_a', body: 'First look!', parent_id: null, deleted_at: null },
  ],
});

// ── The emit contracts ───────────────────────────────────────────────────────

test('a root comment notifies the look creator with the look as object and LookDetail as route', async () => {
  const model = baseModel();
  const queue = createQueueRecorder();
  const req = postComment({ model, actorId: 'viewer_1', queueNotification: queue.fn });
  const res = await req.run();

  assert.equal(res.ok, true);
  assert.equal(req.statusCode(), 201);
  assert.equal(queue.calls.length, 1);
  const call = queue.calls[0]!;
  assert.equal(call.userId, 'creator_a', 'the recipient is the look creator');
  assert.equal(call.eventType, 'look_commented');
  assert.equal(call.actorUserId, 'viewer_1', 'the commenter rides as the actor');
  assert.equal(call.payload?.lookId, 'look_n1');
  assert.equal(call.payload?.lookTitle, 'Vintage denim study');
  assert.equal(call.payload?.lookImage, 'https://cdn.test/look_n1.jpg');
  assert.equal(call.payload?.actorUserId, 'viewer_1', 'the aggregation key names the actor');
  assert.equal(call.payload?.commentId, 'cmt_1');
  assert.equal(call.imageUrl, 'https://cdn.test/look_n1.jpg');
  assert.deepEqual(call.route, { screen: 'LookDetail', params: { lookId: 'look_n1' } });
});

test('a reply notifies the root thread author — a reply-to-reply tells the ROOT, not the tapped comment', async () => {
  const model = baseModel();
  model.comments.push(
    { id: 'cmt_reply', look_id: 'look_n1', author_id: 'commenter_b', body: 'Reply to root', parent_id: 'cmt_root', deleted_at: null },
    { id: 'cmt_reply2', look_id: 'look_n1', author_id: 'commenter_c', body: 'Reply to reply', parent_id: 'cmt_reply', deleted_at: null },
  );
  const queue = createQueueRecorder();
  const res = await postComment({
    model, actorId: 'commenter_c', queueNotification: queue.fn, commentId: 'cmt_new', parentId: 'cmt_reply',
  }).run();

  assert.equal(res.ok, true);
  assert.equal(queue.calls.length, 1);
  const call = queue.calls[0]!;
  assert.equal(call.eventType, 'look_comment_replyed');
  assert.equal(call.userId, 'creator_a', 'the resolved root author is notified, not the reply author');
  assert.equal(call.payload?.parentCommentId, 'cmt_root', 'the flattened root is the thread the reply names');
  assert.ok(call.idempotencyKey?.startsWith('look_reply_'));
});

test('a reply to a root comment names the root and the root author', async () => {
  const model = baseModel();
  model.comments.push(
    { id: 'cmt_by_b', look_id: 'look_n1', author_id: 'commenter_b', body: 'B here', parent_id: null, deleted_at: null },
  );
  const queue = createQueueRecorder();
  await postComment({
    model, actorId: 'viewer_1', queueNotification: queue.fn, commentId: 'cmt_r', parentId: 'cmt_by_b',
  }).run();

  const call = queue.calls[0]!;
  assert.equal(call.eventType, 'look_comment_replyed');
  assert.equal(call.userId, 'commenter_b');
  assert.equal(call.payload?.parentCommentId, 'cmt_by_b');
});

test('a self-comment notifies nobody — the creator commenting on their own look', async () => {
  const model = baseModel();
  const queue = createQueueRecorder();
  const res = await postComment({
    model, actorId: 'creator_a', queueNotification: queue.fn, commentId: 'cmt_self',
  }).run();

  assert.equal(res.ok, true, 'the comment persists');
  assert.equal(queue.calls.length, 0, 'the recipient IS the actor — no notification');
});

test('the idempotency key is windowed per (look, actor): a same-window burst carries one key', async () => {
  const model = baseModel();
  const queue = createQueueRecorder();
  const first = await postComment({
    model, actorId: 'viewer_1', queueNotification: queue.fn, commentId: 'cmt_a', body: 'First',
  }).run();
  const second = await postComment({
    model, actorId: 'viewer_1', queueNotification: queue.fn, commentId: 'cmt_b', body: 'Second',
  }).run();

  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  const keyA = queue.calls[0]!.idempotencyKey!;
  const keyB = queue.calls[1]!.idempotencyKey!;
  assert.equal(keyA, keyB, 'the same (look, actor) window mints one key — the queue collapses the repeat');
  assert.ok(keyA.startsWith('look_comment_look_n1_viewer_1_'), `unexpected key shape: ${keyA}`);
  // The window leg is the 6h index; assert it is the current index (the two
  // calls run milliseconds apart — a boundary crossing would need the test
  // to straddle one, which the adjacent-window tolerance absorbs).
  const windowLeg = Number(keyA.split('_').pop());
  const nowWindow = Math.floor(Date.now() / (6 * 60 * 60 * 1000));
  assert.ok(Math.abs(windowLeg - nowWindow) <= 1, `window leg ${windowLeg} vs ${nowWindow}`);
});

test('a notification failure never fails the comment — the 201 stands', async () => {
  const model = baseModel();
  const queue = createQueueRecorder('throw');
  const req = postComment({ model, actorId: 'viewer_1', queueNotification: queue.fn });
  const res = await req.run();

  assert.equal(res.ok, true);
  assert.equal(req.statusCode(), 201);
  assert.equal(queue.calls.length, 0);
  assert.equal(model.comments.some((c) => c.id === 'cmt_1'), true, 'the comment row persists');
});

test('a harness without a queue implementation persists the comment with no emit', async () => {
  const model = baseModel();
  const req = postComment({ model, actorId: 'viewer_1' });
  const res = await req.run();

  assert.equal(res.ok, true);
  assert.equal(req.statusCode(), 201);
});

// ── The registration contract (the drift gate's subjects) ───────────────────

test('look-comment types are registered end-to-end: semantics, push category, filter bucket', () => {
  for (const type of ['look_commented', 'look_comment_replyed']) {
    const meta = NOTIFICATION_EVENT_REGISTRY[type];
    assert.ok(meta, `${type} must be in the V2 registry`);
    assert.equal(meta.semanticRole, 'social');
    assert.equal(meta.requiresAction, false);

    // The aggregation key names (look, actor) — the burst guard's feed twin.
    const key = meta.aggregationTemplate({ lookId: 'look_9', actorUserId: 'u_9' });
    assert.equal(key, 'look:look_9:actor:u_9');

    // The object is the look.
    const objectRef = meta.objectExtractor({ lookId: 'look_9', lookTitle: 'T', lookImage: 'https://x/i.jpg' });
    assert.equal(objectRef?.type, 'look');
    assert.equal(objectRef?.id, 'look_9');
    assert.equal(objectRef?.label, 'T');

    // Push taxonomy: the people-interaction category, never fail-closed.
    assert.equal(mapEventToPushCategory(type), 'followers');

    // Badge/list parity: the social filter bucket lists the type.
    assert.ok(
      (NOTIFICATION_FILTER_EVENT_TYPES.social as readonly string[]).includes(type),
      `${type} must ride the social filter bucket`,
    );
  }
});