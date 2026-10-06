# W25-H — RelatedContinuation on moodboard + collection detail (web + backend)

Source: Pinterest audit — moodboard detail (MoodboardClient) and collection detail (CuratedCollectionClient) dead-end with only "Back to explore" (~lines 175, 284).

## Requirements

1. Check what backend continuation data exists: backend/api/src/routes/looks.ts:1180-1254 has /looks/:lookId/related; check backend/api/src/routes/moodboards.ts and collection routes for an existing related endpoint. If none exists for moodboards, add a small honest one: GET /moodboards/:id/related returning moodboards sharing listing overlap or same curator — query actual moodboard_items/listing overlap; do NOT fabricate. Match the file's existing route conventions (auth, visibility, pagination if siblings have it). For collections, check galleria.ts for existing sibling-issue navigation and reuse it before adding anything.
2. Web UI: add a related/continuation module at the bottom of MoodboardClient (web/src/app/moodboards/[id]/MoodboardClient.tsx or components/moodboard/*) and CuratedCollectionClient, BEFORE the "Back to explore" footer. Reuse the existing rail pattern: ui/Rail + the matching card component (MoodboardBoardCard for boards, the collection card for collections) + skeleton + honest empty self-omission (module renders nothing when there are no related items — never a header over an empty rail). Match PdpRails composition grammar.
3. Mobile is out of scope.

## Constraints
- Self-omitting module (no header over an empty set).
- i18n via the same mechanism siblings use.
- Backend: additive route only; match auth/visibility semantics of moodboards routes; add a test if the file has a nearby test pattern.
- Verify: cd web && npx tsc --noEmit clean; cd backend/api && npx tsc --noEmit if backend touched.
- Report file: .flagship/wave25/H-report.md; return status, files changed, test summary, concerns.
