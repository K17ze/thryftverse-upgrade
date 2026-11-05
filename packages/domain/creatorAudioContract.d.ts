export type CreatorAudioValidation =
  | { ok: true; contentType: string }
  | { ok: false; reason: 'invalid_size' | 'too_large' | 'unsupported_format' };

export const CREATOR_AUDIO_CONTENT_TYPES: readonly string[];
export const CREATOR_AUDIO_FILE_ACCEPT: string;
export const MAX_CREATOR_AUDIO_UPLOAD_BYTES: number;
export function resolveCreatorAudioContentType(mimeType: string | null | undefined, fileName: string): string | null;
export function validateCreatorAudioFile(file: {
  mimeType?: string | null;
  fileName?: string | null;
  sizeBytes: number;
}): CreatorAudioValidation;
