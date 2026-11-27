import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Share,
  View,
  Text,
  StyleSheet } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppIcon } from '../components/common/AppIcon';
import { MediaStage } from '../components/media/MediaStage';
import { mediaStageFromUris } from '../contracts/mediaStage';
import { useHaptic } from '../hooks/useHaptic';
import { useToast } from '../context/ToastContext';
import { FlagshipScreen } from '../components/flagship';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Control, Radius, Space, ZIndex } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { savePublishedFileToDevice } from '../services/publishedMediaSave';

type Props = NativeStackScreenProps<RootStackParamList, 'ChatMediaPreview'>;

/**
 * A photo or clip sent in a conversation, opened at reading size.
 *
 * Presentation belongs to `MediaStage`: pinch / pan-while-zoomed / double-tap
 * zoom, drag-to-dismiss with rubber band, per-frame load failure with retry,
 * poster-first video with an explicit Play control, and the close affordance
 * are the same here as on a product page. This file owns only what is
 * specific to a chat attachment — the sender and timestamp caption, Save and
 * Share, and the state shown when the attachment itself is missing.
 *
 * It used to carry its own 120-line zoom implementation and a legacy
 * `compat/Video`, which is why a chat photo could not be panned while zoomed
 * with the same bounds as a product photo, had no placeholder pipeline, and
 * showed a bare broken frame when the URL expired.
 */
export default function ChatMediaPreviewScreen({ navigation, route }: Props) {
  const { mediaUri, mediaType = 'image', senderLabel, timestamp, messageId } = route.params;
  const haptic = useHaptic();
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const { show } = useToast();
  const { t } = useAppTranslation('messaging');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const [mediaFailed, setMediaFailed] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);

  const hasUri = Boolean(mediaUri && mediaUri.length > 0);
  // A chat row carries a URL, not a media record: no placeholder, no rendition
  // ladder, no author alt text. The contract states that plainly instead of
  // inventing any of it. The label the app already uses for the frame is
  // supplied so the media is not silent to a screen reader.
  const items = useMemo(
    () => mediaStageFromUris(hasUri ? [mediaUri] : [], {
      kind: mediaType,
      altText: t('mediaPreview.mediaA11y'),
    }),
    [hasUri, mediaUri, mediaType, t],
  );
  const canActOnMedia = hasUri && !mediaFailed;

  const close = useCallback(() => {
    haptic.light();
    navigation.goBack();
  }, [haptic, navigation]);

  const handleSave = async () => {
    if (saveBusy || !canActOnMedia) return;
    setSaveBusy(true);
    haptic.light();
    try {
      const extension = mediaType === 'video' ? 'mp4' : 'jpg';
      const result = await savePublishedFileToDevice({
        uri: mediaUri,
        fileName: `thryft-chat-${messageId ?? 'media'}.${extension}` });
      if (result.ok) {
        haptic.medium();
        show(t('mediaPreview.saved'), 'success');
      } else if (result.cause === 'permission_denied') {
        show(t('mediaPreview.savePermission'), 'info');
      } else if (result.cause === 'playlist_only') {
        show(t('mediaPreview.saveUnavailable'), 'info');
      } else {
        show(t('mediaPreview.saveError'), 'error');
      }
    } catch {
      show(t('mediaPreview.saveError'), 'error');
    } finally {
      setSaveBusy(false);
    }
  };

  const handleShare = async () => {
    if (!canActOnMedia) return;
    haptic.light();
    try {
      await Share.share({ url: mediaUri, message: mediaUri });
    } catch {
      // Dismissed or failed — the sheet reports its own outcome.
    }
  };

  const actions = canActOnMedia ? (
    <>
      <AnimatedPressable
        style={styles.actionBtn}
        onPress={handleSave}
        disabled={saveBusy}
        activeOpacity={0.7}
        scaleValue={0.97}
        hapticFeedback="light"
        accessibilityLabel={t('mediaPreview.saveA11y')}
        accessibilityRole="button"
        accessibilityState={{ busy: saveBusy }}
      >
        {saveBusy ? (
          <ActivityIndicator size="small" color={colors.scrimTextPrimary} />
        ) : (
          <AppIcon name="download" size="md" color="scrimTextPrimary" accessible={false} />
        )}
      </AnimatedPressable>
      <AnimatedPressable
        style={styles.actionBtn}
        onPress={handleShare}
        activeOpacity={0.7}
        scaleValue={0.97}
        hapticFeedback="light"
        accessibilityLabel={t('mediaPreview.shareA11y')}
        accessibilityRole="button"
      >
        <AppIcon name="share" size="md" color="scrimTextPrimary" accessible={false} />
      </AnimatedPressable>
    </>
  ) : undefined;

  // Who sent it and when, attached to the media it describes.
  const caption = (senderLabel || timestamp) ? (
    <View style={styles.caption}>
      {senderLabel ? <Text style={styles.captionSender}>{senderLabel}</Text> : null}
      {timestamp ? <Text style={styles.captionTime}>{timestamp}</Text> : null}
    </View>
  ) : undefined;

  if (!hasUri) {
    // The attachment is gone, not still loading. Nothing here can be retried,
    // so the state offers the one action that is real: leave.
    return (
      <FlagshipScreen scrollEnabled={false}>
        <View style={styles.missing}>
          <AppIcon name="image" size="display" color="textSecondary" accessible={false} />
          <Text style={styles.missingTitle}>{t('mediaPreview.unavailable')}</Text>
          <Text style={styles.missingSubtitle}>{t('mediaPreview.unavailableSubtitle')}</Text>
        </View>
        <AnimatedPressable
          style={[styles.closeBtn, { top: Math.max(insets.top + Space.sm, Space.md) }]}
          onPress={close}
          activeOpacity={0.7}
          scaleValue={0.97}
          accessibilityLabel={t('mediaPreview.closeA11y')}
          accessibilityRole="button">
          <AppIcon name="close" size="lg" color="scrimTextPrimary" accessible={false} />
        </AnimatedPressable>
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen scrollEnabled={false}>
      <MediaStage
        items={items}
        presentation="fullscreen"
        chrome="none"
        canvasColor={colors.background}
        onClose={close}
        actions={actions}
        caption={caption}
        // A clip the user opened deliberately is not an ambient preview.
        videoMuted={false}
        onMediaFailure={() => setMediaFailed(true)}
        onMediaRecovered={() => setMediaFailed(false)}
        labels={{
          close: t('mediaPreview.closeA11y'),
          retry: t('common.retry'),
          photoUnavailable: t('mediaPreview.unavailable'),
        }}
      />
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    missing: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      gap: Space.smMd },
    missingTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary },
    missingSubtitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary },
    closeBtn: {
      position: 'absolute',
      left: Space.md,
      zIndex: ZIndex.elevated,
      width: Control.hit,
      height: Control.hit,
      borderRadius: Radius.full,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center' },
    actionBtn: {
      width: Control.hit,
      height: Control.hit,
      borderRadius: Radius.full,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center' },
    caption: {
      alignItems: 'center',
      gap: Space.xs,
      paddingVertical: Space.md,
      paddingHorizontal: Space.md,
      borderRadius: Radius.md,
      backgroundColor: colors.overlay },
    captionSender: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.scrimTextPrimary },
    captionTime: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.scrimTextSecondary } });
}
