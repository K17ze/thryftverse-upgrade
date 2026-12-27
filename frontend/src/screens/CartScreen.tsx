import React, { useMemo, useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { FlashList } from '@shopify/flash-list';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { EmptyState } from '../components/EmptyState';
import { CachedImage } from '../components/CachedImage';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, Stroke, HitSlop } from '../theme/designTokens';
import { IconSize } from '../theme/iconTokens';
import { typographyV2Style } from '../theme/typography.v2';
import { useStore, type CartItemSnapshot } from '../store/useStore';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useHaptic } from '../hooks/useHaptic';
import { RootStackParamList } from '../navigation/types';
import { useAppTranslation } from '../i18n/useAppTranslation';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when this screen mounts outside the app shell (tests, previews).
import '../i18n/i18n';

type NavT = NativeStackNavigationProp<RootStackParamList>;

/**
 * CartScreen — the bag (local-first cart).
 *
 * A persistent, device-local collection of listings the buyer intends to
 * purchase. Unlike the Bundle Bag (a transient same-seller bundle selector),
 * the bag persists across sessions and spans sellers: it is the buyer's
 * working purchase list, not a discount mechanism.
 *
 * The bag stores display-essential snapshots (store `cartItems`). Mobile
 * checkout prices one order at a time, so the bag never presents a combined
 * cross-seller total as a single charge — it states the subtotal honestly and
 * the buyer takes each listing to checkout in turn (tap a row to open it).
 */
