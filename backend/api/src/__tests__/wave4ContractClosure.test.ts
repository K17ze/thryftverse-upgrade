/**
 * wave4ContractClosure — regression coverage for the backend contract gaps
 * the wave-4 frontend pass flagged:
 *
 *  1. GET /chat/conversations/:id/media paginates for real — a `before`
 *     keyset cursor (composite `createdAt|id` like /messages, or a bare
 *     media/message id) plus `hasMore`/`nextCursor` in the response, so
 *     galleries with >200 media items can page.
 *  2. GET /chat/conversations/:id emits `mediaCount` — a COUNT subquery
 *     under the same visibility predicate the media endpoint filters with,
 *     so the info screen's count is server truth.
 *  3. POST /wallet/convert-1ze-to-fiat emits quote-lock honesty fields on
 *     the conversion payload — rateSource, observedAt, expiresAt and
 *     validForSeconds, riding the same withdrawal-quote TTL the sibling
 *     redeem path uses — identical on preview and execution.
 *  4. toProfilePayload emits the stored locale/currency/region so
 *     GET /users/me can hydrate i18n — PATCH /users/me/locale was a
 *     write-only trap before this.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, "..");
const repoSrc = (rel: string) =>
  readFileSync(path.join(srcRoot, rel), "utf8").replace(/\s+/g, " ");

const index = repoSrc("index.ts");
const chat = repoSrc("routes/chat.ts");
const users = repoSrc("routes/users.ts");

/** GET /chat/conversations/:conversationId/media handler body. */
const mediaSection = chat.slice(
  chat.indexOf("app.get('/chat/conversations/:conversationId/media'"),
  chat.indexOf("app.get('/chat/conversations/:conversationId/messages'"),
);
assert.ok(mediaSection.length > 0, "conversation media section must be locatable");

/** GET /chat/conversations/:conversationId handler body. */
const conversationSection = chat.slice(
  chat.indexOf("app.get('/chat/conversations/:conversationId',"),
  chat.indexOf("app.get('/chat/conversations/:conversationId/presence'"),
);
assert.ok(conversationSection.length > 0, "conversation detail section must be locatable");

/** POST /wallet/convert-1ze-to-fiat handler body. */
const convertSection = index.slice(
  index.indexOf("app.post('/wallet/convert-1ze-to-fiat'"),
  index.indexOf("app.post('/wallet/buy-1ze'"),
);
assert.ok(convertSection.length > 0, "convert-1ze-to-fiat section must be locatable");

/** GET /wallet/1ze/:userId/conversions/lookup-by-key/:idempotencyKey. */
const convertLookupSection = index.slice(
  index.indexOf("app.get('/wallet/1ze/:userId/conversions/lookup-by-key/:idempotencyKey'"),
  index.indexOf("app.post('/wallet/buy-1ze'"),
);
assert.ok(convertLookupSection.length > 0, "conversion lookup section must be locatable");

// ── 1. Media keyset pagination ───────────────────────────────────────────────

test("media endpoint accepts a `before` cursor param", () => {
  assert.ok(
    mediaSection.includes("before: z.string()"),
    "the query schema must accept `before`",
  );
});

test("media endpoint applies the (created_at, id) keyset like /messages", () => {
  assert.ok(
    mediaSection.includes("AND (m.created_at, m.id) < ($2, $3)"),
    "the media query must keyset on (created_at, id) so same-timestamp " +
      "items are never skipped at a page boundary",
  );
  assert.ok(
    mediaSection.includes("ORDER BY m.created_at DESC, m.id DESC"),
    "the media query must keep its newest-first ordering",
  );
});

test("media endpoint resolves a bare media/message id to its keyset", () => {
  assert.ok(
    mediaSection.includes("SELECT created_at::text FROM chat_messages")
      && mediaSection.includes("WHERE id = $1 AND conversation_id = $2"),
    "a bare `before` id must be resolved inside this conversation — " +
      "an id from another conversation must never leak a position",
  );
  // A dead cursor returns an honest empty page rather than silently
  // re-serving page one (which would loop a pager forever).
  assert.ok(
    mediaSection.includes("{ ok: true, items: [], hasMore: false, nextCursor: null }"),
    "an unresolvable `before` must return an empty terminal page",
  );
});

