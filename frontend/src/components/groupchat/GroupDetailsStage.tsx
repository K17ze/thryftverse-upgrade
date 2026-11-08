/**
 * GroupDetailsStage — stage 2 of the create-group flow: cover photo,
 * group photo (mosaic preview), name/description fields, participant
 * list, create error banner and the sticky "Create Group" action, plus
 * the media source sheet. Extracted verbatim from CreateGroupChatScreen.
 */
import React, { useMemo } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { AppInput } from '../ui/AppInput';
import { AppButton } from '../ui/AppButton';
import { Caption } from '../ui/Text';
import { FlagshipScreen, FlagshipHeader } from '../flagship';
import { GroupAvatarMosaic, type MosaicMember } from '../chat/GroupAvatarMosaic';
import { GroupMediaSourceSheet, type GroupMediaSource } from '../chat/GroupMediaSourceSheet';
import { KeyboardAwareStickyAction } from '../../platform/keyboard';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { HitSlop, Space } from '../../theme/designTokens';
import { getAestheticPresets } from '../../constants/groupAesthetics';
import type { SelectableUser } from '../../utils/chatGroupHelpers';
import { createGroupChatStyles } from './createGroupChatStyles';
import { IconSize } from '../../theme/iconTokens';

export interface GroupDetailsStageProps {
  title: string;
  onTitleChange: (title: string) => void;
  description: string;
  onDescriptionChange: (description: string) => void;
  createError: string;
  onRetryCreate: () => void;
  isCreating: boolean;
  isUploadingPhoto: boolean;
  isUploadingCover: boolean;
  avatarDisplayUri: string | null;
  coverDisplayUri: string | null;
  onPickGroupPhoto: () => void;
  onPickCoverPhoto: () => void;
  onRemoveGroupPhoto: () => void;
  onRemoveCoverPhoto: () => void;
  mosaicMembers: MosaicMember[];
  mosaicGroupId: string;
  avatarUploadFailed: boolean;
  avatarUploadError: string | null;
  onRetryAvatarUpload: () => void;
  selectedIds: string[];
  selectedUsers: Map<string, SelectableUser>;
  onCreateGroup: () => void;
  onBack: () => void;
  mediaSheetVisible: boolean;
  mediaSheetTarget: 'avatar' | 'cover';
  onCloseMediaSheet: () => void;
  onSelectMediaSource: (source: GroupMediaSource) => void;
  onSelectPreset: (url: string) => void;
}