export default function CartScreen() {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<NavT>();
  const { t } = useAppTranslation('commerce');
  const { formatFromFiat } = useFormattedPrice();
  const haptic = useHaptic();

  const cartItems = useStore((s) => s.cartItems);
  const removeFromCart = useStore((s) => s.removeFromCart);
  const clearCart = useStore((s) => s.clearCart);
  // Clearing the bag wipes everything the buyer collected, so it takes an
  // explicit second step rather than a one-tap wipe.
  const [confirmingClear, setConfirmingClear] = useState(false);

  const subtotal = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.priceGbp, 0),
    [cartItems],
  );

  const handleRemove = useCallback((item: CartItemSnapshot) => {
    haptic.light();
    removeFromCart(item.listingId);
  }, [haptic, removeFromCart]);

  const handleOpenItem = useCallback((item: CartItemSnapshot) => {
    navigation.navigate('ItemDetail', { itemId: item.listingId });
  }, [navigation]);

  const handleClearBag = useCallback(() => {
    haptic.light();
    clearCart();
    setConfirmingClear(false);
  }, [haptic, clearCart]);

  const renderItem = ({ item }: { item: CartItemSnapshot }) => (
    <AnimatedPressable
      style={styles.itemRow}
      onPress={() => handleOpenItem(item)}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={t('cart.openItemA11y', { title: item.title })}
    >
      {item.imageUri ? (
        <CachedImage uri={item.imageUri} style={styles.itemImage} contentFit="cover" />
      ) : (
        <View style={[styles.itemImage, styles.itemImagePlaceholder]}>
          <AppIcon name="bag" size="md" color="textMuted" decorative />
        </View>
      )}
      <View style={styles.itemInfo}>
        <Text style={styles.itemTitle} numberOfLines={2}>{item.title}</Text>
        {(item.brand || item.size) ? (
          <Text style={styles.itemMeta} numberOfLines={1}>
            {[item.brand, item.size].filter(Boolean).join(' · ')}
          </Text>
        ) : null}
        <Text style={styles.itemPrice}>{formatFromFiat(item.priceGbp, 'GBP', { displayMode: 'fiat' })}</Text>
      </View>
      <AnimatedPressable
        style={styles.removeButton}
        onPress={() => handleRemove(item)}
        accessibilityRole="button"
        accessibilityLabel={t('cart.removeA11y', { title: item.title })}
        // A glyph-only control: the glyph it draws is the box — the same
        // derivation the published glyphMd preset carries, in the around()
        // form the hit-area contract reads. Round 64: the hand-typed 8 was
        // the slop the contract ratchets down.
        hitSlop={HitSlop.around(IconSize.md)}
      >
        <AppIcon name="trash-outline" size="md" color="textMuted" />
      </AnimatedPressable>
    </AnimatedPressable>
  );

  if (cartItems.length === 0) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('cart.title')} onBack={() => navigation.goBack()} />}>
        <View style={styles.emptyBody}>
          <EmptyState
            icon="cart-outline"
            title={t('cart.emptyTitle')}
            subtitle={t('cart.emptySubtitle')}
            ctaLabel={t('cart.emptyCta')}
            onCtaPress={() => navigation.navigate('MainTabs', { screen: 'Explore' })}
          />
        </View>
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('cart.title')} onBack={() => navigation.goBack()} />}
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <View style={styles.body}>
        <FlashList
          data={cartItems}
          keyExtractor={(item) => item.listingId}
          renderItem={renderItem}
          ItemSeparatorComponent={() => <View style={styles.itemSeparator} />}
          contentContainerStyle={styles.list}
        />
        {/* Sticky subtotal footer. Cross-seller combined checkout is not a
            thing on mobile — each listing prices its own order — so the footer
            states the subtotal and says so plainly instead of faking a single
            charge button. */}
        <View style={styles.footer}>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>{t('cart.subtotal', { count: cartItems.length })}</Text>
            <Text style={styles.summaryValue}>{formatFromFiat(subtotal, 'GBP', { displayMode: 'fiat' })}</Text>
          </View>
          <Text style={styles.individualNote}>
            {t('cart.paidIndividually')}
          </Text>
          {/* Clear-the-bag: a destructive action gets an explicit second step,
              not a one-tap wipe of everything the buyer collected. */}
          {confirmingClear ? (
            <View style={styles.clearConfirmRow}>
              <Text style={styles.clearPromptText}>
                {t('cart.confirmClear', { count: cartItems.length })}
              </Text>
              <View style={styles.clearConfirmActions}>
                <AnimatedPressable
                  style={styles.clearActionBtn}
                  onPress={() => setConfirmingClear(false)}
                  accessibilityRole="button"
                  accessibilityLabel={t('cart.cancelCta')}
                  hitSlop={8}
                >
                  <Text style={styles.clearCancelText}>{t('cart.cancelCta')}</Text>
                </AnimatedPressable>
                <AnimatedPressable
                  style={styles.clearActionBtn}
                  onPress={handleClearBag}
                  accessibilityRole="button"
                  accessibilityLabel={t('cart.clearA11y')}
                  hitSlop={8}
                >
                  <Text style={styles.clearDangerText}>{t('cart.clearCta')}</Text>
                </AnimatedPressable>
              </View>
            </View>
          ) : (
            <AnimatedPressable
              style={styles.clearBagBtn}
              onPress={() => setConfirmingClear(true)}
              accessibilityRole="button"
              accessibilityLabel={t('cart.clearBagA11y')}
              hitSlop={8}
            >
              <Text style={styles.clearBagText}>{t('cart.clearBag')}</Text>
            </AnimatedPressable>
          )}
        </View>
      </View>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    emptyBody: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Space.xl },
    body: { flex: 1 },
    list: { paddingHorizontal: Space.lg, paddingTop: Space.sm, paddingBottom: Space.lg },
    itemRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: Space.md, gap: Space.md },
    itemImage: { width: 64, height: 64, borderRadius: Radius.md, backgroundColor: colors.surfaceAlt },
    itemImagePlaceholder: { alignItems: 'center', justifyContent: 'center' },
    itemInfo: { flex: 1, gap: Space.xxs },
    itemTitle: { ...typographyV2Style('body'), color: colors.textPrimary },
    itemMeta: { ...typographyV2Style('caption'), color: colors.textSecondary },
    itemPrice: { ...typographyV2Style('bodyStrong'), color: colors.textPrimary },
    removeButton: { padding: Space.sm },
    itemSeparator: { height: Stroke.hairline, backgroundColor: colors.border },
    footer: {
      borderTopWidth: Stroke.hairline,
      borderTopColor: colors.border,
      paddingHorizontal: Space.lg,
      paddingTop: Space.md,
      paddingBottom: Space.xl,
      gap: Space.xs,
    },
    summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    summaryLabel: { ...typographyV2Style('body'), color: colors.textSecondary },
    summaryValue: { ...typographyV2Style('bodyStrong'), color: colors.textPrimary },
    individualNote: { ...typographyV2Style('caption'), color: colors.textMuted },
    clearBagBtn: { alignSelf: 'center', paddingVertical: Space.sm, paddingHorizontal: Space.md, marginTop: Space.xs },
    clearBagText: { ...typographyV2Style('caption'), color: colors.textMuted },
    clearConfirmRow: { alignItems: 'center', gap: Space.xs, marginTop: Space.xs },
    clearPromptText: { ...typographyV2Style('caption'), color: colors.textSecondary, textAlign: 'center' },
    clearConfirmActions: { flexDirection: 'row', gap: Space.lg },
    clearActionBtn: { paddingVertical: Space.xs, paddingHorizontal: Space.md },
    clearCancelText: { ...typographyV2Style('caption'), color: colors.textSecondary },
    clearDangerText: { ...typographyV2Style('caption'), color: colors.dangerText },
  });
}
