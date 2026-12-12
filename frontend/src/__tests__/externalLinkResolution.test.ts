/**
 * What a typed link has to become before a device can open it.
 *
 * The profile field accepts a website with or without a scheme, so every surface
 * that reads it has had to complete it — and five of them each wrote their own
 * completion, each ending in a failure that went nowhere. The rule now lives in
 * one place (`utils/externalLink.ts`) and the opening goes through
 * `useSafeOpenURL`, which says what it could not do.
 */
import { describe, expect, it } from 'vitest';
import { resolveOpenableLink } from '../utils/externalLink';

describe('a link a person typed', () => {
  it('completes a bare host the way the field asks for it', () => {
    expect(resolveOpenableLink('example.com')).toBe('https://example.com');
    expect(resolveOpenableLink('shop.thryftverse.com/sweaters')).toBe('https://shop.thryftverse.com/sweaters');
    expect(resolveOpenableLink('www.vintage-berlin.de')).toBe('https://www.vintage-berlin.de');
  });

  it('leaves a value that already says how to open it exactly as written', () => {
    expect(resolveOpenableLink('https://thryftverse.com/terms')).toBe('https://thryftverse.com/terms');
    expect(resolveOpenableLink('http://example.com/a')).toBe('http://example.com/a');
    // Prefixing a scheme'd value is what produced "https://mailto:…": a string
    // that opens nothing. The rule cannot do that any more.
    expect(resolveOpenableLink('mailto:studio@berlin.de')).toBe('mailto:studio@berlin.de');
    expect(resolveOpenableLink('tel:+4930123456')).toBe('tel:+4930123456');
    expect(resolveOpenableLink('app://personalisation')).toBe('app://personalisation');
  });

  it('reads the value the reader actually typed, including the whitespace around it', () => {
    expect(resolveOpenableLink('  example.com  ')).toBe('https://example.com');
    expect(resolveOpenableLink('\nhttps://thryftverse.com\n')).toBe('https://thryftverse.com');
  });

  it('opens nothing for a value that is not a link', () => {
    expect(resolveOpenableLink('')).toBeNull();
    expect(resolveOpenableLink('   ')).toBeNull();
    expect(resolveOpenableLink(null)).toBeNull();
    expect(resolveOpenableLink(undefined)).toBeNull();
    // "Just words" is not a destination: opening it would open a host that does
    // not exist, which is a worse answer than saying there is nothing to open.
    expect(resolveOpenableLink('Berlin vintage studio')).toBeNull();
    expect(resolveOpenableLink('not a url at all')).toBeNull();
  });

  it('treats a value with no scheme as a host only when it reads as one', () => {
    expect(resolveOpenableLink('berlin.vintage')).toBe('https://berlin.vintage');
    expect(resolveOpenableLink('1234')).toBeNull();
    expect(resolveOpenableLink('under_score')).toBeNull();
  });
});
