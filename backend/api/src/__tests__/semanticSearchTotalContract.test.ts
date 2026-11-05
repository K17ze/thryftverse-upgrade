/**
 * `POST /search/semantic` total honesty.
 *
 * The lexical `GET /search` now reports a real match count with
 * `totalSource: 'postgres_count'`. The semantic route cannot: the vector adapter
 * exposes no match count and the route takes no `offset`, so `total` there is the
 * page length. It used to be emitted bare, which made the two routes look
 * comparable and let a client treat a top-K page size as a corpus total.
 *
 * This guard pins the contract shape in the route body. The route lives inline in
 * `routes/search.ts` and needs a live DB + embedder to exercise, so the test reads
 * the source, the same convention `listingQuantityPatch.test.ts` and
 * `offerFloor.test.ts` use.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const searchSource = readFileSync(path.join(SRC, 'routes', 'search.ts'), 'utf8');

/** The `POST /search/semantic` handler body, from its route registration to the
 *  next top-level `app.` registration. */
function semanticHandlerSource(): string {
  const start = searchSource.indexOf("app.post('/search/semantic'");
  assert.ok(start >= 0, 'POST /search/semantic route must exist');
  const rest = searchSource.slice(start);
  const end = rest.indexOf('\n  app.', 10);
  const raw = end > 0 ? rest.slice(0, end) : rest;
  // Strip line comments before asserting. The handler's own explanation quotes the
  // lexical route's provenance constant, and a source guard that reads comments as
  // code would fail on its own documentation.
  return raw
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, ''))
    .join('\n');
}

test('semantic search labels its total as a page length, not a corpus count', () => {
  const handler = semanticHandlerSource();
  assert.ok(
    /total:\s*visibleResults\.length/.test(handler),
    'total must be the returned page length',
  );
  assert.ok(
    /totalSource:\s*'page_length'/.test(handler),
    "totalSource: 'page_length' must be emitted so clients never read it as a denominator",
  );
  assert.ok(
    !/totalSource:\s*'postgres_count'/.test(handler),
    'the semantic route has no COUNT query and must not claim the lexical route’s provenance',
  );
});

test('semantic search reports hasMore from the same window it fetched', () => {
  const handler = semanticHandlerSource();
  assert.ok(/hasMore:\s*results\.length\s*>=\s*semanticFetchLimit/.test(handler), 'hasMore must be derived from the saturated candidate window');
  // One definition of the window: the fetch and the hasMore denominator share it.
  assert.ok(
    /const semanticFetchLimit = Math\.min\(limit \+ 50, 200\);/.test(handler),
    'the candidate window must be declared once',
  );
  assert.ok(
    /limit:\s*semanticFetchLimit/.test(handler),
    'the fetch must use the declared window',
  );
  const windowUses = (handler.match(/semanticFetchLimit/g) ?? []).length;
  assert.ok(windowUses >= 3, `expected declaration + fetch + hasMore uses, saw ${windowUses}`);
});

test('the lexical route and the semantic route do not share a total claim', () => {
  // Guard the distinction at file level: the lexical handler reports a COUNT
  // provenance, the semantic handler reports a page length. Both strings exist,
  // in their own handlers.
  assert.ok(searchSource.includes("TOTAL_SOURCE = 'postgres_count'"), 'lexical totalSource constant must keep naming the COUNT');
});
