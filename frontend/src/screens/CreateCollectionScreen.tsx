import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
  ScrollView } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { AppIcon } from '../components/common/AppIcon';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { track } from '../analytics';
import { useBackendData } from '../context/BackendDataContext';
import { useToast } from '../context/ToastContext';
import { useAppTheme } from '../theme/ThemeContext';
import type { ThemeColors } from '../theme/ThemeContext';
import { Elevation, HitSlop, Radius, Space, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppButton } from '../components/ui/AppButton';
import { AppInput } from '../components/ui/AppInput';
import { CachedImage } from '../components/CachedImage';
import { useHaptic } from '../hooks/useHaptic';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import type { Listing } from '../domain';
import { IconSize } from '../theme/iconTokens';
import { getAccountScope, isAccountScopeCurrent } from '../lib/accountScope';
import { isRequestNotSent } from '../lib/requestOutcome';
import { parseApiError } from '../lib/apiClient';
import { useAppTranslation } from '../i18n/useAppTranslation';

type NavT = NativeStackNavigationProp<RootStackParamList>;

const MOSAIC_SIZE = 72;

export default function CreateCollectionScreen() {
  const navigation = useNavigation<NavT>();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { show } = useToast();
  const { t } = useAppTranslation('collection');
  const haptic = useHaptic();
  const { formatFromFiat } = useFormattedPrice();
  const createCollectionOnApi = useStore((state) => state.createCollectionOnApi);
  const addToCollectionOnApi = useStore((state) => state.addToCollectionOnApi);
  const savedProducts = useStore((state) => state.savedProducts);
  const { listings } = useBackendData();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Saved listings available for selection
  const savedListings = useMemo(
    () => listings.filter((l) => savedProducts.includes(l.id)),
    [listings, savedProducts]
  );

  const selectedListings = useMemo(
    () => savedListings.filter((l) => selectedIds.has(l.id)),
    [savedListings, selectedIds]
  );

  // Cover mosaic images — first 2-4 selected items
  const mosaicImages = useMemo(
    () => selectedListings.slice(0, 4).map((l) => l.images?.[0]).filter(Boolean) as string[],
    [selectedListings]
  );

  const canSubmit = name.trim().length > 0 && !isSubmitting;

  const toggleItem = useCallback((itemId: string) => {
    haptic.light();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  }, [haptic]);

  const handleCreate = useCallback(async () => {
    if (!canSubmit || submittingRef.current) return;
    submittingRef.current = true;
    const scope = getAccountScope();
    haptic.medium();
    setIsSubmitting(true);

    try {
      const trimmed = name.trim();
      const newId = await createCollectionOnApi(trimmed, description.trim() || undefined, isPrivate);
      if (!isAccountScopeCurrent(scope)) return;
      // Add selected items to the collection via API
      let unconfirmedItems = 0;
      for (const itemId of selectedIds) {
        if (!isAccountScopeCurrent(scope)) return;
        try {
          await addToCollectionOnApi(newId, itemId);
        } catch {
          // A network failure can occur after the server committed the add.
          // Do not call it a failure or repeat it without checking the board.
          unconfirmedItems += 1;
        }
      }
      if (!isAccountScopeCurrent(scope)) return;
      track('collection_created', { collection_id: newId });
      if (mountedRef.current && isAccountScopeCurrent(scope)) {
        show(unconfirmedItems > 0
          ? t('create.toastUnconfirmed', { count: unconfirmedItems })
          : t('create.toastCreated'), unconfirmedItems > 0 ? 'info' : 'success');
        navigation.replace('CollectionDetail', { collectionId: newId });
      }
    } catch (error) {
      if (mountedRef.current && isAccountScopeCurrent(scope)) {
        const notSent = isRequestNotSent(error);
        // The server's name-uniqueness rule (eBay
        // bc_watch_common_list_rename_name_not_unique grammar) gets its own
        // honest line — a duplicate name is a reason, not an unknown failure.
        const nameInUse = parseApiError(error).code === 'COLLECTION_NAME_IN_USE';
        show(notSent
          ? t('create.toastNotSent')
          : nameInUse
            ? t('create.toastNameInUse')
            : t('create.toastUnknown'), 'error');
      }
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) setIsSubmitting(false);
    }
  }, [canSubmit, haptic, name, description, isPrivate, selectedIds, createCollectionOnApi, addToCollectionOnApi, show, t, navigation]);

  const renderMosaic = () => {
    if (mosaicImages.length === 0) return null;
    const count = Math.min(mosaicImages.length, 4);
    if (count === 1) {
      return (
        <View style={[styles.mosaicTile, { width: MOSAIC_SIZE, height: MOSAIC_SIZE }]}>
          <CachedImage uri={mosaicImages[0]} style={styles.mosaicImg} contentFit="cover" accessible={false} />
        </View>
      );
    }
    // 2x2 grid
    const tiles = mosaicImages.slice(0, 4);
    const half = MOSAIC_SIZE / 2 - 1;
    return (
      <View style={[styles.mosaicGrid, { width: MOSAIC_SIZE, height: MOSAIC_SIZE }]}>
        {tiles.map((uri, i) => (
          <View key={uri + i} style={[styles.mosaicTileSmall, { width: half, height: half }]}>
            <CachedImage uri={uri} style={styles.mosaicImg} contentFit="cover" accessible={false} />
          </View>
        ))}
        {/* Fill empty slots */}
        {Array.from({ length: 4 - tiles.length }).map((_, i) => (
          <View key={`empty-${i}`} style={[styles.mosaicTileEmpty, { width: half, height: half, backgroundColor: colors.surfaceAlt }]} />
        ))}
      </View>
    );
  };

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('create.title')}
          onBack={() => navigation.goBack()}
          rightAction={
            <AnimatedPressable
              onPress={handleCreate}
              disabled={!canSubmit}
              activeOpacity={0.7}
              scaleValue={0.97}
              hapticFeedback="light"
              accessibilityLabel={t('create.actionA11y')}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSubmit, busy: isSubmitting }}
            >
              <Text style={[styles.headerAction, !canSubmit && styles.headerActionDisabled]}>
                {t('create.action')}
              </Text>
            </AnimatedPressable>
          }
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <KeyboardAwareScrollView
        style={styles.content}
        contentContainerStyle={styles.contentContainer}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {/* Cover mosaic preview — auto-generated from selected items */}
        {mosaicImages.length > 0 ? (
          <View style={styles.coverPreviewSection}>
            {renderMosaic()}
          </View>
        ) : null}

        <View style={styles.flatSection}>
          <Text style={styles.label}>{t('form.nameLabel')}</Text>
          <AppInput
            value={name}
            onChangeText={setName}
            placeholder={t('form.namePlaceholder')}
            autoFocus
            maxLength={40}
            editable={!isSubmitting}
            accessibilityLabel={t('form.nameA11y')}
          />
          <Text style={styles.charCount}>{name.length}/40</Text>
        </View>

        <View style={styles.flatSection}>
          <Text style={styles.label}>{t('form.descriptionLabel')}</Text>
          <AppInput
            value={description}
            onChangeText={setDescription}
            placeholder={t('form.descriptionPlaceholder')}
            multiline
            maxLength={200}
            editable={!isSubmitting}
            minRows={3}
            accessibilityLabel={t('form.descriptionA11y')}
          />
          <Text style={styles.charCount}>{description.length}/200</Text>
        </View>

        <View style={styles.flatSection}>
          <View style={styles.toggleRow}>
            <AppIcon name={isPrivate ? 'lock' : 'lockOpen'} size="md" color="textSecondary" decorative />
            <View style={styles.toggleText}>
              <Text style={styles.toggleLabel}>{t('form.privateLabel')}</Text>
            </View>
            <AnimatedPressable
              onPress={() => {
                haptic.light();
                setIsPrivate((v) => !v);
              }}
              disabled={isSubmitting}
              activeOpacity={0.7}
              scaleValue={0.97}
              accessibilityLabel={t('form.privateA11y')}
              accessibilityRole="switch"
              accessibilityState={{ checked: isPrivate, disabled: isSubmitting }}
              hitSlop={HitSlop.around(IconSize.compact)}
            >
              <View style={[styles.togglePill, isPrivate && styles.togglePillActive]}>
                <View style={[styles.toggleKnob, isPrivate && styles.toggleKnobActive]} />
              </View>
            </AnimatedPressable>
          </View>
        </View>

        {/* Item selection from saved items */}
        <View>
          <View style={styles.itemSectionHeader}>
            <Text style={styles.label}>{t('create.selectItems')}</Text>
            {selectedIds.size > 0 && (
              <Text style={[styles.itemCount, { color: colors.textMuted }]}>
                {t('create.selectedCount', { count: selectedIds.size })}
              </Text>
            )}
          </View>

          {savedListings.length === 0 ? (
            <View style={styles.emptyItems}>
              <Text style={[styles.emptyItemsTitle, { color: colors.textSecondary }]}>
                {t('create.emptySavedTitle')}
              </Text>
              <AppButton
                title={t('create.browseCta')}
                variant="secondary"
                size="sm"
                onPress={() => navigation.navigate('Browse', { categoryId: 'all', title: 'Browse' })}
                hapticFeedback="light"
                accessibilityLabel={t('create.browseCtaA11y')}
              />
            </View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.itemScrollContent}
            >
              {savedListings.map((item) => {
                const isSelected = selectedIds.has(item.id);
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => toggleItem(item.id)}
                    disabled={isSubmitting}
                    accessibilityRole="button"
                    accessibilityLabel={t(isSelected ? 'create.itemRemoveA11y' : 'create.itemAddA11y', { title: item.title })}
                    accessibilityState={{ selected: isSelected, disabled: isSubmitting }}
                  >
                    <View style={[
                      styles.itemCard,
                      { backgroundColor: colors.surface, borderColor: isSelected ? colors.brand : colors.border },
                    ]}>
                      <View style={styles.itemThumbWrap}>
                        {item.images?.[0] ? (
                          <CachedImage uri={item.images[0]} style={styles.itemThumb} contentFit="cover" accessible={false} />
                        ) : (
                          <View style={[styles.itemThumb, { backgroundColor: colors.surfaceAlt }]}>
                            <AppIcon concept="image" size="md" color="textMuted" decorative />
                          </View>
                        )}
                        {isSelected && (
                          <View style={[styles.itemCheckBadge, { backgroundColor: colors.brand }]}>
                            <AppIcon concept="check" size="xs" color="textInverse" decorative />
                          </View>
                        )}
                      </View>
                      <Text style={[styles.itemCardTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={[styles.itemCardPrice, { color: colors.textMuted }]} numberOfLines={1}>
                        {formatFromFiat(item.price, 'GBP', { displayMode: 'fiat' })}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </View>

        <View style={styles.footer}>
          <AppButton
            title={isSubmitting ? t('create.submitting') : t('create.submit')}
            onPress={handleCreate}
            disabled={!canSubmit}
            loading={isSubmitting}
            variant="primary"
            size="lg"
            style={[!canSubmit && styles.btnDisabled]}
            hapticFeedback="medium"
            accessibilityLabel={t('create.actionA11y')}
          />
        </View>
      </KeyboardAwareScrollView>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  content: {
    flex: 1,
    paddingHorizontal: Space.md },
  contentContainer: {
    paddingTop: Space.md,
    paddingBottom: Space.xl,
    gap: Space.md },
  headerAction: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.body.letterSpacing },
  headerActionDisabled: {
    color: colors.textMuted },
  // ── Cover preview ──
  coverPreviewSection: {
    alignItems: 'center' },
  // ── Mosaic ──
  mosaicTile: {
    borderRadius: Radius.md,
    overflow: 'hidden' },
  mosaicGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderRadius: Radius.md,
    overflow: 'hidden',
    gap: Space.xxs },
  mosaicTileSmall: {
    borderRadius: Radius.sm,
    overflow: 'hidden' },
  mosaicTileEmpty: {
    borderRadius: Radius.sm },
  mosaicImg: {
    width: '100%',
    height: '100%' },
  // ── Cards ──
  // Flat section — no card background, hairline separator.
  // Anti-AI-slop: avoids generic dashboard silhouette of stacked equal-weight cards.
  flatSection: {
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  label: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginBottom: Space.sm },
  charCount: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    textAlign: 'right',
    marginTop: Space.xs },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smMd },
  toggleText: {
    flex: 1 },
  toggleLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.body.letterSpacing },
  togglePill: {
    width: Space.xxl,
    height: Space.lg + Space.xs,
    borderRadius: Radius.xl,
    backgroundColor: colors.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    justifyContent: 'center',
    paddingHorizontal: Space.xxsXs },
  togglePillActive: {
    backgroundColor: colors.textPrimary,
    borderColor: colors.textPrimary },
  toggleKnob: {
    width: Space.mdLg,
    height: Space.mdLg,
    borderRadius: Radius.lg,
    backgroundColor: colors.background,
    ...Elevation.card },
  toggleKnobActive: {
    alignSelf: 'flex-end' },
  // ── Item selection ──
  itemSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between' },
  itemCount: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  itemScrollContent: {
    gap: Space.sm,
    paddingRight: Space.md,
    paddingVertical: Space.xs },
  itemCard: {
    width: 110,
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard,
    padding: Space.xsSm,
    gap: Space.xxs },
  itemThumbWrap: {
    position: 'relative',
    width: '100%',
    height: 90 },
  itemThumb: {
    width: '100%',
    height: '100%',
    borderRadius: Radius.md },
  itemCheckBadge: {
    position: 'absolute',
    top: Space.xs,
    right: Space.xs,
    width: Space.xl - Space.xs,
    height: Space.xl - Space.xs,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  itemCardTitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight },
  itemCardPrice: {
    fontSize: TypographyV2.meta.size - 1,
    fontFamily: TypographyV2.meta.fontFamily },
  // ── Empty items ──
  emptyItems: {
    alignItems: 'center',
    paddingVertical: Space.lg,
    gap: Space.sm },
  emptyItemsTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  footer: {
    marginTop: 'auto' },
  btnDisabled: {
    opacity: 0.45 } });
}
