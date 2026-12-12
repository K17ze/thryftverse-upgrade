import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = (path: string) =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

describe('discovery media art direction', () => {
  it('lets browser search results keep each listing’s own media crop', () => {
    const results = source('../components/search/RefinedResults.tsx');
    const grid = results.match(/<MasonryGrid[\s\S]*?\/>/g)?.find((block) =>
      block.includes('units={units}'),
    );

    expect(grid).toBeDefined();
    expect(grid).not.toContain('uniformRatio=');
  });

  it('uses the same media-led masonry treatment in native discovery search', () => {
    const nativeResults = source('../../../frontend/src/components/discovery/DiscoverySearchResultsView.tsx');

    expect(nativeResults).toContain('<PinterestMasonryGrid');
    expect(nativeResults).toContain('items={units}');
  });
});
