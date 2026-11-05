import { config } from '../config.js';
import { getObjectBounded } from './s3.js';
import { fetchPinnedRemoteMedia } from './safeRemoteMediaFetch.js';

/** Only the configured bucket's exact public URL shape can use internal S3. */
export function receiptStorageKey(value: string): string | null {
  try {
    const source = new URL(value);
    const base = new URL(config.s3CdnBaseUrl);
    if (!['http:', 'https:'].includes(source.protocol) || source.origin !== base.origin
      || source.username || source.password || source.search || source.hash) return null;
    const prefix = `${base.pathname.replace(/\/$/, '')}/${config.s3Bucket}/`;
    if (!source.pathname.startsWith(prefix)) return null;
    const key = decodeURIComponent(source.pathname.slice(prefix.length));
    if (!key || key.startsWith('/') || key.includes('\\') || /[\x00-\x1f]/.test(key)
      || key.split('/').some((part) => part === '..' || part === '.')) return null;
    return key;
  } catch { return null; }
}

/**
 * Receipt authorization always precedes transport selection. Configured S3 is
 * read through the SDK, so private MinIO deployments need no public-network or
 * HTTP exception. Other receipt URLs retain the pinned SSRF-safe transport.
 */
export async function fetchReceiptMediaSource(
  url: string,
  allowedUrls: ReadonlySet<string>,
  maxBytes: number,
  timeoutMs: number,
): Promise<Buffer> {
  if (!allowedUrls.has(url)) throw new Error('fetch refused: document URL has no matching media receipt');
  const key = receiptStorageKey(url);
  if (key !== null) return getObjectBounded(key, maxBytes, AbortSignal.timeout(timeoutMs));
  const result = await fetchPinnedRemoteMedia({ url, maxBytes, timeoutMs });
  if (!result.ok) throw new Error(`Verified media could not be fetched (${result.code})`);
  return result.buffer;
}