export function GroupDetailsStage({
  title,
  onTitleChange,
  description,
  onDescriptionChange,
  createError,
  onRetryCreate,
  isCreating,
  isUploadingPhoto,
  isUploadingCover,
  avatarDisplayUri,
  coverDisplayUri,
  onPickGroupPhoto,
  onPickCoverPhoto,
  onRemoveGroupPhoto,
  onRemoveCoverPhoto,
  mosaicMembers,
  mosaicGroupId,
  avatarUploadFailed,
  avatarUploadError,
  onRetryAvatarUpload,
  selectedIds,
  selectedUsers,
  onCreateGroup,
  onBack,
  mediaSheetVisible,
  mediaSheetTarget,
  onCloseMediaSheet,
  onSelectMediaSource,
  onSelectPreset,
}: GroupDetailsStageProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('groups');
  const styles = useMemo(() => createGroupChatStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  return (
    <FlagshipScreen header={<FlagshipHeader title={t('create.detailsTitle')} onBack={onBack} />} scrollEnabled={false}>
      <KeyboardAwareStickyAction
        style={styles.detailsRoot}
        contentContainerStyle={styles.detailsContent}
        keyboardShouldPersistTaps="always"
        stickyAction={
          <>
            {createError ? (
              <View style={styles.createErrorBanner}>
                <AppIcon name="alert" variant="filled" size="sm" color="dangerText" accessible={false} />
                <Text style={styles.createErrorText}>{createError}</Text>
                <AnimatedPressable
                  onPress={onRetryCreate}
                  hitSlop={HitSlop.around(IconSize.compact)}
                  accessibilityRole="button"
                  accessibilityLabel={t('create.retryCreate')}
                >
                  <Text style={styles.retryText}>{t('common:buttons.retry')}</Text>
                </AnimatedPressable>
              </View>
            ) : null}
            <View style={[styles.stickyAction, { paddingBottom: Math.max(insets.bottom, Space.sm) + 8 }]}>
              <AppButton
                style={[styles.createBtn, (!title.trim() || isCreating || isUploadingPhoto || isUploadingCover) && styles.createBtnDisabled]}
                variant="primary"
                size="md"
                align="center"
                title={isCreating ? t('create.creating') : (isUploadingPhoto || isUploadingCover) ? t('create.uploadingPhoto') : t('create.createGroup')}
                onPress={onCreateGroup}
                disabled={!title.trim() || isCreating || isUploadingPhoto || isUploadingCover}
                accessibilityLabel={isCreating ? t('create.creatingA11y') : t('create.createGroupA11y')}
                accessibilityRole="button"
              />
            </View>
          </>
        }
      >
        {/* Cover + avatar as one composed identity block — the avatar
            straddles the cover's bottom edge with a background ring (same
            grammar as the edit-group and group-info surfaces). Tapping
            either object opens the media sheet, which owns
            camera/gallery/presets/remove — no ad-hoc remove chrome. */}
        <AnimatedPressable
          onPress={onPickCoverPhoto}
          disabled={isUploadingCover}
          style={styles.coverSelector}
          accessibilityRole="button"
          accessibilityLabel={coverDisplayUri ? t('hero.changeCover') : t('create.addCover')}
          accessibilityHint={t('create.mediaHint')}
        >
          {coverDisplayUri ? (
            <CachedImage
              uri={coverDisplayUri}
              style={styles.coverImage}
              contentFit="cover"
              priority="high"
            />
          ) : (
            <View style={[styles.coverPlaceholder, { backgroundColor: colors.surfaceAlt }]}>
              <AppIcon name="image" size="lg" color="textMuted" accessible={false} />
              <Text style={[styles.coverPlaceholderText, { color: colors.textMuted }]}>
                {isUploadingCover ? t('create.uploading') : t('create.addCover')}
              </Text>
            </View>
          )}
          {isUploadingCover ? (
            <View style={styles.coverUploadingOverlay}>
              <ActivityIndicator size="small" color={colors.scrimTextPrimary} />
            </View>
          ) : null}
        </AnimatedPressable>

        <View style={styles.avatarSelectorWrap}>
          <AnimatedPressable
            onPress={onPickGroupPhoto}
            disabled={isUploadingPhoto}
            style={styles.avatarSelectorPressable}
            accessibilityRole="button"
            accessibilityLabel={avatarDisplayUri ? t('hero.changePhoto') : t('create.setPhoto')}
            accessibilityHint={t('create.mediaHint')}
          >
            <GroupAvatarMosaic
              members={mosaicMembers}
              groupPhoto={avatarDisplayUri}
              fallbackInitials={title.trim() || 'G'}
              groupId={mosaicGroupId}
              size={Space.xxl + Space.xl}
            />
            {isUploadingPhoto ? (
              <View style={styles.avatarUploadingOverlay}>
                <ActivityIndicator size="small" color={colors.scrimTextPrimary} />
              </View>
            ) : (
              <View style={styles.cameraBadge}>
                <AppIcon name="camera" variant="filled" size="xs" color="textInverse" accessible={false} />
              </View>
            )}
          </AnimatedPressable>
          {!avatarDisplayUri || isUploadingPhoto ? (
            <Caption color={colors.textMuted} style={styles.avatarHint}>
              {isUploadingPhoto
                ? t('create.uploadingPhotoHint')
                : t('create.mosaicHint')}
            </Caption>
          ) : null}
          {avatarUploadFailed ? (
            <View style={styles.mediaErrorRow}>
              <AppIcon name="warning" size="micro" color="dangerText" accessible={false} />
              <Text style={[styles.mediaErrorText, { color: colors.dangerText }]} numberOfLines={2}>
                {avatarUploadError}
              </Text>
              <Pressable
                onPress={onRetryAvatarUpload}
                hitSlop={HitSlop.around(IconSize.compact)}
                accessibilityRole="button"
                accessibilityLabel={t('create.retryUpload')}
              >
                <Text style={[styles.retryText, { color: colors.brand }]}>{t('common:buttons.retry')}</Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        <View style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>{t('create.nameLabel')}</Text>
          <AppInput
            value={title}
            onChangeText={onTitleChange}
            placeholder={t('create.namePlaceholder')}
            placeholderTextColor={colors.textMuted}
            maxLength={80}
            inputContainerStyle={styles.fieldInputWrap}
            inputStyle={styles.fieldInput}
            accessibilityLabel={t('create.nameInputA11y')}
            accessibilityHint={t('create.nameInputHint')}
          />
        </View>

        <View style={styles.fieldGroup}>
          <Text style={styles.fieldLabel}>{t('create.descriptionOptional')}</Text>
          <AppInput
            value={description}
            onChangeText={onDescriptionChange}
            placeholder={t('create.descriptionPlaceholder')}
            placeholderTextColor={colors.textMuted}
            maxLength={280}
            multiline
            inputContainerStyle={styles.fieldInputWrapMultiline}
            inputStyle={styles.fieldInputMultiline}
            accessibilityLabel={t('create.descriptionInputA11y')}
            accessibilityHint={t('create.descriptionInputHint')}
          />
          <Text style={styles.charCount}>{description.length}/280</Text>
        </View>

        <View style={styles.participantSection}>
          <View style={styles.participantHeader}>
            <Text style={styles.fieldLabel}>{t('members.totalCount', { count: selectedIds.length })}</Text>
          </View>
          {selectedIds.map((id) => {
            const user = selectedUsers.get(id);
            const displayName = user?.displayName ?? user?.username ?? t('members.unknownUser');
            return (
              <View key={id} style={styles.participantRow}>
                {user?.avatar ? (
                  <CachedImage uri={user.avatar} style={styles.participantAvatar} contentFit="cover" />
                ) : (
                  <View style={styles.participantAvatarPlaceholder}>
                    <Text style={styles.participantAvatarText}>{displayName[0]?.toUpperCase() ?? '?'}</Text>
                  </View>
                )}
                <View style={styles.participantTextWrap}>
                  <Text style={styles.participantName} numberOfLines={1}>{displayName}</Text>
                  <Text style={styles.participantHandle} numberOfLines={1}>@{user?.username}</Text>
                </View>
              </View>
            );
          })}
        </View>
      </KeyboardAwareStickyAction>
      <GroupMediaSourceSheet
        visible={mediaSheetVisible}
        onClose={onCloseMediaSheet}
        onSelect={onSelectMediaSource}
        title={mediaSheetTarget === 'avatar' ? t('a11y.groupPhoto') : t('create.coverPhoto')}
        presets={getAestheticPresets(mediaSheetTarget)}
        onSelectPreset={onSelectPreset}
        canRemove={mediaSheetTarget === 'avatar' ? Boolean(avatarDisplayUri) : Boolean(coverDisplayUri)}
        onRemove={mediaSheetTarget === 'avatar' ? onRemoveGroupPhoto : onRemoveCoverPhoto}
      />
    </FlagshipScreen>
  );
}
