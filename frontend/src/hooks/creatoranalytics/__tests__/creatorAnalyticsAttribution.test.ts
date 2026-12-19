/**
 * Creator analytics attribution lock — the recorded tuple must resolve to an owner.
 *
 * The analytics v2 attribution model: the client records (content_type,
 * content_id) and NEVER a creator id; the backend resolves the owner from
 * that pair via CONTENT_TABLE_MAP (look → looks, poster → posters,
 * story → poster_stories) and REJECTS the event when the row does not
 * resolve (ANALYTICS_CONTENT_NOT_FOUND). content_type therefore names the
 * table the id lives in — the same grammar the look pairing follows
 * ('look', look.id).
 *
 * The poster viewer used to record every event as ('poster', storyId).
 * A story id does not exist in the posters table, so the ingest threw on
 * every event and the creator's poster-story analytics was structurally
 * dead — recorded nowhere, attributed to nobody. This lock pins both
 * halves of the repaired chain:
 *   - the viewer records its story events as ('story', activeStory.id);
 *   - the backend's resolution table maps 'story' to poster_stories, the
 *     table activeStory.id actually lives in.
 * Source-scan is the tradition of this family's cross-stack locks
 * (backendContractsFlagshipClosure, chatReportReasonVocabulary): the
 * pairing is a constant at the call site, and a rendered-tree test of the
 * viewer would exercise none of the wiring that was broken.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (relPath: string) =>
  readFileSync(resolve(__dirname, relPath), 'utf-8');

const viewerSource = read('../../../screens/PosterViewerScreen.tsx');
const frontendContract = read('../../../services/creatorAnalyticsApi.ts');
const backendRoute = read('../../../../../backend/api/src/routes/creatorAnalytics.ts');
const backendContract = read('../../../../../backend/api/src/domain/creatorAnalyticsContracts.ts');

describe('poster-story analytics attribution — the recorded tuple resolves', () => {
  it('the viewer records every story event as content_type "story" with the story id', () => {
    // Every analytics recording call in the viewer pairs a content type with
    // an id. This viewer's ids are poster_stories rows (activeStory), so
    // every pairing must be 'story'.
    const pairings = [...viewerSource.matchAll(/analyticsEvent\.\w+\(\s*'([a-z]+)'\s*,\s*activeStory\.id/g)];
    expect(pairings.length, 'the viewer must record its seven event types').toBeGreaterThanOrEqual(7);
    for (const [, contentType] of pairings) {
      // A story id tagged 'poster' is an unresolvable tuple — the ingest
      // throws ANALYTICS_CONTENT_NOT_FOUND and the event is lost.
      expect(contentType, `story id recorded as '${contentType}' cannot resolve to an owner`).toBe('story');
    }
    // And no unpaired 'poster' recording survives anywhere in the viewer.
    expect(viewerSource).not.toMatch(/analyticsEvent\.\w+\(\s*'poster'\s*,\s*activeStory\.id/);
  });

  it('all seven viewer event types are paired — none silently dropped', () => {
    for (const method of ['view', 'like', 'save', 'comment', 'share', 'productClick', 'profileVisit']) {
      expect(
        viewerSource,
        `viewer no longer records ${method}('story', activeStory.id)`,
      ).toMatch(new RegExp(`analyticsEvent\\.${method}\\(\\s*'story'\\s*,\\s*activeStory\\.id`));
    }
  });

  it('the backend resolution table maps story ids to poster_stories — the table the viewer ids live in', () => {
    // The resolving side: CONTENT_TABLE_MAP is the attribution model's
    // source of truth (backend routes/creatorAnalytics.ts).
    expect(backendRoute).toContain("story: { table: 'poster_stories', col: 'creator_id' }");
    // The ingest rejects rather than drops silently — the pairing failure
    // this lock prevents was invisible because unresolved events threw and
    // the client swallowed the error.
    expect(backendRoute).toContain('ANALYTICS_CONTENT_NOT_FOUND');
  });

  it('both wire contracts carry the "story" content type', () => {
    expect(frontendContract).toMatch(/AnalyticsContentType\s*=\s*'look'\s*\|\s*'poster'\s*\|\s*'story'/);
    expect(backendContract).toMatch(/AnalyticsContentTypeSchema\s*=\s*z\.enum\(\['look',\s*'poster',\s*'story'\]\)/);
  });
});