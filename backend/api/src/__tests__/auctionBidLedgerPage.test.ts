// GET /auctions/:auctionId/bids — the bid ledger the auction detail's history sheet reads.
//
// The property under test is the continuation itself. It is a SQL predicate, and the deployment this
// suite runs in has no database, so no request can reach it: the only check available is that the
// walk is expressed against the same pair the ordering uses. That is the whole claim a keyset page
// makes — get it wrong and a page silently skips or repeats rows for any lot whose history is longer
// than a page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const indexSource = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.ts'),
  'utf8',
);

function sliceHandler(startMarker: string, endMarker: string): string {
  const start = indexSource.indexOf(startMarker);
  assert.ok(start >= 0, `handler not found: ${startMarker}`);
  const end = indexSource.indexOf(endMarker, start + startMarker.length);
  return indexSource.slice(start, end > start ? end : indexSource.length);
}

test('GET /auctions/:auctionId/bids walks the same pair its ORDER BY sorts by', () => {
  const handler = sliceHandler(
    "app.get('/auctions/:auctionId/bids'",
    "\napp.post('/auctions/:auctionId/bids'",
  );

  // The order the reader sees, and therefore the boundary a page must resume from.
  assert.match(
    handler,
    /ORDER BY ab\.created_at DESC,\s*ab\.id DESC/,
    'the ledger route no longer orders by the pair the cursor is built from',
  );

  // The resume predicate names both halves of that pair. A cursor on the timestamp alone would drop
  // every row sharing the boundary second, which is ordinary for bids placed in the same tick.
  const keyset = handler.match(
    /\(\s*ab\.created_at\s*<\s*\$\$\{(\w+)\}\s*OR\s*\(\s*ab\.created_at\s*=\s*\$\$\{(\w+)\}\s*AND\s*ab\.id\s*<\s*\$\$\{(\w+)\}\s*\)\s*\)/,
  );
  assert.ok(
    keyset,
    'the ledger route has no keyset predicate on (created_at, id), so a second page cannot be correct',
  );

  // The two halves of the boundary must be bound to the same values: the timestamp the page ends at is
  // one value used twice, not two values that could disagree.
  assert.equal(keyset[1], keyset[2], 'the equality half must reuse the same timestamp parameter');
  assert.notEqual(keyset[1], keyset[3], 'the id must be its own parameter, not the timestamp');
  assert.match(
    handler,
    /const tsParam = params\.push\(cursorTs\)[\s\S]{0,120}?const idParam = params\.push\(String\(cursorId\)\)/,
    'the cursor values are not bound as query parameters',
  );

  // Cursor material is read back as the pair it was written from, and a cursor the route cannot read
  // is refused rather than quietly treated as a first page.
  assert.match(handler, /Buffer\.from\(cursor,\s*'base64url'\)/);
  assert.match(handler, /CURSOR_INVALID/);
  assert.match(handler, /reply\.code\(400\)/);
});

test('the ledger route answers whether it continues from a row it fetched and did not return', () => {
  const handler = sliceHandler(
    "app.get('/auctions/:auctionId/bids'",
    "\napp.post('/auctions/:auctionId/bids'",
  );

  // One row past the page. `hasMore` computed from the page length would be a guess about a page that
  // happens to be exactly as long as its limit.
  const overFetch = handler.match(/params\.push\(limit\s*\+\s*1\)/);
  assert.ok(overFetch, 'the ledger route no longer fetches one row beyond its page');
  assert.match(handler, /const hasMore = result\.rows\.length > limit/);
  assert.match(
    handler,
    /const pageRows = hasMore \? result\.rows\.slice\(0,\s*limit\) : result\.rows/,
    'the extra row must not reach the reader',
  );

  // The continuation is emitted only when there is one, and it names the last row the reader received.
  // The timestamp half is `created_at_cursor` — the microsecond-precision text form of the same column.
  // A cursor built from the JS `Date` (`created_at`) truncates to milliseconds and satisfies neither
  // `<` nor `=` against the column, silently returning an empty continuation; the route's own comment
  // documents that boundary. Asserting the Date form here would enforce the bug.
  assert.match(
    handler,
    /nextCursor[\s\S]{0,400}?Buffer\.from\(\s*JSON\.stringify\(\s*\{\s*ts:\s*lastRow\.created_at_cursor,\s*id:\s*String\(lastRow\.id\)/,
    'the cursor is not built from the last row the page returned',
  );
  assert.match(handler, /hasMore,\s*\n\s*nextCursor,/);
});
