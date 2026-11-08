/**
 * posterStickerInteractions — contract coverage for the sticker endpoints the
 * web/native clients already call but the backend never registered:
 *
 *  1. POST /poster-stickers/:stickerId/poll-vote — poll option vote sharing
 *     the /vote aggregate shape (options + totalVotes).
 *  2. POST /poster-stickers/:stickerId/quiz-vote — same aggregate PLUS the
 *     post-vote reveal: isCorrect + correctOptionId.
 *  3. POST /poster-stickers/:stickerId/answer — question-sticker free-text
 *     answers landing in poster_replies without the allow_replies gate.
 *  4. POST /notifications/preferences — method alias for the existing PUT,
 *     because native clients POST preference writes.
 *
 * poster-stories/stickers/frames/highlights routes now live in
 * routes/posterStories.ts (extracted from index.ts), so these are
 * source-slice contract assertions in the wave4ContractClosure style; the
 * notifications alias additionally gets an inject test in
 * routes/notifications.test.ts where registerNotificationRoutes is
 * mountable on a bare Fastify instance.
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

const posterStories = repoSrc("routes/posterStories.ts");
const notifications = repoSrc("routes/notifications.ts");

/** POST /poster-stickers/:stickerId/poll-vote handler body. */
const pollSection = posterStories.slice(
  posterStories.indexOf("app.post('/poster-stickers/:stickerId/poll-vote'"),
  posterStories.indexOf("app.post('/poster-stickers/:stickerId/quiz-vote'"),
);
assert.ok(pollSection.length > 0, "poll-vote section must be locatable");

/** POST /poster-stickers/:stickerId/quiz-vote handler body. */
const quizSection = posterStories.slice(
  posterStories.indexOf("app.post('/poster-stickers/:stickerId/quiz-vote'"),
  posterStories.indexOf("app.post('/poster-stickers/:stickerId/answer'"),
);
assert.ok(quizSection.length > 0, "quiz-vote section must be locatable");

/** POST /poster-stickers/:stickerId/answer handler body. */
const answerSection = posterStories.slice(
  posterStories.indexOf("app.post('/poster-stickers/:stickerId/answer'"),
  posterStories.indexOf("app.get('/poster-stories/:storyId/activity'"),
);
assert.ok(answerSection.length > 0, "answer section must be locatable");

// ── 1. Poll vote ─────────────────────────────────────────────────────────────

test("poll-vote enforces the poll sticker type", () => {
  assert.ok(
    pollSection.includes("sticker.type !== 'poll'") &&
      pollSection.includes("'Sticker is not a poll'"),
    "poll-vote must 400 on non-poll stickers",
  );
});

test("poll-vote gates on frame accessibility and validates optionId", () => {
  assert.ok(
    pollSection.includes("getAccessiblePosterFrame(sticker.frame_id, actorUserId)"),
    "poll-vote must resolve the sticker's frame for the viewer",
  );
  assert.ok(
    pollSection.includes("options.some((o) => o.id === optionId)") &&
      pollSection.includes("'Invalid option'"),
    "poll-vote must 400 on option ids outside the payload options",
  );
});

test("poll-vote persists to poster_style_votes and returns the shared aggregate", () => {
  assert.ok(
    pollSection.includes("INSERT INTO poster_style_votes (sticker_id, user_id, option_id)") &&
      pollSection.includes("ON CONFLICT (sticker_id, user_id) DO UPDATE"),
    "poll-vote must upsert the viewer's option choice",
  );
  for (const field of ["selectedOptionId: optionId", "options: optionResults", "totalVotes"]) {
    assert.ok(pollSection.includes(field), `poll-vote response must emit ${field}`);
  }
});

// ── 2. Quiz vote ─────────────────────────────────────────────────────────────

test("quiz-vote enforces the quiz sticker type", () => {
  assert.ok(
    quizSection.includes("sticker.type !== 'quiz'") &&
      quizSection.includes("'Sticker is not a quiz'"),
    "quiz-vote must 400 on non-quiz stickers",
  );
});

test("quiz-vote returns the aggregate plus the post-vote reveal", () => {
  for (const field of ["options: optionResults", "totalVotes", "isCorrect", "correctOptionId"]) {
    assert.ok(quizSection.includes(field), `quiz-vote response must emit ${field}`);
  }
  assert.ok(
    quizSection.includes("optionId === correctOptionId"),
    "isCorrect must compare the chosen option against the payload's correctOptionId",
  );
  // The reveal is only truthful when the sticker actually carries an answer
  // key — a malformed quiz must 400 rather than report a guessed result.
  assert.ok(
    quizSection.includes("Quiz sticker has no correct option"),
    "quiz-vote must 400 when the payload lacks correctOptionId",
  );
});

// ── 3. Question answer ───────────────────────────────────────────────────────

test("answer enforces the question sticker type and answer bounds", () => {
  assert.ok(
    answerSection.includes("sticker.type !== 'question'") &&
      answerSection.includes("'Sticker is not a question'"),
    "answer must 400 on non-question stickers",
  );
  assert.ok(
    answerSection.includes("answer: z.string().trim().min(1).max(1000)"),
    "answer must bound the body to 1-1000 trimmed chars",
  );
});

test("answer inserts into poster_replies addressed to the story creator", () => {
  assert.ok(
    answerSection.includes("INSERT INTO poster_replies (id, frame_id, story_id, author_id, creator_id, body)"),
    "answers must persist in poster_replies like frame replies",
  );
  assert.ok(
    answerSection.includes("accessible.story.creator_id"),
    "creator_id must resolve from the accessible story row",
  );
  assert.ok(
    answerSection.includes("`ans_${crypto.randomUUID()}`"),
    "answer ids must use the ans_ prefix",
  );
  // Question answers are the sticker's purpose — the allow_replies story
  // gate from POST /poster-frames/:frameId/replies must not apply.
  assert.ok(
    !answerSection.includes("SELECT allow_replies") &&
      !answerSection.includes("Replies are disabled"),
    "answer must skip the allow_replies gate",
  );
  assert.ok(
    answerSection.includes("return { ok: true }"),
    "answer must return { ok: true }",
  );
});

// ── 4. Notification preferences POST alias ───────────────────────────────────

test("notifications registers POST /notifications/preferences on the PUT handler", () => {
  assert.ok(
    notifications.includes('app.post("/notifications/preferences", upsertNotificationPreferences)'),
    "the POST alias must delegate to the same handler as PUT",
  );
  assert.ok(
    notifications.includes('app.put("/notifications/preferences", upsertNotificationPreferences)'),
    "PUT must keep serving the extracted handler",
  );
});
