'use strict';

const CREATOR_AUDIO_CONTENT_TYPES = Object.freeze([
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/ogg',
  'audio/webm',
]);

const CREATOR_AUDIO_MIME_BY_EXTENSION = Object.freeze({
  mp4: 'audio/mp4',
  m4a: 'audio/m4a',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  webm: 'audio/webm',
});

const CREATOR_AUDIO_FILE_ACCEPT = Object.freeze([
  ...CREATOR_AUDIO_CONTENT_TYPES,
  ...Object.keys(CREATOR_AUDIO_MIME_BY_EXTENSION).map(extension => `.${extension}`),
].join(','));

const MAX_CREATOR_AUDIO_UPLOAD_BYTES = 16 * 1024 * 1024;
const SUPPORTED_AUDIO_CONTENT_TYPES = new Set(CREATOR_AUDIO_CONTENT_TYPES);

function resolveCreatorAudioContentType(mimeType, fileName) {
  const declared = typeof mimeType === 'string'
    ? mimeType.toLowerCase().split(';', 1)[0].trim()
    : '';
  if (declared === 'audio/x-m4a' && SUPPORTED_AUDIO_CONTENT_TYPES.has('audio/m4a')) return 'audio/m4a';
  if (SUPPORTED_AUDIO_CONTENT_TYPES.has(declared)) return declared;
  const extension = typeof fileName === 'string' ? fileName.split('.').pop()?.toLowerCase() : '';
  const fromExtension = extension ? CREATOR_AUDIO_MIME_BY_EXTENSION[extension] : undefined;
  return fromExtension && SUPPORTED_AUDIO_CONTENT_TYPES.has(fromExtension) ? fromExtension : null;
}

function validateCreatorAudioFile(file) {
  const sizeBytes = Number(file?.sizeBytes);
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return { ok: false, reason: 'invalid_size' };
  if (sizeBytes > MAX_CREATOR_AUDIO_UPLOAD_BYTES) return { ok: false, reason: 'too_large' };
  const contentType = resolveCreatorAudioContentType(file?.mimeType, file?.fileName);
  if (!contentType) return { ok: false, reason: 'unsupported_format' };
  return { ok: true, contentType };
}

exports.CREATOR_AUDIO_CONTENT_TYPES = CREATOR_AUDIO_CONTENT_TYPES;
exports.CREATOR_AUDIO_FILE_ACCEPT = CREATOR_AUDIO_FILE_ACCEPT;
exports.MAX_CREATOR_AUDIO_UPLOAD_BYTES = MAX_CREATOR_AUDIO_UPLOAD_BYTES;
exports.resolveCreatorAudioContentType = resolveCreatorAudioContentType;
exports.validateCreatorAudioFile = validateCreatorAudioFile;
