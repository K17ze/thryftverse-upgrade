/**
 * Side-effect env for the LiveKit webhook egress tests. This module MUST be
 * imported before anything that transitively loads ../config.js — config
 * parses environment once at evaluation time, so the credentials must exist
 * before that module body runs.
 *
 * Only the webhook signing credentials are set: they make the verified
 * /webhooks/livekit path accept locally-signed events. They change nothing
 * else in this test file — the stream provider stays 'mock' (LIVE_STREAM_
 * PROVIDER unset) and per-lot egress stays disabled (LIVEKIT_EGRESS_ENABLED
 * unset), so lotEgressConfigured() still reports the honest default.
 */
process.env.LIVEKIT_API_KEY ??= "test-livekit-key";
process.env.LIVEKIT_API_SECRET ??= "test-livekit-secret";

export const LIVEKIT_TEST_API_KEY = "test-livekit-key";
export const LIVEKIT_TEST_API_SECRET = "test-livekit-secret";
