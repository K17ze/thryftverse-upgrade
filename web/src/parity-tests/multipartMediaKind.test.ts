import { describe, expect, it } from 'vitest';
import { mediaKindFromContentType } from '../lib/api/services/multipartUploads';

describe('multipart upload media classification', () => {
  it.each([
    ['image/jpeg', 'image'],
    ['video/mp4', 'video'],
    ['audio/wav', 'audio'],
    ['application/pdf', 'document'],
  ] as const)('classifies %s as %s', (contentType, expected) => {
    expect(mediaKindFromContentType(contentType)).toBe(expected);
  });
});
