import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  useWindowDimensions,
  Pressable } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle } from 'react-native-reanimated';
import { FieldGeometry, Space, Radius, HitSlop } from '../../theme/designTokens';
import { SheetChrome } from '../../theme/sheetChrome';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { IconSize } from '../../theme/iconTokens';

interface AttachmentReviewSheetProps {
  visible: boolean;
  uri: string;
  mediaType: 'image' | 'video';
  onClose: () => void;
  onSend: (caption: string) => void;
}

export function AttachmentReviewSheet({
  visible,
  uri,
  mediaType,
  onClose,
  onSend }: AttachmentReviewSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const { height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const [caption, setCaption] = useState('');
  const [shouldRender, setShouldRender] = useState(visible);
  const translateY = useSharedValue(height);

  useEffect(() => {
    if (visible) {
      setShouldRender(true);
      setCaption('');
      translateY.value = 0;
    } else if (shouldRender) {
      translateY.value = height;
      const t = setTimeout(() => setShouldRender(false), reducedMotion ? 0 : 300);
      return () => clearTimeout(t);
    }
  }, [visible, reducedMotion]);

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: 1 - translateY.value / height }));

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }] }));

  if (!shouldRender) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="auto">
      <Reanimated.View style={[styles.overlay, { backgroundColor: colors.overlay }, overlayStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      </Reanimated.View>
      <Reanimated.View style={[styles.sheet, { backgroundColor: colors.surface, maxHeight: height * 0.85 }, sheetStyle]}>
        <View style={[styles.handle, { backgroundColor: colors.border }]} />
        <View style={styles.header}>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
            {t('attachments.reviewTitle')}
          </Text>
          <Pressable
            onPress={onClose}
            hitSlop={{ top: HitSlop.around(IconSize.lg), bottom: HitSlop.around(IconSize.lg), left: 12, right: 12 }}
            accessibilityLabel={t('attachments.cancelAttachment')}
            accessibilityRole="button"
          >
            <AppIcon concept="close" size="lg" color="textPrimary" decorative />
          </Pressable>
        </View>

        <View style={[styles.previewWrap, { backgroundColor: colors.background }]}>
          <CachedImage
            uri={uri}
            style={styles.preview}
            contentFit="contain"
          />
          {mediaType === 'video' && (
            <View style={styles.videoBadge}>
              <AppIcon name="play-circle" size="hero" color="textInverse" decorative />
            </View>
          )}
        </View>

        <View style={styles.captionRow}>
          <TextInput
            style={[styles.captionInput, { backgroundColor: colors.surfaceAlt, color: colors.textPrimary }]}
            value={caption}
            onChangeText={setCaption}
            placeholder={t('attachments.captionPlaceholder')}
            placeholderTextColor={colors.textMuted}
            multiline
            maxLength={500}
            accessibilityLabel={t('attachments.captionAccessibility')}
            accessibilityRole="text"
          />
          <Pressable
            onPress={() => onSend(caption.trim())}
            style={[styles.sendBtn, { backgroundColor: colors.brand }]}
            accessibilityLabel={t('attachments.sendAttachment')}
            accessibilityRole="button"
          >
            <AppIcon name="arrow-up" size="md" color="textInverse" decorative />
          </Pressable>
        </View>
      </Reanimated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill },
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingBottom: Space.xxl + Space.sm },
  handle: {
    width: SheetChrome.grabber.width,
    height: SheetChrome.grabber.height,
    borderRadius: SheetChrome.grabber.borderRadius,
    alignSelf: 'center',
    marginTop: Space.sm },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Space.xs,
    minHeight: SheetChrome.header.minHeight },
  headerTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  previewWrap: {
    marginHorizontal: Space.md,
    marginVertical: Space.sm,
    borderRadius: Radius.md,
    overflow: 'hidden',
    minHeight: 200,
    maxHeight: 350,
    justifyContent: 'center',
    alignItems: 'center' },
  preview: {
    width: '100%',
    height: '100%',
    minHeight: 200,
    maxHeight: 350 },
  videoBadge: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center' },
  captionRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingTop: Space.xs },
  captionInput: {
    flex: 1,
    // A caption is a sentence: two lines of body visible from the first keystroke, capped at four so the sheet's
    // send control stays on screen. Both numbers are rows × the line height of the type this field is set in plus
    // its own Space.sm padding. The 40pt floor this field carried held 1.2 lines of the text it renders.
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    minHeight: FieldGeometry.multiline(2, TypographyV2.body, Space.sm),
    maxHeight: FieldGeometry.cap(4, TypographyV2.body, Space.sm),
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: Radius.full,
    justifyContent: 'center',
    alignItems: 'center' } });
