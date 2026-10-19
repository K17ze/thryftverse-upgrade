import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import * as ImagePicker from 'expo-image-picker';

import {
  classifyEvidenceUploadError,
  createEvidenceFile,
  hasPendingEvidenceUploads,
  isEvidenceAbortError,
  SUPPORT_EVIDENCE_MAX_FILES,
  supportEvidenceReducer,
  uploadEvidenceFile,
  uploadedEvidenceFileIds,
  uploadedEvidenceUrls,
  type SupportEvidenceFile,
  type SupportEvidenceInput,
} from '../../services/supportEvidence';
import { convertPickerAsset } from '../../utils/mediaUploadAsset';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface UseSupportEvidenceFilesOptions {
  /** Product cap for this surface — never above SUPPORT_EVIDENCE_MAX_FILES
   *  unless the consuming contract allows more (appeals 10, returns 20). */
  maxFiles?: number;
  /** Whether the PDF/document pick is offered (default true — the upload
   *  policy accepts application/pdf under the evidence scope). */
  allowDocuments?: boolean;
  show?: (message: string, type: 'success' | 'error' | 'info') => void;
  haptic?: { light: () => void };
}

export interface UseSupportEvidenceFilesResult {
  files: SupportEvidenceFile[];
  /** Any row still in flight — submit affordances must stay gated on this. */
  isUploading: boolean;
  /** Verified URLs only — the submit-time contract projection. */
  uploadedUrls: string[];
  /** Server file ids of confirmed uploads (media asset id or finalization
   *  id) — surfaces that post evidence by id rather than URL read this. */
  uploadedFileIds: string[];
  hasFailedFiles: boolean;
  canAdd: boolean;
  remainingSlots: number;
  pickPhotos: () => Promise<void>;
  takePhoto: () => Promise<void>;
  pickDocument: () => Promise<void>;
  retryFile: (id: string) => void;
  removeFile: (id: string) => void;
}

/**
 * useSupportEvidenceFiles — per-file upload state machine for support and
 * claims evidence. Each picked file uploads independently: the row shows
 * its own uploading/failed state, retry re-runs only that file, and remove
 * aborts its in-flight upload. There is no server-side file delete route,
 * so removal detaches the file from the pending submission — it is never
 * presented as a remote delete.
 */
