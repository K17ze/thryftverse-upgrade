import { uploadMedia, type MediaUploadOptions, type UploadedMedia } from '../../../services/mediaUpload';
import { trackFromAudioUpload, validateCreatorAudioFile, type AudioTrack } from './AudioTypes';

export interface AudioFileSelection {
  uri: string;
  name: string;
  mimeType?: string | null;
  sizeBytes?: number | null;
}

/** Machine-readable reason a user-selected audio file failed validation.
 *  `message` stays English as a dev/log fallback; UI surfaces must map
 *  `code` through the catalogue instead of displaying `message` raw. */
export type AudioUploadErrorCode = 'too_large' | 'invalid_size' | 'unsupported_type';

export class AudioUploadError extends Error {
  readonly code: AudioUploadErrorCode;
  constructor(code: AudioUploadErrorCode, message: string) {
    super(message);
    this.name = 'AudioUploadError';
    this.code = code;
  }
}

type AudioUploader = (
  uri: string,
  folder: string,
  options: MediaUploadOptions,
) => Promise<UploadedMedia>;

/** Uploads a user-selected supported audio file and returns only finalized media. */
export async function uploadAudioSelection(
  file: AudioFileSelection,
  uploader: AudioUploader = uploadMedia,
  sourceType: AudioTrack['sourceType'] = 'upload',
): Promise<AudioTrack> {
  const validation = validateCreatorAudioFile({
    mimeType: file.mimeType,
    fileName: file.name,
    sizeBytes: file.sizeBytes ?? 0,
  });
  if (!validation.ok) {
    if (validation.reason === 'too_large') {
      throw new AudioUploadError('too_large', 'Choose an audio file smaller than 16 MiB.');
    }
    if (validation.reason === 'invalid_size') {
      throw new AudioUploadError('invalid_size', 'The selected audio file size could not be verified. Choose the file again.');
    }
    throw new AudioUploadError('unsupported_type', 'Choose an M4A/MP4, AAC, OGG, or WebM audio file.');
  }
  const uploaded = await uploader(file.uri, 'posters', {
    fileName: file.name,
    contentType: validation.contentType,
  });
  return trackFromAudioUpload(uploaded, file.name, sourceType);
}

const AUDIO_UPLOAD_ERROR_KEYS: Record<AudioUploadErrorCode, string> = {
  too_large: 'audio.uploadTooLarge',
  invalid_size: 'audio.uploadInvalidSize',
  unsupported_type: 'audio.uploadUnsupported',
};

/** Maps a caught upload failure to display copy. Validation errors resolve
 *  through the catalogue; anything else keeps its own message (service-layer
 *  errors are authored upstream) or the generic fallback. */
export function audioUploadErrorText(error: unknown, t: (key: string) => string): string {
  if (error instanceof AudioUploadError) return t(AUDIO_UPLOAD_ERROR_KEYS[error.code]);
  if (error instanceof Error && error.message) return error.message;
  return t('audio.uploadFailed');
}
