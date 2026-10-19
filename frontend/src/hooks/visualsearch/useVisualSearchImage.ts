import { useState, useCallback } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { useHaptic } from '../useHaptic';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// Image-capture domain for VisualSearchScreen: the selected photo URI, its
// preview-failure flag, camera-capture handoff and gallery picking. The
// preview-failed reset effect lives in the orchestrator so effect ordering
// stays identical to the pre-extraction screen.
export function useVisualSearchImage(initialImageUri?: string) {
  const haptic = useHaptic();
  const { show } = useToast();
  const { t } = useAppTranslation('visualSearch');

  const [imageUri, setImageUri] = useState<string | null>(initialImageUri ?? null);
  const [previewFailed, setPreviewFailed] = useState(false);

  const handlePhotoCapture = useCallback((uri: string) => {
    haptic.medium();
    setPreviewFailed(false);
    setImageUri(uri);
  }, [haptic]);

  const openGallery = useCallback(async () => {
    haptic.selection();
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        show(t('camera.libraryRequired'), 'error');
        return;
      }
      // Native aspect, no picker-level crop: the backend decodes the full
      // frame (its region contract is aspect-free [0,1] fractions) and the
      // in-app region cropper is the deliberate framing step — a forced
      // 1:1 square here could crop the query object before search ever
      // sees it, and offered no contract guarantee to compensate.
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.92 });
      if (!result.canceled && result.assets?.[0]?.uri) {
        haptic.light();
        setPreviewFailed(false);
        setImageUri(result.assets[0].uri);
      }
    } catch {
      show(t('camera.libraryOpenFailed'), 'error');
    }
  }, [haptic, show, t]);

  return {
    imageUri,
    setImageUri,
    previewFailed,
    setPreviewFailed,
    handlePhotoCapture,
    openGallery };
}
