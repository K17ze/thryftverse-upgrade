import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, ScrollView, TextInput, Switch, useWindowDimensions, Keyboard } from 'react-native';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { AppIcon } from '../../components/common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, Space } from '../../theme/designTokens';
import { useCreatorSelector, type CreatorContextValue } from '../core/session/CreatorContext';
import { CreatorCanvas } from '../canvas/CreatorCanvas';
import { AppDatePicker } from '../../components/primitives/AppDatePicker';
import { useHaptic } from '../../hooks/useHaptic';
import { useConnectivity } from '../../hooks/useConnectivity';
import { KeyboardAwareScrollView, KeyboardStickyView } from '../../platform/keyboard/KeyboardProvider';
import { createPublishStyles as createStyles } from './CreatorPublishStyles';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { CreatorPublicationTools } from './CreatorPublicationTools';
import { CreatorPrimaryButton } from '../controls/CreatorPrimaryButton';
export function PublishReview({
  document, onPublish, onSaveDraft, onOpenPreview,
}: {
  document: CreatorContextValue['document'];
  onPublish: () => void;
  onSaveDraft: () => Promise<void>;
  onOpenPreview?: () => void;
}) {
  const updateMetadata = useCreatorSelector((v) => v.updateMetadata);
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const haptic = useHaptic();
  const { isOffline } = useConnectivity();
  const { width } = useWindowDimensions();
  const captionRef = useRef<TextInput>(null);
  const [captionError, setCaptionError] = useState('');
  const [captionFocused, setCaptionFocused] = useState(false);
  const [footerHeight, setFooterHeight] = useState(112);
  const isMultiPage = document.pages.length > 1;
  const coverPageIndex = Math.min(document.metadata.coverPageIndex ?? 0, Math.max(0, document.pages.length - 1));
  const coverPage = document.pages[coverPageIndex];
  const ratio = document.canvas.aspectRatio;
  const previewWidth = Math.min(width - Space.md * 4, 240 * ratio);
  const previewHeight = previewWidth / ratio;
  const thumbWidth = 64;
  const thumbHeight = thumbWidth / ratio;
  const audience = document.metadata.visibility === 'public' ? 'public' : 'private';
  const captionRequired = document.type === 'poster';

  const validateCaption = useCallback(() => {
    const invalid = captionRequired && document.metadata.caption.trim().length === 0;
    setCaptionError(invalid ? t('publish.review.captionErrorRequired') : '');
    return !invalid;
  }, [captionRequired, document.metadata.caption, t]);

  // ── Publish scheduling ────────────────────────────────────────────
  // `metadata.scheduledFor` is the contract: the workflow creates a
  // server-owned schedule row when set and publishes at that time.
  const scheduledFor = document.metadata.scheduledFor;
  const scheduledDate = useMemo(() => (scheduledFor ? new Date(scheduledFor) : null), [scheduledFor]);
  const isScheduled = scheduledDate != null;
  // Local draft while picking — committed to the document on a 400ms
  // debounce so wheel ticks don't produce a history entry per tick.
  const [scheduleDraft, setScheduleDraft] = useState<Date>(() => scheduledDate ?? new Date(Date.now() + 60 * 60 * 1000));
  const scheduleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (scheduleTimerRef.current) clearTimeout(scheduleTimerRef.current); }, []);

  const handleSchedulePick = useCallback((date: Date) => {
    setScheduleDraft(date);
    if (scheduleTimerRef.current) clearTimeout(scheduleTimerRef.current);
    scheduleTimerRef.current = setTimeout(() => {
      updateMetadata({ scheduledFor: date.toISOString() });
    }, 400);
  }, [updateMetadata]);

  const scheduleError = useMemo(() => {
    if (!scheduledDate) return '';
    return scheduledDate.getTime() <= Date.now() ? t('publish.review.pickFutureTime') : '';
  }, [scheduledDate, t]);

  const formattedSchedule = useMemo(() => {
    if (!scheduledDate) return '';
    return scheduledDate.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }, [scheduledDate]);

  const handlePublish = () => {
    if (!validateCaption()) {
      haptic.warning();
      captionRef.current?.focus();
      return;
    }
    if (scheduleError) {
      haptic.warning();
      return;
    }
    Keyboard.dismiss();
    onPublish();
  };

  return (
    <View style={styles.reviewBody}>
      <KeyboardAwareScrollView
        style={styles.scrollBody}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        bottomOffset={footerHeight + Space.md}
      >
        <View style={styles.previewSection}>
          <Pressable
            onPress={onOpenPreview}
            disabled={!onOpenPreview}
            style={({ pressed }) => [styles.coverPreview, { width: previewWidth, height: previewHeight, opacity: pressed ? 0.86 : 1 }]}
            accessibilityLabel={isMultiPage ? t('publish.review.previewPage', { index: coverPageIndex + 1, count: document.pages.length }) : t('publish.review.previewComposition')}
            accessibilityHint={onOpenPreview ? t('publish.review.previewOpenHint') : undefined}
            accessibilityRole={onOpenPreview ? 'button' : 'image'}
            accessibilityState={{ disabled: !onOpenPreview }}
          
            hitSlop={Control.glyphHitSlop}>
            {coverPage && <CreatorCanvas document={document} page={coverPage} canvasWidth={previewWidth} canvasHeight={previewHeight} mode="preview" />}
            {onOpenPreview && (
              <View style={styles.previewExpand}>
                <AppIcon name="expand-outline" size="md" color="scrimTextPrimary" decorative />
              </View>
            )}
          </Pressable>
          {isMultiPage && (
            <>
              <Text style={styles.previewHint}>{t('publish.review.coverPage', { index: coverPageIndex + 1, count: document.pages.length })}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.coverContainer}>
                {document.pages.map((page, index) => (
                  <AnimatedPressable
                    key={page.id}
                    onPress={() => { haptic.selection(); updateMetadata({ coverPageIndex: index }); }}
                    style={[styles.coverThumbWrap, coverPageIndex === index && styles.coverThumbActive]}
                    accessibilityLabel={t('publish.review.usePageAsCover', { index: index + 1 })}
                    accessibilityHint={t('publish.review.setAsCoverHint')}
                    accessibilityRole="button"
                    accessibilityState={{ selected: coverPageIndex === index }}
                  
                    hitSlop={Control.glyphHitSlop}>
                    <CreatorCanvas document={document} page={page} canvasWidth={thumbWidth} canvasHeight={thumbHeight} mode="preview" />
                    {coverPageIndex === index && <View style={styles.coverBadge}><AppIcon concept="check" size="micro" color="textInverse" decorative /></View>}
                  </AnimatedPressable>
                ))}
              </ScrollView>
            </>
          )}
        </View>

        <View style={styles.captionHeader}>
          <Text style={styles.sectionLabel}>{captionRequired ? t('publish.review.captionRequired') : t('publish.review.captionOptional')}</Text>
          <Text style={styles.captionCount} accessibilityLabel={t('publish.review.captionCountLabel', { count: document.metadata.caption.length })}
          accessibilityHint={t('publish.review.captionCountHint')}>{document.metadata.caption.length}/2,200</Text>
        </View>
        <TextInput
          ref={captionRef}
          style={[styles.captionInput, captionFocused && { borderColor: colors.brand }, Boolean(captionError) && { borderColor: colors.danger }]}
          placeholder={t('publish.review.captionPlaceholder')}
          placeholderTextColor={colors.textMuted}
          value={document.metadata.caption}
          onChangeText={(caption) => {
            updateMetadata({ caption });
            if (captionError && caption.trim()) setCaptionError('');
          }}
          onFocus={() => setCaptionFocused(true)}
          onBlur={() => { setCaptionFocused(false); validateCaption(); }}
          multiline
          maxLength={2200}
          accessibilityLabel={captionRequired ? t('publish.review.captionA11yRequired') : t('publish.review.captionA11yOptional')}
          accessibilityHint={captionError || t('publish.review.captionLimitHint')}
        />
        {Boolean(captionError) && <Text style={styles.captionErrorText} accessibilityRole="alert" accessibilityLiveRegion="polite">{captionError}</Text>}

        <Text style={styles.sectionLabel}>{t('publish.review.audienceLabel')}</Text>
        <View style={styles.audienceSegment} accessibilityRole="radiogroup" accessibilityLabel={t('publish.review.audienceLabel')}
        accessibilityHint={t('publish.review.audienceHint')}>
          {(['public', 'private'] as const).map((option) => {
            const selected = audience === option;
            return (
              <AnimatedPressable
                key={option}
                onPress={() => { haptic.selection(); updateMetadata({ visibility: option }); }}
                style={[styles.audienceSegmentBtn, selected && styles.audienceSegmentBtnActive]}
                accessibilityLabel={option === 'public' ? t('publish.review.audiencePublic') : t('publish.review.audiencePrivate')}
                accessibilityHint={t('publish.review.audienceOptionHint')}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
              >
                <AppIcon name={option === 'public' ? 'globe-outline' : 'lock-closed-outline'} size="md" color={selected ? 'textInverse' : 'textSecondary'} decorative />
                <Text style={[styles.audienceSegmentText, selected && styles.audienceSegmentTextActive]}>{option === 'public' ? t('publish.review.audiencePublic') : t('publish.review.audiencePrivate')}</Text>
              </AnimatedPressable>
            );
          })}
        </View>
        <Text style={styles.previewHint}>{audience === 'public' ? t('publish.review.audiencePublicHint') : t('publish.review.audiencePrivateHint')}</Text>

        {document.type === 'poster' && (
          <View>
            <View style={styles.publishOptionRow}>
              <Text style={styles.publishOptionLabel}>{t('publish.review.allowReplies')}</Text>
              <Switch value={document.metadata.allowReplies} onValueChange={(allowReplies) => { haptic.selection(); updateMetadata({ allowReplies }); }} accessibilityLabel={t('publish.review.allowReplies')}
              accessibilityHint={t('publish.review.allowRepliesHint')} trackColor={{ false: colors.border, true: colors.brand }} thumbColor={colors.surface} />
            </View>
            <View style={styles.publishOptionRow}>
              <Text style={styles.publishOptionLabel}>{t('publish.review.allowReactions')}</Text>
              <Switch value={document.metadata.allowReactions} onValueChange={(allowReactions) => { haptic.selection(); updateMetadata({ allowReactions }); }} accessibilityLabel={t('publish.review.allowReactions')} accessibilityHint={t('publish.review.allowReactionsHint')} trackColor={{ false: colors.border, true: colors.brand }} thumbColor={colors.surface} />
            </View>
          </View>
        )}

        {/* Publish time — "Now" or a scheduled slot. The schedule path is
            server-owned (worker publishes at dueAt); this control only sets
            `metadata.scheduledFor`, which the publish workflow reads. */}
        <Text style={styles.sectionLabel}>{t('publish.review.publishTime')}</Text>
        <View style={styles.audienceSegment} accessibilityRole="radiogroup" accessibilityLabel={t('publish.review.publishTime')}
        accessibilityHint={t('publish.review.publishTimeHint')}>
          {(['now', 'later'] as const).map((option) => {
            const selected = (option === 'later') === isScheduled;
            return (
              <AnimatedPressable
                key={option}
                onPress={() => {
                  haptic.selection();
                  if (option === 'now') {
                    if (scheduleTimerRef.current) clearTimeout(scheduleTimerRef.current);
                    updateMetadata({ scheduledFor: undefined });
                  } else {
                    updateMetadata({ scheduledFor: scheduleDraft.toISOString() });
                  }
                }}
                style={[styles.audienceSegmentBtn, selected && styles.audienceSegmentBtnActive]}
                accessibilityLabel={option === 'now' ? t('publish.review.shareNow') : t('publish.review.scheduleForLater')}
                accessibilityHint={t('publish.review.timingHint')}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
              >
                <AppIcon name={option === 'now' ? 'send-outline' : 'time-outline'} size="md" color={selected ? 'textInverse' : 'textSecondary'} decorative />
                <Text style={[styles.audienceSegmentText, selected && styles.audienceSegmentTextActive]}>{option === 'now' ? t('publish.review.now') : t('publish.review.later')}</Text>
              </AnimatedPressable>
            );
          })}
        </View>
        {isScheduled && (
          <View>
            <AppDatePicker
              value={scheduleDraft}
              mode="datetime"
              minDate={new Date(Date.now() + 5 * 60 * 1000)}
              maxDate={new Date(Date.now() + 75 * 24 * 60 * 60 * 1000)}
              label={t('publish.review.publishAt')}
              onChange={handleSchedulePick}
            />
            {scheduleError ? (
              <Text style={styles.captionErrorText} accessibilityRole="alert">{scheduleError}</Text>
            ) : (
              <Text style={styles.previewHint}>{t('publish.review.goesLive', { time: formattedSchedule })}</Text>
            )}
          </View>
        )}
        <CreatorPublicationTools document={document} />
      </KeyboardAwareScrollView>

      <KeyboardStickyView>
        <View style={styles.stickyFooter} onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}>
          {isOffline && <Text style={styles.offlineBannerText} accessibilityLiveRegion="polite">{t('publish.review.offlineBanner')}</Text>}
          {/* The publish CTA is the department's canonical primary action: it carries the
              haptic, the press spring from the canonical scale, and the button role the
              hand-rolled version left out. The contextual hint stays here because this
              surface knows what the button will do — publish now, or go live at a time. */}
          <CreatorPrimaryButton
            label={isScheduled ? t('publish.review.schedule') : t('common:buttons.share')}
            onPress={handlePublish}
            disabled={isOffline}
            accessibilityLabel={isScheduled ? t('publish.review.schedulePost') : t('common:buttons.share')}
            accessibilityHint={isScheduled ? t('publish.review.schedulePostHint', { time: formattedSchedule }) : (audience === 'public' ? t('publish.review.sharePublicHint') : t('publish.review.sharePrivateHint'))}
          />
          <AnimatedPressable onPress={() => { Keyboard.dismiss(); void onSaveDraft(); }} style={styles.draftBtn} accessibilityLabel={t('publish.review.saveDraft')} accessibilityHint={t('publish.review.saveDraftHint')} accessibilityRole="button">
            <Text style={styles.draftBtnText}>{t('publish.review.saveDraft')}</Text>
          </AnimatedPressable>
        </View>
      </KeyboardStickyView>
    </View>
  );
}