test("media endpoint probes hasMore and returns a nextCursor", () => {
  assert.ok(
    mediaSection.includes("limit + 1"),
    "the query must fetch limit + 1 to answer hasMore without a COUNT",
  );
  assert.ok(
    mediaSection.includes("result.rows.slice(0, limit)"),
    "the probe row must never be serialized into the page",
  );
  assert.ok(
    mediaSection.includes("`${lastRow.created_at}|${lastRow.id}`"),
    "nextCursor must be the composite keyset the `before` param parses",
  );
  assert.ok(
    mediaSection.includes("{ ok: true, items, hasMore, nextCursor }"),
    "the response must carry hasMore + nextCursor",
  );
});

// ── 2. mediaCount on the conversation payload ────────────────────────────────

test("conversation detail counts media with the gallery's visibility predicate", () => {
  assert.ok(
    conversationSection.includes("SELECT COUNT(*)::text") &&
      conversationSection.includes("AS media_count"),
    "the conversation query must project media_count",
  );
  // The count must apply the exact predicate GET .../media filters with —
  // a bare COUNT(*) would report media the viewer can never open.
  for (const predicate of [
    "m.deleted_for_everyone_at IS NULL",
    "m.moderation_state <> 'denied'",
    "chat_message_deletions cmd",
    "m.metadata ? 'mediaUri'",
  ]) {
    assert.ok(
      conversationSection.includes(predicate),
      `media_count must honor ${predicate}`,
    );
  }
  assert.ok(
    conversationSection.includes("mediaCount: Number(conversation.media_count ?? 0)"),
    "the conversation payload must emit mediaCount",
  );
});

// ── 3. Convert quote-lock honesty ────────────────────────────────────────────

test("convert quote rides the withdrawal-quote TTL", () => {
  assert.ok(
    convertSection.includes("config.onezeWithdrawalQuoteTtlSeconds"),
    "convert is a redeem path — its quote expiry must mirror the " +
      "withdrawal quote TTL rather than inventing a third clock",
  );
  assert.ok(
    convertSection.includes("Date.parse(conversionQuote.observedAt)"),
    "expiresAt must be anchored to the rate's observation time",
  );
});

test("convert emits observedAt/expiresAt on both preview and execution", () => {
  const emitted = (section: string) =>
    section.includes("rateSource: conversionQuote.fxRateSource") &&
    section.includes("observedAt: conversionQuote.observedAt") &&
    section.includes("expiresAt: quoteExpiresAt") &&
    section.includes("validForSeconds: quoteValidForSeconds");

  const previewIdx = convertSection.indexOf("preview: true");
  assert.ok(previewIdx > -1, "preview branch must be locatable");
  assert.ok(
    emitted(convertSection.slice(previewIdx, previewIdx + 1_500)),
    "the preview payload must carry the quote-lock fields",
  );

  const responseIdx = convertSection.indexOf("const responsePayload");
  assert.ok(responseIdx > -1, "execution payload must be locatable");
  assert.ok(
    emitted(convertSection.slice(responseIdx, responseIdx + 1_500)),
    "the execution payload must carry the identical quote-lock fields — " +
      "preview and execution can never drift",
  );
});

test("conversion lookup never treats a not-yet-visible transaction as safe to retry", () => {
  assert.ok(
    convertLookupSection.includes("if (!row) return { ok: true as const, status: 'processing' as const }"),
    "the conversion idempotency row is committed atomically with the wallet mutation; " +
      "a lookup racing an uncommitted POST must report processing, not safe_to_retry",
  );
  assert.ok(
    !convertLookupSection.includes("status: 'safe_to_retry'"),
    "a missing row cannot authorize a new key while the original POST may still commit",
  );
});

// ── 4. Locale hydration from the profile payload ─────────────────────────────

test("toProfilePayload emits the stored locale preferences", () => {
  const serializer = index.slice(
    index.indexOf("function toProfilePayload"),
    index.indexOf("function toPublicProfilePayload"),
  );
  assert.ok(serializer.length > 0, "toProfilePayload must be locatable");
  // Same camelCase field names PATCH /users/me/locale returns, so the
  // client hydrates from one shape on both directions.
  for (const field of [
    "locale: row.locale ?? null",
    "currencyCode: row.currency_code ?? null",
    "regionCode: row.region_code ?? null",
  ]) {
    assert.ok(serializer.includes(field), `the serializer must emit ${field}`);
  }
});

test("self-profile reads select the locale columns", () => {
  const selects = users.split("FROM users").filter((s) =>
    s.includes("locale, currency_code, region_code"),
  );
  // GET /users/me and the PATCH /users/me re-read must both select the
  // columns — a serializer without a selected column hydrates nothing.
  assert.ok(
    selects.length >= 2,
    "GET /users/me and the PATCH re-read must both select locale, currency_code, region_code",
  );
});
