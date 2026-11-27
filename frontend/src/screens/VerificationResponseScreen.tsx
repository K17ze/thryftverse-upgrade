import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
  ActivityIndicator } from 'react-native';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { ChromeGeometry, Space, Radius, Control, LetterSpacing, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { CachedImage } from '../components/CachedImage';
import { AppButton } from '../components/ui/AppButton';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { useStore } from '../store/useStore';
import {
  fetchCoOwnRecourseStatus,
  respondToVerificationDemand,
  type CoOwnVerificationDemand,
  type CoOwnRecourseStatus } from '../services/marketApi';
import { uploadMedia } from '../services/mediaUpload';
import { parseApiError } from '../lib/apiClient';
import { RootStackParamList } from '../navigation/types';
import { readerLocale } from '../utils/readerLocale';
import { coOwnDemandTypeLabel } from '../utils/coOwnVerification';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { IconSize } from '../theme/iconTokens';

type RouteT = RouteProp<RootStackParamList, 'VerificationResponse'>;

/* The evidence limits are one contract, stated in four places: the picker's
   selection limit, the two guards, the counter and the notes field. They were
   bare `6` and `2000` literals in each, and `6` was also baked into copy. */
const MAX_EVIDENCE_PHOTOS = 6;
const MAX_EVIDENCE_NOTES = 2000;

/* A demand type the app does not model keeps the generic prompt rather than
   inventing guidance for a request it does not understand. */
const GUIDANCE_KEYS = ['authenticity', 'possession', 'condition', 'inspection'];
const PROOF_KEYS = ['authenticity', 'possession', 'condition', 'inspection'];
const CLOSED_TITLE_KEYS = ['expired', 'failed'];
const CLOSED_BODY_KEYS = ['expired', 'failed'];

export default function VerificationResponseScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteT>();
  const assetId = route.params?.assetId ?? '';
  const demandId = route.params?.demandId ?? 0;
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { show } = useToast();
  const haptic = useHaptic();

  const [recourseStatus, setRecourseStatus] = useState<CoOwnRecourseStatus | null>(null);
  const [demand, setDemand] = useState<CoOwnVerificationDemand | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [evidencePhotos, setEvidencePhotos] = useState<string[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [evidenceNotes, setEvidenceNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasResponded, setHasResponded] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const status = await fetchCoOwnRecourseStatus(assetId);
      setRecourseStatus(status);
      const found = status.verificationDemands.find((d) => d.id === demandId) ?? null;
      setDemand(found);
      if (found?.status === 'responded' || found?.status === 'compliant') {
        setHasResponded(true);
      }
    } catch (err) {
      const parsed = parseApiError(err);
      setError(parsed.message);
    } finally {
      setIsLoading(false);
    }
  }, [assetId, demandId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handlePickPhotos = useCallback(async () => {
    if (evidencePhotos.length >= MAX_EVIDENCE_PHOTOS) {
      show(t('common:listingMedia.limitReached'), 'info');
      return;
    }
    haptic.light();
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        show(t('verification.response.galleryPermission'), 'error');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 0.85,
        selectionLimit: MAX_EVIDENCE_PHOTOS - evidencePhotos.length });
      if (result.canceled || !result.assets?.length) return;
      setIsUploading(true);
      const uploaded: string[] = [];
      for (const asset of result.assets) {
        const uploadedMedia = await uploadMedia(asset.uri, 'evidence');
        uploaded.push(uploadedMedia.publicUrl);
      }
      setEvidencePhotos((prev) => [...prev, ...uploaded]);
      show(t('verification.response.attached', { count: uploaded.length }), 'success');
    } catch {
      show(t('verification.response.uploadBatchFailed'), 'error');
    } finally {
      setIsUploading(false);
    }
  }, [evidencePhotos.length, haptic, show, t]);

  const handleTakePhoto = useCallback(async () => {
    if (evidencePhotos.length >= MAX_EVIDENCE_PHOTOS) {
      show(t('common:listingMedia.limitReached'), 'info');
      return;
    }
    haptic.light();
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        show(t('verification.response.cameraPermission'), 'error');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 0.85 });
      if (result.canceled || !result.assets?.length) return;
      setIsUploading(true);
      const asset = result.assets[0];
      const uploadedMedia = await uploadMedia(asset.uri, 'evidence');
      setEvidencePhotos((prev) => [...prev, uploadedMedia.publicUrl]);
      show(t('verification.response.attachedOne'), 'success');
    } catch {
      show(t('verification.response.uploadFailed'), 'error');
    } finally {
      setIsUploading(false);
    }
  }, [evidencePhotos.length, haptic, show, t]);

  const handleRemovePhoto = useCallback((index: number) => {
    haptic.light();
    setEvidencePhotos((prev) => prev.filter((_, i) => i !== index));
  }, [haptic]);

  const handleSubmit = useCallback(async () => {
    haptic.medium();
    setIsSubmitting(true);
    try {
      // The evidence is the set the seller attached, and it is sent as a set.
      // This used to send the first photo and write the remaining URLs into the
      // notes field as a sentence, which meant the record held a paragraph
      // where it should have held evidence — and the answered demand could only
      // ever show one of the photographs that had been taken.
      const notes = evidenceNotes.trim() || undefined;

      await respondToVerificationDemand(assetId, demandId, evidencePhotos, notes);
      show(t('verification.response.submitted'), 'success');
      setHasResponded(true);
      haptic.success();
      // Navigate back after a brief delay so the user sees the success state
      setTimeout(() => {
        navigation.goBack();
      }, 1200);
    } catch (err) {
      const parsed = parseApiError(err);
      show(parsed.message, 'error');
    } finally {
      setIsSubmitting(false);
    }
  }, [evidencePhotos, evidenceNotes, assetId, demandId, haptic, show, navigation, t]);

  // ── States ──
  if (isLoading) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('verification.response.title')} onBack={() => navigation.goBack()} />}>
        <FlagshipState variant="loading" title={t('verification.response.loading')} />
      </FlagshipScreen>
    );
  }

  if (error) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('verification.response.title')} onBack={() => navigation.goBack()} />}>
        <FlagshipState
          variant="error"
          title={t('verification.response.loadFailed')}
          subtitle={error}
          actionLabel={t('common:buttons.retry')}
          onAction={() => void loadData()}
        />
      </FlagshipScreen>
    );
  }

  if (!demand) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('verification.response.title')} onBack={() => navigation.goBack()} />}>
        <FlagshipState
          variant="empty"
          title={t('verification.response.notFoundTitle')}
          subtitle={t('verification.response.notFoundBody')}
          actionLabel={t('common:accessibility.goBack')}
          onAction={() => navigation.goBack()}
        />
      </FlagshipScreen>
    );
  }

  // If already responded or closed
  if (hasResponded || demand.status === 'responded' || demand.status === 'compliant') {
    // The contract carries the whole set; `evidenceUrl` is its first entry. A
    // demand answered before the set existed has one, and one is a complete
    // answer — read the set, and let a single URL be a set of one.
    const evidence = demand.evidenceUrls?.length
      ? demand.evidenceUrls
      : demand.evidenceUrl ? [demand.evidenceUrl] : [];
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('verification.response.title')} onBack={() => navigation.goBack()} />}>
        <View style={styles.respondedContainer}>
          <View style={[styles.respondedIcon, { backgroundColor: colors.surfaceAlt }]}>
            <AppIcon concept="success" variant="filled" size="display" color="successText" decorative />
          </View>
          <Text style={[styles.respondedTitle, { color: colors.textPrimary }]}>
            {t('verification.response.submittedTitle')}
          </Text>
          <Text style={[styles.respondedSub, { color: colors.textSecondary }]}>
            {t('verification.response.submittedBody')}
          </Text>
          {evidence.length > 0 && (
            <View style={[styles.evidencePreview, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
              {/* Every item that was attached, in the order it was attached. One
                  thumbnail for a six-photo answer was the old contract speaking,
                  not the seller's evidence. */}
              <View style={styles.evidenceThumbs}>
                {evidence.map((uri, index) => (
                  <CachedImage
                    key={`${uri}-${index}`}
                    uri={uri}
                    style={styles.evidenceThumb}
                    contentFit="cover"
                  />
                ))}
              </View>
              {demand.respondedAt && (
                /* The headline above already states that evidence was submitted;
                   the label restated it and the date sat underneath unlabelled.
                   The row's real information is when. */
                <View style={styles.evidenceInfo}>
                  <Text style={[styles.evidenceDate, { color: colors.textSecondary }]}>
                    {t('verification.respondedOn', {
                      date: new Date(demand.respondedAt).toLocaleDateString(readerLocale(), {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric' }) })}
                  </Text>
                </View>
              )}
            </View>
          )}
        </View>
      </FlagshipScreen>
    );
  }

  // If demand is no longer pending (expired, failed, etc.)
  if (demand.status !== 'pending') {
    /* The terminal headline names the outcome; it used to render the raw server
       enum for every status except `expired`. `closedTitle.other` / `closedBody.other`
       cover a status the app has not been given a treatment for. */
    const outcomeKey = CLOSED_TITLE_KEYS.includes(demand.status) ? demand.status : 'other';
    const bodyKey = CLOSED_BODY_KEYS.includes(demand.status) ? demand.status : 'other';
    const statusIcon: React.ComponentProps<typeof Ionicons>['name'] = demand.status === 'expired' ? 'time-outline'
      : demand.status === 'failed' ? 'close-circle'
      : 'alert-circle-outline';

    return (
      <FlagshipScreen header={<FlagshipHeader title={t('verification.response.title')} onBack={() => navigation.goBack()} />}>
        <View style={styles.respondedContainer}>
          <View style={[styles.respondedIcon, { backgroundColor: colors.surfaceAlt }]}>
            <AppIcon name={statusIcon} size="display" color="textMuted" decorative />
          </View>
          <Text style={[styles.respondedTitle, { color: colors.textPrimary }]}>
            {t(`verification.response.closedTitle.${outcomeKey}`)}
          </Text>
          <Text style={[styles.respondedSub, { color: colors.textSecondary }]}>
            {t(`verification.response.closedBody.${bodyKey}`)}
          </Text>
        </View>
      </FlagshipScreen>
    );
  }

  // ── Main response form ──
  const deadline = new Date(demand.deadline);
  const now = new Date();
  const daysLeft = Math.ceil((deadline.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  const isOverdue = deadline < now;
  const canSubmit = evidencePhotos.length > 0 && !isSubmitting && !isUploading;

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('verification.response.title')} onBack={() => navigation.goBack()} />}
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <KeyboardAwareScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {/* Demand details */}
        <View>
          <View style={[styles.demandCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            <View style={styles.demandTypeRow}>
              <View style={[styles.demandTypeIcon, { backgroundColor: colors.surfaceAlt }]}>
                <AppIcon
                  name={demand.demandType === 'inspection' ? 'eye' : 'document'}
                  size="md"
                  color="brand"
                  decorative
                />
              </View>
              <View style={styles.demandTypeInfo}>
                {/* The header of this screen already reads "Respond to Verification";
                    the eyebrow above the demand type restated it. The type is the
                    label this card needs and the type alone. */}
                <Text style={[styles.demandTypeTitle, { color: colors.textPrimary }]}>
                  {coOwnDemandTypeLabel(t, demand.demandType)}
                </Text>
              </View>
            </View>

            {/* Deadline badge */}
            <View style={[styles.deadlineBadge, {
              backgroundColor: isOverdue ? colors.dangerSubtle : colors.surfaceAlt }]}>
              <AppIcon
                concept={isOverdue ? 'warning' : 'pending'}
                size="xs"
                color={isOverdue ? 'dangerText' : 'textMuted'}
                decorative
              />
              <Text style={[styles.deadlineBadgeText, {
                color: isOverdue ? colors.dangerText : colors.textSecondary }]}>
                {isOverdue
                  ? t('verification.response.dueNow')
                  : daysLeft <= 0
                  ? t('verification.response.dueToday')
                  : t('verification.response.daysRemaining', { count: daysLeft })}
              </Text>
            </View>

            {/* Guidance */}
            <Text style={[styles.guidanceText, { color: colors.textSecondary }]}>
              {t(GUIDANCE_KEYS.includes(demand.demandType)
                ? `verification.response.guidance.${demand.demandType}`
                : 'verification.response.guidance.fallback')}
            </Text>
          </View>
        </View>

        {/* Evidence photo upload */}
        <View>
          <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
            {t('verification.response.photosLabel')}
          </Text>
          <Text style={[styles.sectionHint, { color: colors.textSecondary }]}>
            {t(PROOF_KEYS.includes(demand.demandType)
              ? `verification.response.proof.${demand.demandType}`
              : 'verification.response.proof.fallback')}
          </Text>
          {evidencePhotos.length === 0 && (
            /* The primary control is disabled until one photo exists. Stating the
               requirement next to the control is what makes that disabled state
               legible; it is removed once it is satisfied. */
            <Text style={[styles.sectionHint, { color: colors.textMuted }]}>
              {t('verification.response.minimumOne')}
            </Text>
          )}

          {evidencePhotos.length > 0 && (
            <View style={styles.photoGrid}>
              {evidencePhotos.map((uri, index) => (
                <View key={uri + index} style={styles.photoTileWrap}>
                  <CachedImage
                    uri={uri}
                    style={styles.photoTile}
                    containerStyle={{ width: 100, height: 100, borderRadius: Radius.md }}
                    contentFit="cover"
                  />
                  <Pressable
                    style={styles.photoRemoveBtn}
                    onPress={() => handleRemovePhoto(index)}
                    hitSlop={HitSlop.around(IconSize.standard)}
                    accessibilityRole="button"
                    accessibilityLabel={t('verification.response.removePhotoA11y', { position: index + 1 })}
                  >
                    <AppIcon concept="close" variant="filled" size="standard" color="dangerText" decorative />
                  </Pressable>
                </View>
              ))}
            </View>
          )}

          {/* Upload buttons */}
          <View style={styles.uploadRow}>
            <AnimatedPressable
              style={[styles.uploadBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
              onPress={handleTakePhoto}
              activeOpacity={0.8}
              scaleValue={0.97}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={t('verification.response.cameraA11y')}
            >
              <AppIcon concept="camera" size="standard" color="brand" decorative />
              <Text style={[styles.uploadBtnText, { color: colors.textPrimary }]}>
                {t('verification.response.cameraLabel')}
              </Text>
            </AnimatedPressable>

            <AnimatedPressable
              style={[styles.uploadBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
              onPress={handlePickPhotos}
              activeOpacity={0.8}
              scaleValue={0.97}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={t('verification.response.galleryA11y')}
            >
              {isUploading ? (
                <ActivityIndicator size="small" color={colors.brand} />
              ) : (
                <AppIcon concept="gallery" size="standard" color="brand" decorative />
              )}
              <Text style={[styles.uploadBtnText, { color: colors.textPrimary }]}>
                {t('verification.response.galleryLabel')}
              </Text>
            </AnimatedPressable>
          </View>
          <Text style={[styles.photoCount, { color: colors.textMuted }]}>
            {t('common:listingMedia.photoCount', { count: evidencePhotos.length, max: MAX_EVIDENCE_PHOTOS })}
          </Text>
        </View>

        {/* Evidence notes */}
        <View>
          <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
            {t('verification.response.notesLabel')}
          </Text>
          <View style={[styles.inputCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            <TextInput
              style={[styles.input, { color: colors.textPrimary }]}
              placeholder={t('verification.response.contextPlaceholder')}
              placeholderTextColor={colors.textMuted}
              multiline
              textAlignVertical="top"
              value={evidenceNotes}
              onChangeText={setEvidenceNotes}
              maxLength={MAX_EVIDENCE_NOTES}
            />
            <Text style={[styles.charCount, { color: colors.textMuted }]}>
              {evidenceNotes.length}/{MAX_EVIDENCE_NOTES}
            </Text>
          </View>
        </View>

        {/* Liability warning */}
        <View>
          <View style={[styles.warningBox, { backgroundColor: colors.warningSubtle, borderColor: colors.warningBorder }]}>
            <AppIcon concept="lock" size="compact" color="warningText" decorative />
            <Text style={[styles.warningText, { color: colors.textSecondary }]}>
              {t('verification.response.liabilityWarning')}
            </Text>
          </View>
        </View>

        {/* Submit button */}
        <View style={styles.footer}>
          <AppButton
            title={isSubmitting ? t('verification.response.submitting') : t('verification.response.submit')}
            onPress={handleSubmit}
            disabled={!canSubmit}
            variant="primary"
            size="lg"
            hapticFeedback="medium"
            accessibilityLabel={t('verification.response.submitA11y')}
          />
        </View>
      </KeyboardAwareScrollView>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    scrollContent: {
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: ChromeGeometry.screenBottomInset },
    respondedContainer: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: Space.xxl,
      paddingHorizontal: Space.lg },
    respondedIcon: {
      width: Space.xxl + Space.xl,
      height: Space.xxl + Space.xl,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: Space.md },
    respondedTitle: {
      fontSize: TypographyV2.screenTitle.size,
      fontFamily: TypographyV2.screenTitle.fontFamily,
      lineHeight: TypographyV2.screenTitle.lineHeight,
      letterSpacing: TypographyV2.screenTitle.letterSpacing,
      textAlign: 'center',
      marginBottom: Space.sm },
    respondedSub: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      lineHeight: TypographyV2.body.lineHeight,
      textAlign: 'center',
      maxWidth: Space.xxl * 6 - Space.sm },
    evidencePreview: {
      flexDirection: 'column',
      gap: Space.sm,
      marginTop: Space.lg,
      padding: Space.md,
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth },
    /* The submitted set, wrapped rather than scrolled: an answer's evidence is
       read once, not paged through, and six items must not shrink to icons. */
    evidenceThumbs: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.sm },
    evidenceThumb: {
      width: Space.xxl + Space.sm,
      height: Space.xxl + Space.sm,
      borderRadius: Radius.md },
    evidenceInfo: {
      flex: 1,
      gap: Space.xxs },
    evidenceDate: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily },
    demandCard: {
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      padding: Space.md,
      marginBottom: Space.lg },
    demandTypeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      marginBottom: Space.sm },
    demandTypeIcon: {
      width: Control.chrome + Space.xs,
      height: Control.chrome + Space.xs,
      borderRadius: Radius.md,
      alignItems: 'center',
      justifyContent: 'center' },
    demandTypeInfo: {
      flex: 1,
      gap: Space.xxs },
    demandTypeTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing },
    deadlineBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xsSm,
      borderRadius: Radius.md,
      marginBottom: Space.sm,
      alignSelf: 'flex-start' },
    deadlineBadgeText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    guidanceText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      lineHeight: TypographyV2.body.lineHeight },
    sectionLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: LetterSpacing.wide + 0.18,
      textTransform: 'uppercase',
      marginBottom: Space.xs },
    sectionHint: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      lineHeight: TypographyV2.meta.lineHeight,
      marginBottom: Space.sm },
    photoGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.sm,
      marginBottom: Space.sm },
    photoTileWrap: {
      position: 'relative' },
    photoTile: {
      width: Space.xxl * 2 + Space.xs,
      height: Space.xxl * 2 + Space.xs,
      borderRadius: Radius.md },
    photoRemoveBtn: {
      position: 'absolute',
      top: -6,
      right: -6,
      zIndex: 1 },
    uploadRow: {
      flexDirection: 'row',
      gap: Space.sm },
    uploadBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xs,
      paddingVertical: Space.smMd,
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth },
    uploadBtnText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily },
    photoCount: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      marginTop: Space.xs,
      textAlign: 'center' },
    inputCard: {
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      padding: Space.md,
      minHeight: Space.lg * 5 },
    input: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      lineHeight: TypographyV2.body.lineHeight,
      minHeight: Space.xxl + Space.xl,
      padding: 0 },
    charCount: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      textAlign: 'right',
      marginTop: Space.xs },
    warningBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.sm,
      padding: Space.md,
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      marginTop: Space.lg },
    warningText: {
      flex: 1,
      fontSize: TypographyV2.metaCopy.size,
      fontFamily: TypographyV2.metaCopy.fontFamily,
      lineHeight: TypographyV2.metaCopy.lineHeight },
    footer: {
      marginTop: Space.lg } });
}
