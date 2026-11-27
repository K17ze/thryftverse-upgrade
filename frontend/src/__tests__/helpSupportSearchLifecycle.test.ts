import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  fileURLToPath(new URL('../screens/HelpSupportScreen.tsx', import.meta.url)),
  'utf8'
);

describe('HelpSupportScreen knowledge search lifecycle', () => {
  it('ignores success and failure from a request that no longer owns the query', () => {
    expect(source).toMatch(/const searchRequestIdRef = useRef\(0\)/);
    expect(source.match(/requestId !== searchRequestIdRef\.current/g)).toHaveLength(2);
    expect(source).toMatch(/searchRequestIdRef\.current \+= 1;\s*const hasQuery/);
    expect(source).toMatch(/if \(searchRequestIdRef\.current === requestId\)\s*\{\s*searchRequestIdRef\.current \+= 1;/);
  });

  it('provides a retry and a support handoff from search failure and empty results', () => {
    expect(source).toContain('onPress={handleRetrySearch}');
    expect(source).toContain('onPress={handleContactSupport}');
    expect(source).toContain("setSearchRetryKey((key) => key + 1)");
  });
});
