# W25-G — Wire /feed/discover into web feeds (investigate first)

Source: Pinterest-audit P0 — backend /feed/discover enforces SlateOptimizer constraints (max-3-consecutive-type, 30% seller cap, freshness floor, per-item reason codes; backend/api/src/routes/feed.ts:1239-1346) but web explore/home consume chronological /feed/home (web/src/lib/api/client.ts:335, web/src/lib/hooks/feed-queries.ts:120,170).

## Requirements

1. INVESTIGATE the contract difference first: read the /feed/discover response shape vs /feed/home, the web client methods (client.ts ~line 335, feed-queries.ts ~120/170), and how web/src/components/home/rankFeed.ts composes authored units. Determine whether /feed/discover returns the same unit shape + pagination contract.
2. If contract-compatible (same unit shape, cursor or offset pagination, typed discovery units): wire web explore — and home where it consumes the same hook — to /feed/discover, preserving authored-unit anchoring (rankFeed positions ~10/20/30) and FeedExplanationSheet reason-code plumbing (discover emits reasonCodes — keep them flowing).
3. If incompatible: DO NOT fabricate an adapter — write the delta precisely in the report (what fields or pagination differ, what backend change would close it) and mark BLOCKED.
4. Keep fixture/mock mode working: feed-queries has a fixture path — discover must degrade to the same fixture behaviour in mock mode.

## Constraints
- Honest failure: if /feed/discover errors or returns empty in live, render the existing honest empty/error states — no fallback fabrication.
- Data-source change only — do not touch home module visual code.
- Verify: cd web && npx tsc --noEmit clean.
- Report file: .flagship/wave25/G-report.md; return status, files changed, test summary, concerns — for BLOCKED, the exact contract delta.
