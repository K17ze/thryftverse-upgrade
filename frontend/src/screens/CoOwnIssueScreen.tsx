import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppIcon } from '../components/common/AppIcon';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import { Control, Space, Radius, DockConstants } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AppButton } from '../components/ui/AppButton';
import { AppInput } from '../components/ui/AppInput';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { useToast } from '../context/ToastContext';
import { fetchCoOwnAssetById, createCoOwnAssetIssue } from '../services/marketApi';
import { haptics } from '../utils/haptics';
import { useConnectivity } from '../hooks/useConnectivity';
import { CoOwnStickyActionDock, CoOwnOfflineBanner } from '../components/coown';
import { useScreenCaptureProtection } from '../platform/screenCapture';
import { parseApiError } from '../lib/apiClient';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'CoOwnIssue'>;

type IssueCategory = 'dispute' | 'technical' | 'fraud' | 'other';

const CATEGORIES: ReadonlyArray<{ value: IssueCategory; icon: 'alert-circle-outline' | 'bug-outline' | 'warning-outline' | 'chatbox-ellipses-outline' }> = [
  { value: 'dispute', icon: 'alert-circle-outline' },
  { value: 'technical', icon: 'bug-outline' },
  { value: 'fraud', icon: 'warning-outline' },
  { value: 'other', icon: 'chatbox-ellipses-outline' },
];

