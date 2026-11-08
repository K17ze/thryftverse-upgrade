/**
 * uploadSniff.ts — magic-byte content verification for direct uploads.
 *
 * Presigned PUTs carry whatever Content-Type the client declared, and
 * the finalize-time policy check (lib/s3.ts assertObjectMatchesUploadPolicy)
 * verifies the object's stored metadata matches the intent — but that
 * metadata is itself client-controlled. This module inspects the
 * object's leading bytes, the same defence remoteImport.ts applies to
 * fetched media, so a payload cannot be labelled as a type its bytes do
 * not support.
 *
 * Detection is deliberately conservative: it recognises the container
 * signatures of every type in the default upload allowlist
 * (config.s3AllowedContentTypes) plus a small compatibility set, and
 * reports a canonical sniffed label. Declared types with no reliable
 * signature (e.g. dev-only text/plain, or types added via
 * S3_ALLOWED_CONTENT_TYPES) are simply not sniff-checked — the allowlist,
 * size caps and downstream media pipeline remain the gate.
 */

/**
 * Sniff the leading bytes of an object and return a canonical content
 * label. Returns 'isobmff' for ISO-BMFF containers (MP4/MOV/M4A family —
 * the box layout is shared; codec-level checks happen downstream) or
 * null when no known signature matches.
 */
export function sniffUploadContentType(buffer: Buffer): string | null {
  // JPEG: FF D8 (SOI) — matches remoteImport.sniffMimeType.
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // GIF: 'GIF8'
  if (buffer.length >= 4 && buffer.toString('latin1', 0, 4) === 'GIF8') {
    return 'image/gif';
  }

  // WebP: 'RIFF'....'WEBP'
  if (
    buffer.length >= 12 &&
    buffer.toString('latin1', 0, 4) === 'RIFF' &&
    buffer.toString('latin1', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }

  // Ogg container: 'OggS'
  if (buffer.length >= 4 && buffer.toString('latin1', 0, 4) === 'OggS') {
    return 'audio/ogg';
  }

  // EBML (WebM/MKV family): 1A 45 DF A3
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return 'audio/webm';
  }

  // ADTS AAC: 12-bit sync word + layer bits 00. The (b1 & 0xF6) === 0xF0
  // mask excludes MPEG audio frame syncs (MP3 layer bits are non-zero).
  if (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xf6) === 0xf0) {
    return 'audio/aac';
  }

  // ISO-BMFF: 'ftyp' box type at offset 4 (bytes 0-3 are the box size).
  if (buffer.length >= 12 && buffer.toString('latin1', 4, 8) === 'ftyp') {
    const brand = buffer.toString('latin1', 8, 12);
    if (
      brand === 'heic' || brand === 'heix' || brand === 'heim' ||
      brand === 'heis' || brand === 'hevc' || brand === 'hevx' ||
      brand === 'mif1' || brand === 'msf1'
    ) {
      return 'image/heic';
    }
    return 'isobmff';
  }

  // Bare BMFF box types at offset 4 — files whose first box is not ftyp
  // (e.g. fragmented MP4 starting with 'styp', or 'moov'/'mdat'/'free').
  if (buffer.length >= 8) {
    const boxType = buffer.toString('latin1', 4, 8);
    if (
      boxType === 'moov' || boxType === 'mdat' || boxType === 'free' ||
      boxType === 'skip' || boxType === 'wide' || boxType === 'styp' ||
      boxType === 'pnot'
    ) {
      return 'isobmff';
    }
  }

  // PDF: the '%PDF' header may appear within the first 1024 bytes per
  // the spec. Checked last so binary containers above win — an MP4
  // carrying '%PDF' text inside a free box must not be relabelled.
  const pdfWindow = buffer.subarray(0, Math.min(buffer.length, 1024));
  if (pdfWindow.includes('%PDF')) {
    return 'application/pdf';
  }

  return null;
}

/**
 * Declared types whose bytes have a reliable signature and are therefore
 * sniff-checked at finalization. Anything absent here keeps the previous
 * metadata-only verification.
 */
const SNIFFABLE_CONTENT_TYPES: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'video/mp4',
  'video/quicktime',
  'video/x-m4v',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/ogg',
  'audio/webm',
  'application/pdf',
]);

/**
 * Which sniffed labels satisfy each declared type. 'isobmff' covers the
 * whole MP4/MOV/M4A family — the container is shared and codec-level
 * verification happens in the media pipeline.
 */
const SNIFF_COMPATIBLE: Record<string, ReadonlySet<string>> = {
  'image/jpeg': new Set(['image/jpeg']),
  'image/png': new Set(['image/png']),
  'image/webp': new Set(['image/webp']),
  'image/gif': new Set(['image/gif']),
  'image/heic': new Set(['image/heic']),
  'image/heif': new Set(['image/heic']),
  'video/mp4': new Set(['isobmff']),
  'video/quicktime': new Set(['isobmff']),
  'video/x-m4v': new Set(['isobmff']),
  'audio/mp4': new Set(['isobmff']),
  'audio/m4a': new Set(['isobmff']),
  'audio/x-m4a': new Set(['isobmff']),
  // AAC ships both as raw ADTS frames and inside MP4 containers.
  'audio/aac': new Set(['audio/aac', 'isobmff']),
  'audio/ogg': new Set(['audio/ogg']),
  'audio/webm': new Set(['audio/webm']),
  'application/pdf': new Set(['application/pdf']),
};

/** True when the declared (normalised) type has a reliable signature. */
export function isUploadSniffableContentType(contentType: string): boolean {
  return SNIFFABLE_CONTENT_TYPES.has(contentType);
}

/**
 * True when the sniffed label is consistent with the declared type.
 * Callers must treat a null sniff or a false result as a mismatch.
 */
export function isUploadSniffCompatible(
  contentType: string,
  sniffed: string,
): boolean {
  return SNIFF_COMPATIBLE[contentType]?.has(sniffed) ?? false;
}
