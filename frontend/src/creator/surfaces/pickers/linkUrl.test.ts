import { describe, it, expect } from 'vitest';
import { normalizeLinkUrl } from './linkUrl';

describe('normalizeLinkUrl', () => {
  it.each(['', '   ', '\t\n'])('rejects empty input %j', (input) => {
    expect(normalizeLinkUrl(input)).toEqual({ ok: false, reason: 'empty' });
  });

  it('rejects input over 2048 chars', () => {
    const long = `https://example.com/${'a'.repeat(2050)}`;
    expect(normalizeLinkUrl(long)).toEqual({ ok: false, reason: 'tooLong' });
  });

  it('accepts exactly 2048 chars', () => {
    const url = `https://example.com/${'a'.repeat(2048 - 'https://example.com/'.length)}`;
    const result = normalizeLinkUrl(url);
    expect(result.ok).toBe(true);
  });

  it.each([
    ['depop.com/user/shop', 'depop.com'],
    ['example.com', 'example.com'],
    ['www.ebay.co.uk/itm/123?x=1', 'www.ebay.co.uk'],
    ['  instagram.com/p/abc  ', 'instagram.com']])('upgrades bare host %s to https', (input, host) => {
    const result = normalizeLinkUrl(input);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.host).toBe(host);
      expect(result.url.startsWith('https://')).toBe(true);
    }
  });

  it.each([
    'https://example.com/path?q=1',
    'http://example.com',
    'HTTPS://EXAMPLE.COM/UPPER',
  ])('keeps valid web url %s', (input) => {
    const result = normalizeLinkUrl(input);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.host).toBeTruthy();
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'mailto:a@b.com',
    'intent://scan/#Intent;scheme=zxing;end',
    'ftp://example.com',
    'vbscript:msgbox(1)'])('rejects non-web scheme %s', (input) => {
    expect(normalizeLinkUrl(input)).toEqual({ ok: false, reason: 'unsupportedScheme' });
  });

  it.each([
    'https://',
    'https://exa mple.com'])('rejects malformed url %s', (input) => {
    const result = normalizeLinkUrl(input);
    expect(result.ok).toBe(false);
  });

  it('normalises WHATWG-valid oddities rather than rejecting them', () => {
    // 'http:///path' is valid per WHATWG URL (host='path'); what matters is
    // the payload gets a well-formed absolute http(s) URL, not raw input.
    const result = normalizeLinkUrl('http:///path');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.url).toBe('http://path/');
  });

  it('returns the parsed URL string and hostname', () => {
    const result = normalizeLinkUrl('example.com/Path?A=B');
    expect(result).toEqual({ ok: true, url: 'https://example.com/Path?A=B', host: 'example.com' });
  });
});