export function useSupportEvidenceFiles({
  maxFiles = SUPPORT_EVIDENCE_MAX_FILES,
  allowDocuments = true,
  show,
  haptic,
}: UseSupportEvidenceFilesOptions = {}): UseSupportEvidenceFilesResult {
  const { t } = useAppTranslation('supportMedia');
  const [files, dispatch] = useReducer(supportEvidenceReducer, []);
  const filesRef = useRef(files);
  filesRef.current = files;
  const controllersRef = useRef(new Map<string, AbortController>());

  // Abort every in-flight upload on unmount — a detached row never lands a
  // post-unmount dispatch and a cancelled PUT frees the slot immediately.
  useEffect(() => {
    const controllers = controllersRef.current;
    return () => {
      controllers.forEach((controller) => controller.abort());
      controllers.clear();
    };
  }, []);

  const remainingSlots = Math.max(0, maxFiles - files.length);
  const canAdd = remainingSlots > 0;
  const isUploading = useMemo(() => hasPendingEvidenceUploads(files), [files]);
  const uploadedUrls = useMemo(() => uploadedEvidenceUrls(files), [files]);
  const uploadedFileIds = useMemo(() => uploadedEvidenceFileIds(files), [files]);
  const hasFailedFiles = useMemo(
    () => files.some((file) => file.status === 'failed'),
    [files],
  );

  /**
   * Upload one row. Returns how it settled so a picker batch can toast the
   * aggregate honestly ('2 of 3 attached' rather than a blanket success).
   */
  const startUpload = useCallback(
    (file: SupportEvidenceFile): Promise<'uploaded' | 'failed' | 'aborted'> => {
      controllersRef.current.get(file.id)?.abort();
      const controller = new AbortController();
      controllersRef.current.set(file.id, controller);

      return uploadEvidenceFile(file, controller.signal)
        .then((media) => {
          dispatch({
            type: 'uploaded',
            id: file.id,
            fileId: media.mediaAssetId ?? media.finalizationId,
            finalizationId: media.finalizationId,
            publicUrl: media.publicUrl,
            sizeBytes: media.sizeBytes,
          });
          return 'uploaded' as const;
        })
        .catch((error: unknown) => {
          if (isEvidenceAbortError(error)) return 'aborted' as const;
          dispatch({ type: 'failed', id: file.id, error: classifyEvidenceUploadError(error) });
          return 'failed' as const;
        })
        .finally(() => {
          if (controllersRef.current.get(file.id) === controller) {
            controllersRef.current.delete(file.id);
          }
        });
    },
    [],
  );

  const enqueue = useCallback(
    (inputs: SupportEvidenceInput[]) => {
      if (inputs.length === 0) return;
      const slots = Math.max(0, maxFiles - filesRef.current.length);
      const accepted = inputs.slice(0, slots);
      if (accepted.length === 0) {
        show?.(t('maxToast', { max: maxFiles }), 'info');
        return;
      }
      const rows = accepted.map(createEvidenceFile);
      dispatch({ type: 'enqueue', files: rows });
      void Promise.all(rows.map(startUpload)).then((results) => {
        const succeeded = results.filter((r) => r === 'uploaded').length;
        const failed = results.filter((r) => r === 'failed').length;
        if (succeeded > 0) {
          show?.(t('attachedToast', { count: succeeded }), 'success');
        }
        if (failed > 0) {
          show?.(
            failed === results.length ? t('uploadFailed') : t('someFailedToast'),
            'error',
          );
        }
      });
    },
    [maxFiles, show, startUpload, t],
  );

  const pickPhotos = useCallback(async () => {
    if (filesRef.current.length >= maxFiles) {
      show?.(t('maxToast', { max: maxFiles }), 'info');
      return;
    }
    haptic?.light();
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        show?.(t('galleryPermission'), 'error');
        return;
      }
      const slots = Math.max(0, maxFiles - filesRef.current.length);
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 0.85,
        selectionLimit: slots,
      });
      if (result.canceled || !result.assets?.length) return;
      enqueue(
        result.assets.slice(0, slots).map((asset) => {
          const converted = convertPickerAsset(asset);
          return {
            kind: 'image' as const,
            localUri: converted.uri,
            fileName: converted.fileName,
            mimeType: converted.mimeType,
            sizeBytes: converted.fileSize,
          };
        }),
      );
    } catch {
      show?.(t('uploadFailed'), 'error');
    }
  }, [maxFiles, haptic, show, enqueue, t]);

  const takePhoto = useCallback(async () => {
    if (filesRef.current.length >= maxFiles) {
      show?.(t('maxToast', { max: maxFiles }), 'info');
      return;
    }
    haptic?.light();
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        show?.(t('cameraPermission'), 'error');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.85,
      });
      if (result.canceled || !result.assets?.length) return;
      enqueue(
        result.assets.slice(0, 1).map((asset) => {
          const converted = convertPickerAsset(asset);
          return {
            kind: 'image' as const,
            localUri: converted.uri,
            fileName: converted.fileName,
            mimeType: converted.mimeType,
            sizeBytes: converted.fileSize,
          };
        }),
      );
    } catch {
      show?.(t('uploadFailed'), 'error');
    }
  }, [maxFiles, haptic, show, enqueue, t]);

  const pickDocument = useCallback(async () => {
    if (!allowDocuments) return;
    if (filesRef.current.length >= maxFiles) {
      show?.(t('maxToast', { max: maxFiles }), 'info');
      return;
    }
    haptic?.light();
    try {
      // Lazy import — the picker is optional in Expo Go builds; failing the
      // import must not take the whole evidence row down.
      const DocumentPicker = await import('expo-document-picker');
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        multiple: false,
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.length) return;
      enqueue(
        result.assets.slice(0, 1).map((asset) => ({
          kind: 'document' as const,
          localUri: asset.uri,
          fileName: asset.name ?? `evidence_${Date.now()}.pdf`,
          mimeType: asset.mimeType ?? 'application/pdf',
          sizeBytes: asset.size,
        })),
      );
    } catch {
      show?.(t('documentError'), 'error');
    }
  }, [allowDocuments, maxFiles, haptic, show, enqueue, t]);

  const retryFile = useCallback(
    (id: string) => {
      const file = filesRef.current.find((f) => f.id === id);
      if (!file || file.status !== 'failed') return;
      haptic?.light();
      dispatch({ type: 'retry', id });
      void startUpload(file);
    },
    [haptic, startUpload],
  );

  const removeFile = useCallback((id: string) => {
    controllersRef.current.get(id)?.abort();
    dispatch({ type: 'remove', id });
  }, []);

  return {
    files,
    isUploading,
    uploadedUrls,
    uploadedFileIds,
    hasFailedFiles,
    canAdd,
    remainingSlots,
    pickPhotos,
    takePhoto,
    pickDocument,
    retryFile,
    removeFile,
  };
}
