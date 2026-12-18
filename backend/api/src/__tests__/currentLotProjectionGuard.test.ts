// Current-lot projection write guard — source-scan contract over the
// whole route tree.
//
// `live_shopping_current_lots` is session-keyed (one row per stream,
// PK session_id) but every write on it describes ONE lot. The pin route
// (PUT /streaming/sessions/:sessionId/current-lot) can re-point the row
// at a different listing at any time — including between another
// transaction's locked-lot SELECT and that transaction's projection
// write (the bid path locks live_lots `FOR UPDATE OF l`, which does not
// lock the projection row, and the pin route never touches live_lots).
//
// Contract: every UPDATE against `live_shopping_current_lots` anywhere in
// `src/routes/` must carry a `listing_id = $N` predicate in its WHERE
// clause, binding the target lot's listing. A stale write then no-ops
// exactly the way the buy-now path documents ("Harmless no-op when the
// pin has already moved on (listing_id predicate)") instead of stamping
// one lot's price/count/leader onto another lot's row.
//
// Known inventory (denominator locked below — a third writer must extend
// this contract consciously):
//   - routes/streaming.ts   — the in-stream bid projection write
//   - routes/liveLotEngine.ts — the buy-now hammer projection write
// The pin route's INSERT ... ON CONFLICT (session_id) upsert is exempt by
// construction: it is itself the session-keyed re-pin and sets listing_id
// in the same statement, so it can never write another lot's state.
//
// Sibling writes audited as safe (no projection-table write at all):
//   - settlement / buy-now / extension writes to live_lots are keyed by
//     the authoritative lot id (`WHERE id = $1`)
//   - live_outbid notifications read the in-memory proxy plan, not the
//     projection row
//   - clip egress and lot snapshots write live_lot_snapshots / clip
//     state, never the projection
//
// Uses node:test and a pure source scan (no DB, no route execution).

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROUTES_DIR = path.resolve(__dirname, '../routes');

/** Every SQL statement updating the projection, captured from its TS
 *  source. The SQL lives in a backtick-delimited template literal and
 *  contains no backticks or semicolons, so the capture runs from the
 *  keyword to the closing backtick. */
function projectionUpdatesIn(src: string): string[] {
  const statements: string[] = [];
  const re = /UPDATE\s+live_shopping_current_lots[\s\S]*?`/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(src)) !== null) {
    statements.push(match[0]);
  }
  return statements;
}

test('every route UPDATE of live_shopping_current_lots carries a listing_id predicate', () => {
  const files = readdirSync(ROUTES_DIR).filter((f) => f.endsWith('.ts'));
  const inventory: { file: string; statements: string[] }[] = [];
  for (const file of files) {
    const statements = projectionUpdatesIn(
      readFileSync(path.join(ROUTES_DIR, file), 'utf8'),
    );
    if (statements.length > 0) {
      inventory.push({ file, statements });
    }
  }

  // Denominator lock: exactly two projection UPDATE writers are known.
  // If this fails because a writer was added, the new statement must
  // carry the same listing predicate — and this inventory must name it.
  assert.deepEqual(
    inventory.map((entry) => `${entry.file}:${entry.statements.length}`),
    ['liveLotEngine.ts:1', 'streaming.ts:1'],
    'projection-UPDATE inventory changed — audit the writer and extend this guard',
  );

  for (const { file, statements } of inventory) {
    for (const statement of statements) {
      assert.match(
        statement,
        /WHERE[\s\S]*\blisting_id\s*=\s*\$\d+/,
        `${file}: projection UPDATE must bind the target lot's listing_id ` +
          'in its WHERE clause — the projection row is session-keyed and a ' +
          're-pin can move it between the writer\'s lot lock and this write',
      );
    }
  }
});

test('the pin route remains the session-keyed upsert that sets listing_id itself', () => {
  // The exemption this contract rests on: the only writer allowed to key
  // by session alone is the re-pin upsert, and it rewrites listing_id in
  // the same statement. If that upsert ever loses its listing_id column
  // (or a second session-keyed writer appears as an UPDATE), the guard
  // above stops covering the surface.
  const streamingSrc = readFileSync(
    path.join(ROUTES_DIR, 'streaming.ts'),
    'utf8',
  );
  assert.match(
    streamingSrc,
    /INSERT INTO live_shopping_current_lots\s+[\s\S]*?listing_id[\s\S]*?ON CONFLICT \(session_id\)/,
    'the pin route upsert must set listing_id in the same statement',
  );
});