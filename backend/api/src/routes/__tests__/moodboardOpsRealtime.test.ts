/**
 * Moodboard operations endpoint — realtime emission contract.
 *
 * The op endpoint is the collaboration primitive: every applied op must
 * reach subscribed clients, or collaborators never see editor edits (the
 * defect this wave closed by routing the editor's add/delete/reorder
 * through it). The emission runs inside the request after COMMIT for every
 * op type — one emit site, shared by item.add / item.remove / item.reorder /
 * transform / board ops.
 *
 * Why a source contract instead of an injection: `publishRealtimeEvent` is
 * a module-level import of the realtime bus; the route test harnesses use a
 * fake `pg.Pool` and no WebSocket client is registered, so the emission is
 * unobservable through the DB fake (the existing ops tests exercise the
 * path — the realtime sequence helper's lazy Redis client is why their
 * after() hook exists — but cannot assert it). This scan pins the contract
 * the same way notificationContract.test.ts pins every notification emit
 * site: the emit exists, on the board's topic, with the applied revision,
 * and only after the transaction commits.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'moodboards.ts',
);

const source = fs.readFileSync(SRC, 'utf8');

/** The operations POST handler's source region — from its registration to
 *  the next route registration. The path string is shared with the GET
 *  catch-up route, so the anchor is the `app.post` registration itself. */
function opsHandlerRegion(): string {
  const start = source.search(/app\.post[^;]{0,200}'\/moodboards\/:moodboardId\/operations'/);
  assert.ok(start > 0, 'the operations POST route registration must exist');
  // The next route registration after the handler opens.
  const rest = source.slice(start);
  const nextRoute = rest.search(/\n  app\.(get|post|patch|delete)\b/);
  assert.ok(nextRoute > 0, 'the operations handler region must terminate');
  return rest.slice(0, nextRoute);
}

test('the operations endpoint emits moodboard.operation.applied on the board topic', () => {
  const region = opsHandlerRegion();
  assert.match(
    region,
    /publishRealtimeEvent\(\{[\s\S]*?topic:\s*moodboardTopic\(moodboardId\)[\s\S]*?type:\s*'moodboard\.operation\.applied'/,
    'every applied op must publish on the board topic so collaborators see the edit',
  );
});

test('the emission carries the applied revision, op identity and actor', () => {
  const region = opsHandlerRegion();
  // The payload collaborators reconcile against: the canonical revision,
  // the client operation id (so a client can ignore its own echo), the op
  // type and the actor.
  assert.match(region, /revision:\s*newRevision/);
  assert.match(region, /operationType:\s*op\.type/);
  assert.match(region, /operationId:\s*op\.clientOperationId/);
  assert.match(region, /actorId:\s*actorUserId/);
});

test('the emission runs after the transaction commits — never before', () => {
  const region = opsHandlerRegion();
  const commitIndex = region.lastIndexOf("client.query('COMMIT')");
  const emitIndex = region.indexOf('publishRealtimeEvent');
  assert.ok(commitIndex > 0, 'the handler must commit its transaction');
  assert.ok(emitIndex > commitIndex, 'the emit must follow the COMMIT — an uncommitted op must never be announced');
});
