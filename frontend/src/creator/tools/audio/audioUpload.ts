import { uploadMedia, type MediaUploadOptions, type UploadedMedia } from '../../../services/mediaUpload';
import { trackFromAudioUpload, validateCreatorAudioFile, type AudioTrack } from './AudioTypes';

export interface AudioFileSelection {
  uri: string;
  name: string;
  mimeType?: string | null;
  sizeBytes?: number | null;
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
): Promise<AudioTrack> {
  const validation = validateCreatorAudioFile({
    mimeType: file.mimeType,
    fileName: file.name,
    sizeBytes: file.sizeBytes ?? 0,
  });
  if (!validation.ok) {
    if (validation.reason === 'too_large') {
      throw new Error('Choose an audio file smaller than 16 MiB.');
    }
    if (validation.reason === 'invalid_size') {
      throw new Error('The selected audio file size could not be verified. Choose the file again.');
    }
    throw new Error('Choose an M4A/MP4, AAC, OGG, or WebM audio file.');
  }
  const uploaded = await uploader(file.uri, 'posters', {
    fileName: file.name,
    contentType: validation.contentType,
  });
  return trackFromAudioUpload(uploaded, file.name);
}