export default function CoOwnIssueScreen({ navigation, route }: Props) {
  useScreenCaptureProtection();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const { show } = useToast();
  const { isOffline } = useConnectivity();
  const insets = useSafeAreaInsets();
  const scrollBottomPadding = Math.max(insets.bottom, Space.md) + DockConstants.singleActionHeight;
  const [category, setCategory] = useState<IssueCategory | null>(null);
  const [description, setDescription] = useState('');
  const [assetTitle, setAssetTitle] = useState<string | null>(null);
  const [isAssetTitleLoading, setIsAssetTitleLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [submittedCaseId, setSubmittedCaseId] = useState<string | null>(null);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [descriptionError, setDescriptionError] = useState<string | null>(null);

  const assetId = route.params?.assetId;

  // Fetch the asset title so we can show it instead of the raw UUID.
  React.useEffect(() => {
    if (!assetId) return;
    let cancelled = false;
    setIsAssetTitleLoading(true);
    fetchCoOwnAssetById(assetId)
      .then((asset) => {
        if (!cancelled) {
          setAssetTitle(asset.title);
          setIsAssetTitleLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAssetTitle(null);
          setIsAssetTitleLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, [assetId]);

  const handleSubmit = async () => {
    // Inline validation — clear errors first, then re-validate
    let hasError = false;
    if (!category) {
      setCategoryError(t('reportIssue.errorCategoryRequired'));
      hasError = true;
    } else {
      setCategoryError(null);
    }
    if (description.trim().length < 10) {
      setDescriptionError(t('reportIssue.errorDescriptionMin'));
      hasError = true;
    } else {
      setDescriptionError(null);
    }
    if (hasError) {
      haptics.error();
      return;
    }
    if (!assetId) {
      show(t('reportIssue.errorMissingAsset'), 'error');
      return;
    }

    // Offline — fail fast and keep the draft rather than letting the
    // request hang and die on a network error toast.
    if (isOffline) {
      show(t('reportIssue.offlineNotice'), 'info');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await createCoOwnAssetIssue({
        assetId,
        category: category as IssueCategory,
        description: description.trim(),
      });
      haptics.success();
      setSubmittedCaseId(result.id);
      setIsSubmitted(true);
      show(t('reportIssue.submitSuccess'), 'success');
    } catch (error) {
      haptics.error();
      // Draft is preserved — user can retry without re-entering
      const parsed = parseApiError(error, t('reportIssue.submitError'));
      show(parsed.message, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('reportIssue.title')}
          subtitle={t('reportIssue.subtitle')}
          onBack={() => navigation.goBack()}
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <CoOwnOfflineBanner isOffline={isOffline} />
      <KeyboardAwareScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: scrollBottomPadding }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {isSubmitted && submittedCaseId ? (
          /* ── Confirmation view with case reference ── */
          <View style={styles.confirmation}>
            <View style={[styles.confirmationIcon, { backgroundColor: colors.success }]}>
              <AppIcon concept="check" size="xl" color="surface" decorative />
            </View>
            <Text style={[styles.confirmationTitle, { color: colors.textPrimary }]}>
              {t('reportIssue.caseSubmitted')}
            </Text>
            <Text style={[styles.confirmationCaseId, { color: colors.textSecondary }]}>
              {t('reportIssue.caseReference', { ref: submittedCaseId.slice(-8).toUpperCase() })}
            </Text>
            <Text style={[styles.confirmationText, { color: colors.textMuted }]}>
              {t('reportIssue.caseBody')}
            </Text>
            {assetId && (
              <View style={[styles.assetContext, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <AppIcon concept="cart" size="sm" color="textMuted" decorative />
                <Text style={[styles.assetContextLabel, { color: colors.textMuted }]}>{t('reportIssue.itemLabel')}</Text>
                <Text style={[styles.assetContextText, { color: colors.textPrimary }]} numberOfLines={1}>
                  {assetTitle ?? t('reportIssue.itemUnavailable')}
                </Text>
              </View>
            )}
          </View>
        ) : (
          <>
            {/* Asset context — show title, not UUID */}
            {assetId && (
              <View style={[styles.assetContext, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <AppIcon concept="cart" size="sm" color="textMuted" decorative />
                <Text style={[styles.assetContextLabel, { color: colors.textMuted }]}>{t('reportIssue.itemLabel')}</Text>
                <Text style={[styles.assetContextText, { color: colors.textPrimary }]} numberOfLines={1}>
                  {assetTitle ?? (isAssetTitleLoading ? t('reportIssue.itemLoading') : t('reportIssue.itemUnavailable'))}
                </Text>
              </View>
            )}

            {/* Issue category — flat radio rows, hairline-separated */}
            <View>
              <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>{t('reportIssue.categoryLabel')}</Text>
              <View>
                {CATEGORIES.map((cat) => {
                  const active = category === cat.value;
                  const catLabel = String(t(`reportIssue.categories.${cat.value}`));
                  return (
                    <Pressable
                      key={cat.value}
                      style={({ pressed }) => [
                        styles.categoryRow,
                        { borderBottomColor: colors.borderSubtle, opacity: pressed ? 0.7 : 1 },
                      ]}
                      onPress={() => { haptics.selection(); setCategory(cat.value); setCategoryError(null); }}
                      accessibilityRole="radio"
                      accessibilityLabel={catLabel}
                      accessibilityState={{ selected: active, checked: active }}
                    >
                      <AppIcon name={cat.icon} size="sm" color={active ? 'brand' : 'textMuted'} decorative />
                      <Text
                        style={[
                          styles.categoryRowText,
                          { color: colors.textPrimary, fontFamily: active ? TypographyV2.bodyStrong.fontFamily : TypographyV2.body.fontFamily },
                        ]}
                      >
                        {catLabel}
                      </Text>
                      {active ? <AppIcon name="checkmark" size="sm" color="textPrimary" decorative /> : null}
                    </Pressable>
                  );
                })}
              </View>
              {categoryError && (
                <Text style={[styles.inlineError, { color: colors.dangerText }]}>
                  {categoryError}
                </Text>
              )}
            </View>

            {/* Description */}
            <View style={{ marginTop: Space.lg }}>
              <AppInput
                label={t('reportIssue.descriptionLabel')}
                placeholder={t('reportIssue.descriptionPlaceholder')}
                value={description}
                onChangeText={(text) => { setDescription(text); setDescriptionError(null); }}
                maxLength={4000}
                multiline
                numberOfLines={5}
                textAlignVertical="top"
                containerStyle={{ marginBottom: 0 }}
              />
              {descriptionError && (
                <Text style={[styles.inlineError, { color: colors.dangerText }]}>
                  {descriptionError}
                </Text>
              )}
            </View>

            {/* Where the report goes — one muted line, no trust card */}
            <Text style={[styles.noteLine, { color: colors.textMuted }]}>
              {t('reportIssue.noteLine')}
            </Text>
          </>
        )}
      </KeyboardAwareScrollView>

      {/* Sticky action dock */}
      <CoOwnStickyActionDock>
        {isSubmitted ? (
          <AppButton
            title={t('common:buttons.done')}
            onPress={() => navigation.goBack()}
            variant="primary"
            size="lg"
            hapticFeedback="medium"
            accessibilityLabel={t('reportIssue.closeA11y')}
            style={{ flex: 1 }}
          />
        ) : (
          <AppButton
            title={isSubmitting ? t('reportIssue.submitting') : t('reportIssue.submit')}
            onPress={handleSubmit}
            variant="primary"
            size="lg"
            loading={isSubmitting}
            disabled={isSubmitting || !category || description.trim().length < 10}
            hapticFeedback="medium"
            accessibilityLabel={t('reportIssue.submitA11y')}
            style={{ flex: 1 }}
          />
        )}
      </CoOwnStickyActionDock>
    </FlagshipScreen>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
  },
  assetContext: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.smPlus,
    marginBottom: Space.lg,
  },
  assetContextLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    lineHeight: TypographyV2.meta.lineHeight,
  },
  assetContextText: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
  },
  sectionLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginBottom: Space.sm,
    letterSpacing: TypographyV2.meta.letterSpacing,
    lineHeight: TypographyV2.meta.lineHeight,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minHeight: Control.row,
    paddingVertical: Space.smPlus,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  categoryRowText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    letterSpacing: TypographyV2.body.letterSpacing,
    lineHeight: TypographyV2.body.lineHeight,
  },
  noteLine: {
    marginTop: Space.lg,
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing,
    lineHeight: TypographyV2.metaCopy.lineHeight,
  },
  inlineError: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight,
    marginTop: Space.xs,
  },
  // ── Confirmation ──
  confirmation: {
    alignItems: 'center',
    paddingVertical: Space.xl,
    gap: Space.sm,
  },
  confirmationIcon: {
    width: 56,
    height: 56,
    borderRadius: Radius.full,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Space.sm,
  },
  confirmationTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
  },
  confirmationCaseId: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  confirmationText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    lineHeight: TypographyV2.body.lineHeight,
    textAlign: 'center',
    paddingHorizontal: Space.lg,
  },
});
