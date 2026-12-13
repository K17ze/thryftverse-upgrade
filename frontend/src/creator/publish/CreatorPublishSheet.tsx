import { Control, HitSlop } from '../../theme/designTokens';
import React from 'react';
import { View, Text, ActivityIndicator, Share } from 'react-native';
import { AppIcon } from '../../components/common/AppIcon';
import { SheetContainer } from '../shared/CreatorAnimations';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { useCreatorPublishWorkflow, REVIEW_STATE, type CreatorPublishSheetProps } from './useCreatorPublishWorkflow';
export type { CreatorPublishSheetProps } from './useCreatorPublishWorkflow';
import { PublishReview } from './CreatorPublishReview';
import { SharingStateView, ErrorStateView, SuccessView, UnknownOutcomeView, ConflictStateView, ScheduleFailedView, ConfirmationView, formatScheduledDate } from './CreatorPublishStates';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export function CreatorPublishSheet({ visible, onClose, editingLookId, onOpenPreview }: CreatorPublishSheetProps) {
  const { t } = useAppTranslation('creator');
  const { document, navigation, colors, haptic, reduceMotion, publishState, setPublishState, isCheckingResult, canRetryOriginal, handleRetryOriginal, styles, stage, progressAnimatedStyle, uploadManager, handleClose, handlePublish, handleSaveDraftWithState, handleCancelUpload, handleRetry, handleSaveDraftFromError, handleCheckPublishResult, handleCheckSchedule, handleRetrySchedule, handleReloadFromServer, handleDuplicateAsNewDraft, errorMessage, publishedId, scheduleError } = useCreatorPublishWorkflow({ visible, onClose, editingLookId });
  if (!visible && stage === 'review') return null;
  return (
    <SheetContainer visible={visible} onClose={handleClose} maxHeight={0.85}>
        <View style={styles.header}>
          <Text style={styles.title}>{t('common:buttons.share')}</Text>
          <AnimatedPressable onPress={handleClose} style={styles.closeBtn} accessibilityLabel={t('publish.closeShare')} accessibilityHint={t('publish.closeShareHint')} hitSlop={HitSlop.around(Control.hit)}>
            <AppIcon concept="close" size="standard" color="textPrimary" decorative />
          </AnimatedPressable>
        </View>

        {stage === 'review' && (
          <PublishReview document={document} onPublish={handlePublish} onSaveDraft={handleSaveDraftWithState} onOpenPreview={onOpenPreview} />
        )}

        {stage === 'saving' && (
          <View style={styles.centerState}>
            <ActivityIndicator size="small" color={colors.brand} />
            <Text style={styles.centerStateTitle}>{t('publish.savingDraft')}</Text>
          </View>
        )}

        {(stage === 'uploading' || stage === 'processing' || stage === 'publishing') && (
          <SharingStateView
            colors={colors}
            stage={stage}
            progressAnimatedStyle={progressAnimatedStyle}
            progress={uploadManager.progress}
            jobs={stage === 'uploading' ? uploadManager.jobs : []}
            cancelling={publishState.tag === 'uploading' && Boolean(publishState.cancelling)}
            onCancel={stage === 'uploading' ? handleCancelUpload : undefined}
            isOffline={stage === 'uploading' && uploadManager.isOffline}
            etaSeconds={stage === 'uploading' ? uploadManager.etaSeconds : undefined}
          />
        )}

        {stage === 'success' && (
          <SuccessView
            colors={colors}
            reduceMotion={reduceMotion}
            onDone={() => {
              haptic.selection();
              onClose();
              setPublishState(REVIEW_STATE);
            }}
            onView={publishedId ? () => {
              haptic.selection();
              onClose();
              setPublishState(REVIEW_STATE);
              if (document.type === 'look') {
                navigation.replace('LookDetail', { lookId: publishedId });
              } else {
                navigation.replace('PosterViewer', { storyId: publishedId });
              }
            } : undefined}
            onShare={publishedId ? () => {
              haptic.selection();
              // Share-out parity: poster shares carry the canonical story
              // URL; looks carry caption + Look ID (matches LookDetail's
              // share path — no look deep-link exists yet).
              const isLook = document.type === 'look';
              const message = isLook
                ? (document.metadata.caption
                    ? `${document.metadata.caption}\n\n${t('publish.lookIdLabel')} ${publishedId}`
                    : `${t('publish.lookShareFallback')}\n\n${t('publish.lookIdLabel')} ${publishedId}`)
                : `https://thryftverse.com/story/${publishedId}`;
              void Share.share(isLook ? { title: t('publish.lookShareTitle'), message } : { message });
            } : undefined}
          />
        )}

        {stage === 'scheduled' && (
          <ConfirmationView
            colors={colors}
            reduceMotion={reduceMotion}
            icon="time-outline"
            iconColor={colors.brand}
            title={t('publish.scheduledTitle')}
            body={publishState.tag === 'scheduled' && publishState.dueAt
              ? `${document.type === 'look' ? t('publish.lookWillGoLive') : t('publish.storyWillGoLive')}\n${formatScheduledDate(publishState.dueAt)}`
              : (document.type === 'look' ? t('publish.lookIsScheduled') : t('publish.storyIsScheduled'))}
            primaryAction={{
              label: t('publish.newPost'),
              onPress: () => {
                haptic.selection();
                onClose();
                setPublishState(REVIEW_STATE);
                navigation.navigate('CreatorStudio', { type: document.type });
              },
              accessibilityLabel: t('publish.createNewPost'),
              accessibilityHint: t('publish.createNewPostHint'),
            }}
            secondaryAction={{
              label: t('common:buttons.done'),
              onPress: () => {
                haptic.selection();
                onClose();
                setPublishState(REVIEW_STATE);
                navigation.navigate('CreatorStudio', { type: document.type });
              },
              accessibilityLabel: t('publish.backToStudio'),
              accessibilityHint: t('publish.backToStudioHint'),
            }}
          />
        )}

        {stage === 'error' && (
          <ErrorStateView
            colors={colors}
            reduceMotion={reduceMotion}
            errorMessage={errorMessage}
            uploadJobs={publishState.tag === 'error' && publishState.uploadJobIds ? uploadManager.jobs : undefined}
            uploadsOffline={uploadManager.isOffline}
            canRetry={publishState.tag === 'error' ? publishState.canRetry : false}
            canSaveDraft={publishState.tag === 'error' ? publishState.canSaveDraft : false}
            onRetry={handleRetry}
            onSaveDraft={handleSaveDraftFromError}
            onBack={() => {
              haptic.selection();
              setPublishState(REVIEW_STATE);
            }}
          />
        )}

        {stage === 'unknown' && (
          <UnknownOutcomeView
            colors={colors}
            reduceMotion={reduceMotion}
            detail={errorMessage}
            isChecking={isCheckingResult}
            onCheck={handleCheckPublishResult}
            onRetryOriginal={canRetryOriginal ? handleRetryOriginal : undefined}
          />
        )}

        {stage === 'scheduleUnknown' && (
          <UnknownOutcomeView
            colors={colors}
            reduceMotion={reduceMotion}
            detail={errorMessage}
            isChecking={isCheckingResult}
            onCheck={handleCheckSchedule}
            checkLabel={t('publish.checkSchedule')}
          />
        )}

        {stage === 'conflict' && (
          <ConflictStateView
            colors={colors}
            reduceMotion={reduceMotion}
            errorMessage={errorMessage}
            onReload={() => {
              haptic.selection();
              void handleReloadFromServer();
            }}
            onDuplicate={() => {
              haptic.selection();
              handleDuplicateAsNewDraft();
            }}
          />
        )}

        {stage === 'scheduleFailed' && (
          <ScheduleFailedView
            colors={colors}
            reduceMotion={reduceMotion}
            scheduleError={scheduleError}
            onRetrySchedule={handleRetrySchedule}
            onPublishNow={handlePublish}
            onBack={() => {
              haptic.selection();
              setPublishState(REVIEW_STATE);
            }}
          />
        )}
    </SheetContainer>
  );
}
