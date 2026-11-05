import { useCallback, useEffect, useMemo, useState } from 'react';
import { LayoutAnimation } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import { useHaptic } from '../../../hooks/useHaptic';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { uploadMedia } from '../../../services/mediaUpload';
import { uploadAudioSelection } from './audioUpload';
import { type AudioConfig, type AudioTrack, DEFAULT_AUDIO_CONFIG } from './AudioTypes';

export type AudioBrowserTabKey = 'library' | 'original';

interface AudioBrowserControllerOptions {
  visible: boolean;
  initialConfig?: AudioConfig;
  hasOriginalAudio: boolean;
  onClose: () => void;
  onConfirm: (config: AudioConfig) => void;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function useAudioBrowserController({
  visible,
  initialConfig,
  hasOriginalAudio,
  onClose,
  onConfirm,
}: AudioBrowserControllerOptions) {
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();
  const [activeTab, setActiveTab] = useState<AudioBrowserTabKey>(hasOriginalAudio ? 'original' : 'library');
  const [config, setConfig] = useState<AudioConfig>(initialConfig ?? DEFAULT_AUDIO_CONFIG);
  const [selectedTrack, setSelectedTrack] = useState<AudioTrack | null>(trackFromConfig(initialConfig));
  const [trackTitle, setTrackTitle] = useState(initialConfig?.trackName ?? '');
  const [trackArtist, setTrackArtist] = useState(initialConfig?.artistName ?? '');
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [uploadingArtwork, setUploadingArtwork] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [audioPlayerError, setAudioPlayerError] = useState<string | null>(null);
  const audioPlayerSource = useMemo(() => selectedTrack?.uri ? { uri: selectedTrack.uri } : undefined, [selectedTrack?.uri]);
  const audioPlayer = useAudioPlayer(audioPlayerSource);
  const audioStatus = useAudioPlayerStatus(audioPlayer);

  useEffect(() => {
    if (!visible) {
      audioPlayer.pause();
      return;
    }
    setConfig(initialConfig ?? DEFAULT_AUDIO_CONFIG);
    setSelectedTrack(trackFromConfig(initialConfig));
    setTrackTitle(initialConfig?.trackName ?? '');
    setTrackArtist(initialConfig?.artistName ?? '');
    setUploadError(null);
    setAudioPlayerError(null);
    setActiveTab(hasOriginalAudio ? 'original' : 'library');
  }, [visible, initialConfig, hasOriginalAudio, audioPlayer]);

  const handlePickAudio = useCallback(async () => {
    setUploadError(null);
    setAudioPlayerError(null);
    try {
      const DocumentPicker = await import('expo-document-picker');
      const result = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true, multiple: false });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      setUploadingAudio(true);
      const track = await uploadAudioSelection({
        uri: asset.uri,
        name: asset.name,
        mimeType: asset.mimeType,
        sizeBytes: asset.size,
      });
      setSelectedTrack(track);
      setTrackTitle(track.title);
      setTrackArtist('');
      setConfig((prev) => ({
        ...prev,
        trackId: null,
        trackName: track.title,
        artistName: '',
        previewUrl: track.uri,
        previewFinalizationId: track.finalizationId,
        previewMediaAssetId: track.mediaAssetId,
        durationMs: track.durationMs && track.durationMs >= 1000 ? track.durationMs : undefined,
        artworkUrl: undefined,
        artworkFinalizationId: undefined,
        artworkMediaAssetId: undefined,
      }));
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Audio upload could not be completed. Try again.');
    } finally {
      setUploadingAudio(false);
    }
  }, []);

  const handlePickArtwork = useCallback(async () => {
    setUploadError(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.9 });
      if (result.canceled || !result.assets.length) return;
      const asset = result.assets[0];
      setUploadingArtwork(true);
      const uploaded = await uploadMedia(asset.uri, 'posters', {
        fileName: asset.fileName ?? 'music-artwork.jpg',
        contentType: asset.mimeType ?? 'image/jpeg',
      });
      const artwork = {
        artworkUrl: uploaded.publicUrl,
        artworkFinalizationId: uploaded.finalizationId,
        artworkMediaAssetId: uploaded.mediaAssetId,
      };
      setConfig((prev) => ({ ...prev, ...artwork }));
      setSelectedTrack((prev) => prev ? { ...prev, ...artwork } : prev);
    } catch {
      setUploadError('Artwork upload could not be completed. Try again.');
    } finally {
      setUploadingArtwork(false);
    }
  }, []);

  const handleRemoveArtwork = useCallback(() => {
    const artwork = { artworkUrl: undefined, artworkFinalizationId: undefined, artworkMediaAssetId: undefined };
    setConfig((prev) => ({ ...prev, ...artwork }));
    setSelectedTrack((prev) => prev ? { ...prev, ...artwork } : prev);
  }, []);

  const selectedDurationMs = selectedTrack?.durationMs
    ?? (audioStatus.duration > 0 ? Math.round(audioStatus.duration * 1000) : 0);
  const keepOriginal = config.originalVolume > 0;

  const handleTabSwitch = useCallback((key: AudioBrowserTabKey) => {
    if (key === activeTab) return;
    if (!reducedMotion) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.spring);
      haptic.selection();
    }
    setActiveTab(key);
  }, [activeTab, haptic, reducedMotion]);

  const handlePreviewPress = useCallback(async () => {
    if (!selectedTrack) return;
    if (!reducedMotion) haptic.light();
    setAudioPlayerError(null);
    if (audioStatus.playing) {
      audioPlayer.pause();
      return;
    }
    try {
      if (audioStatus.didJustFinish) await audioPlayer.seekTo(0);
      audioPlayer.play();
    } catch {
      setAudioPlayerError('Preview playback is unavailable for this file.');
    }
  }, [audioPlayer, audioStatus.didJustFinish, audioStatus.playing, haptic, reducedMotion, selectedTrack]);

  const handleToggleOriginal = useCallback(() => {
    if (!reducedMotion) haptic.light();
    setConfig((prev) => ({
      ...prev,
      originalVolume: prev.originalVolume > 0 ? 0 : DEFAULT_AUDIO_CONFIG.originalVolume,
    }));
  }, [haptic, reducedMotion]);

  const handleVolumeChange = useCallback((value: number) => {
    setConfig((prev) => ({ ...prev, volume: clamp(value, 0, 1) }));
  }, []);
  const handleOriginalVolumeChange = useCallback((value: number) => {
    setConfig((prev) => ({ ...prev, originalVolume: clamp(value, 0, 1) }));
  }, []);
  const handleStartOffsetChange = useCallback((value: number) => {
    setConfig((prev) => ({ ...prev, startOffsetMs: clamp(value, 0, selectedDurationMs) }));
  }, [selectedDurationMs]);
  const handleFadeInChange = useCallback((value: number) => {
    setConfig((prev) => ({ ...prev, fadeInMs: clamp(value, 0, selectedDurationMs) }));
  }, [selectedDurationMs]);
  const handleFadeOutChange = useCallback((value: number) => {
    setConfig((prev) => ({ ...prev, fadeOutMs: clamp(value, 0, selectedDurationMs) }));
  }, [selectedDurationMs]);
  const handleTrimStartChange = useCallback((value: number) => {
    setConfig((prev) => {
      const start = clamp(value, 0, selectedDurationMs);
      return { ...prev, trimStartMs: start, trimEndMs: Math.max(start + 100, prev.trimEndMs ?? selectedDurationMs) };
    });
  }, [selectedDurationMs]);
  const handleTrimEndChange = useCallback((value: number) => {
    setConfig((prev) => {
      const end = clamp(value, 100, selectedDurationMs);
      return { ...prev, trimStartMs: Math.min(prev.trimStartMs ?? 0, end - 100), trimEndMs: end };
    });
  }, [selectedDurationMs]);

  const handleConfirm = useCallback(() => {
    if (!reducedMotion) haptic.medium();
    onConfirm({
      ...config,
      trackId: config.trackId,
      trackName: selectedTrack ? (trackTitle.trim() || selectedTrack.title).slice(0, 120) : config.trackName,
      artistName: selectedTrack ? trackArtist.trim().slice(0, 120) : config.artistName,
      previewUrl: selectedTrack?.uri ?? config.previewUrl,
      previewFinalizationId: selectedTrack?.finalizationId ?? config.previewFinalizationId,
      previewMediaAssetId: selectedTrack?.mediaAssetId ?? config.previewMediaAssetId,
      artworkUrl: selectedTrack?.artworkUrl ?? config.artworkUrl,
      artworkFinalizationId: selectedTrack?.artworkFinalizationId ?? config.artworkFinalizationId,
      artworkMediaAssetId: selectedTrack?.artworkMediaAssetId ?? config.artworkMediaAssetId,
      durationMs: selectedDurationMs >= 1000 ? selectedDurationMs : config.durationMs,
    });
  }, [config, haptic, onConfirm, reducedMotion, selectedTrack, selectedDurationMs, trackTitle, trackArtist]);

  const handleClose = useCallback(() => {
    if (!reducedMotion) haptic.light();
    onClose();
  }, [haptic, onClose, reducedMotion]);

  const hasSelectedTrack = selectedTrack !== null;
  return {
    activeTab, setActiveTab, config, selectedTrack, trackTitle, setTrackTitle, trackArtist, setTrackArtist,
    uploadingAudio, uploadingArtwork, uploadError, audioPlayerError, selectedDurationMs,
    keepOriginal, handlePickAudio, handlePickArtwork, handleRemoveArtwork, handleTabSwitch,
    handlePreviewPress, handleToggleOriginal, handleVolumeChange, handleOriginalVolumeChange,
    handleStartOffsetChange, handleFadeInChange, handleFadeOutChange, handleTrimStartChange,
    handleTrimEndChange, handleConfirm, handleClose, hasSelectedTrack,
    previewDisabled: !hasSelectedTrack || !audioStatus.isLoaded,
    trackVolumeDisabled: !hasSelectedTrack,
    startOffsetDisabled: !hasSelectedTrack || selectedDurationMs <= 0,
    playing: audioStatus.playing,
  };
}

function trackFromConfig(config?: AudioConfig): AudioTrack | null {
  if (!config?.previewUrl) return null;
  return {
    id: config.trackId ?? config.previewMediaAssetId ?? config.previewFinalizationId ?? config.previewUrl,
    title: config.trackName ?? 'Uploaded audio',
    artist: config.artistName,
    durationMs: config.durationMs,
    uri: config.previewUrl,
    sourceType: 'upload',
    finalizationId: config.previewFinalizationId,
    mediaAssetId: config.previewMediaAssetId,
    artworkUrl: config.artworkUrl,
    artworkFinalizationId: config.artworkFinalizationId,
    artworkMediaAssetId: config.artworkMediaAssetId,
  };
}
