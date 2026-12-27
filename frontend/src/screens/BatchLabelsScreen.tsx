/**
 * BatchLabelsScreen — generate shipping labels for the whole dispatch queue at
 * once, and hand back a scan sheet (Depop `multi_shipping_label_*` grammar,
 * OBSERVED via REA: select items → generate → partial-failure tolerance →
 * scan sheet for drop-off).
 *
 * The generation itself rides the EXISTING idempotent per-order endpoint
 * (POST /orders/:orderId/shipping-label) — seller-auth'd, row-locked, and safe
 * to call once per order. This screen orchestrates it: it never re-implements a
 * label write, so a batch can never diverge from a single-order label. Each
 * order is attempted independently; a failure on one is reported against that
 * order and the rest continue (Depop's partial-failure contract) — never a
 * silent skip, never a fabricated success (§11).
 *
 * The audience is the seller's dispatch queue: paid orders that carry no label
 * yet. An order that already has a tracking number is not offered (it is
 * shipped or labelled — re-generating would contradict the recorded handoff).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { useAppTheme } from '../theme/ThemeContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useStore } from '../store/useStore';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppButton } from '../components/ui/AppButton';
import { AppCheckbox } from '../components/primitives/AppCheckbox';
import { CachedImage } from '../components/CachedImage';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { listUserOrders, generateShippingLabel, type CommerceUserOrder } from '../services/commerceApi';
import { formatShortDate } from '../utils/dateFormat';
import { Space, Radius, Control, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';

type LoadState = 'loading' | 'ready' | 'error';
type Phase = 'select' | 'generating' | 'done';

interface BatchResult {
  orderId: string;
  trackingNumber: string | null;
  /** The generated label image — the scan sheet opens it per row (the same
   *  ChatMediaPreview grammar the single-order flow uses for QR drop-off). */
  shippingLabelUrl: string | null;
  ok: boolean;
}

const BATCH_LIMIT = 50;

export default function BatchLabelsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');
  const { show } = useToast();
  const haptic = useHaptic();
  const { formatFromFiat } = useFormattedPrice();
  const currentUser = useStore((state) => state.currentUser);

  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [orders, setOrders] = useState<CommerceUserOrder[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [phase, setPhase] = useState<Phase>('select');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [results, setResults] = useState<BatchResult[]>([]);
  const mountedRef = useRef(true);

  useEffect(() => () => { mountedRef.current = false; }, []);

  const styles = React.useMemo(() => createStyles(colors, insets.bottom), [colors, insets.bottom]);

  // The dispatch queue: paid orders with no label yet. An order that already
  // carries a tracking number is shipped or labelled — it is not offered here.
  const load = useCallback(async () => {
    if (!currentUser) return;
    setLoadState('loading');
    try {
      const res = await listUserOrders(currentUser.id, {
        role: 'seller',
        status: 'paid',
        sort: 'work',
        limit: BATCH_LIMIT,
      });
      if (!mountedRef.current) return;
      const labelable = (res.items ?? []).filter((o) => !o.trackingNumber);
      setOrders(labelable);
      setLoadState('ready');
    } catch {
      if (mountedRef.current) setLoadState('error');
    }
  }, [currentUser]);

  useEffect(() => { void load(); }, [load]);

  const toggleSelect = useCallback((id: string) => {
    haptic.selection();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, [haptic]);

  const allSelected = orders.length > 0 && selectedIds.size === orders.length;
  const toggleAll = useCallback(() => {
    haptic.selection();
    setSelectedIds(allSelected ? new Set() : new Set(orders.map((o) => o.id)));
  }, [allSelected, orders, haptic]);

  // Generate per order over the existing idempotent endpoint. Sequential with
  // a live progress count; a failure on one order is recorded against it and
  // the rest continue — never a silent skip, never a fabricated success.
  const handleGenerate = useCallback(async () => {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    setPhase('generating');
    setProgress({ done: 0, total: ids.length });
    const batch: BatchResult[] = [];
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      try {
        const res = await generateShippingLabel(id);
        batch.push({ orderId: id, trackingNumber: res.trackingNumber, shippingLabelUrl: res.shippingLabelUrl, ok: true });
      } catch {
        batch.push({ orderId: id, trackingNumber: null, shippingLabelUrl: null, ok: false });
      }
      if (!mountedRef.current) return;
      setProgress({ done: i + 1, total: ids.length });
    }
    setResults(batch);
    setPhase('done');
    haptic.medium();
    const succeeded = batch.filter((r) => r.ok).length;
    if (succeeded === batch.length) {
      show(t('batchLabels.generated', { count: succeeded }), 'success');
    } else if (succeeded > 0) {
      show(t('batchLabels.generatedPartial', { ok: succeeded, failed: batch.length - succeeded }), 'info');
    } else {
      show(t('batchLabels.generateFailed'), 'error');
    }
  }, [selectedIds, show, t, haptic]);

  const successful = results.filter((r) => r.ok && r.trackingNumber);
  // The orders whose label generation failed — surfaced on the done screen so
  // the seller knows exactly which to retry (the header's "reported against
  // that order" contract), not just a count.
  const failed = results.filter((r) => !r.ok);

  const handleCopyAll = useCallback(async () => {
    const text = successful.map((r) => r.trackingNumber).join('\n');
    try {
      await Clipboard.setStringAsync(text);
      haptic.light();
      show(t('batchLabels.copied'), 'success');
    } catch {
      show(t('batchLabels.copyFailed'), 'error');
    }
  }, [successful, show, t, haptic]);

  const renderRow = (order: CommerceUserOrder) => {
    const isSelected = selectedIds.has(order.id);
    return (
      <AnimatedPressable
        key={order.id}
        style={[styles.row, isSelected && styles.rowSelected]}
        onPress={() => toggleSelect(order.id)}
        activeOpacity={0.85}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isSelected }}
        accessibilityLabel={isSelected
          ? t('batchLabels.deselectRowA11y', { title: order.listingTitle ?? '' })
          : t('batchLabels.selectRowA11y', { title: order.listingTitle ?? '' })}
      >
        {/* Canonical checkbox as a pure visual — the row owns the press, so the
            primitive is render-only (pointerEvents none) and cannot double-toggle. */}
        <View style={{ pointerEvents: 'none' }}>
          <AppCheckbox checked={isSelected} onCheckedChange={() => {}} />
        </View>
        {order.listingImageUrl ? (
          <CachedImage uri={order.listingImageUrl} style={styles.thumb} contentFit="cover" />
        ) : (
          <View style={[styles.thumb, styles.thumbPlaceholder]}>
            <AppIcon name="shirt-outline" size="md" color="textMuted" decorative />
          </View>
        )}
        <View style={styles.rowInfo}>
          <Text style={styles.rowTitle} numberOfLines={2}>{order.listingTitle ?? ''}</Text>
          <Text style={styles.rowMeta} numberOfLines={1}>
            {[
              order.buyerUsername ? t('batchLabels.toBuyer', { username: order.buyerUsername }) : null,
              order.shipByDate ? t('batchLabels.shipBy', { date: formatShortDate(order.shipByDate) }) : null,
            ].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Text style={styles.rowPrice}>{formatFromFiat(order.totalGbp, 'GBP', { displayMode: 'fiat' })}</Text>
      </AnimatedPressable>
    );
  };

  const header = (
    <FlagshipHeader
      title={t('batchLabels.title')}
      subtitle={phase === 'select' ? t('batchLabels.subtitle') : undefined}
      onBack={() => navigation.goBack()}
    />
  );

  if (loadState === 'loading') {
    return (
      <FlagshipScreen header={header}>
        <FlagshipState variant="loading" title={t('batchLabels.loading')} />
      </FlagshipScreen>
    );
  }

  if (loadState === 'error') {
    return (
      <FlagshipScreen header={header}>
        <FlagshipState
          variant="error"
          title={t('batchLabels.loadFailed')}
          actionLabel={t('batchLabels.retry')}
          onAction={() => { void load(); }}
        />
      </FlagshipScreen>
    );
  }

  // ── Done: the scan sheet — the tracking numbers ready for drop-off. ──
  if (phase === 'done') {
    return (
      <FlagshipScreen header={header}>
        <View style={styles.container}>
          <Text style={styles.scanTitle}>{t('batchLabels.scanSheetTitle')}</Text>
          <Text style={styles.scanSubtitle}>
            {t('batchLabels.scanSheetSubtitle', { count: successful.length })}
          </Text>
          {successful.length === 0 ? (
            <Text style={styles.scanEmpty}>{t('batchLabels.noneGenerated')}</Text>
          ) : (
            <View style={styles.scanList}>
              {successful.map((r) => {
                const rowBody = (
                  <>
                    <AppIcon name="checkmark-circle-outline" size="sm" color="successText" decorative />
                    <Text style={styles.scanTracking} numberOfLines={1}>{r.trackingNumber}</Text>
                    {r.shippingLabelUrl ? (
                      <AppIcon name="barcode-outline" size="sm" color="textMuted" decorative />
                    ) : null}
                  </>
                );
                // A generated row opens its label image — the same
                // ChatMediaPreview grammar the single-order flow uses for QR
                // drop-off. A row without a label image stays a plain fact.
                if (!r.shippingLabelUrl) {
                  return (
                    <View key={r.orderId} style={styles.scanRow}>
                      {rowBody}
                    </View>
                  );
                }
                const labelUri = r.shippingLabelUrl;
                return (
                  <AnimatedPressable
                    key={r.orderId}
                    style={styles.scanRow}
                    onPress={() => {
                      haptic.light();
                      navigation.navigate('ChatMediaPreview', {
                        mediaUri: labelUri,
                        mediaType: 'image',
                        senderLabel: 'Shipping label / QR code',
                      });
                    }}
                    activeOpacity={0.7}
                    scaleValue={0.98}
                    accessibilityRole="button"
                    accessibilityLabel={t('batchLabels.openLabelA11y', { tracking: r.trackingNumber ?? '' })}
                  >
                    {rowBody}
                  </AnimatedPressable>
                );
              })}
            </View>
          )}
          {failed.length > 0 && (
            <View style={styles.failedSection}>
              <Text style={styles.failedHeading}>
                {t('batchLabels.failedHeading', { count: failed.length })}
              </Text>
              {failed.map((r) => {
                const order = orders.find((o) => o.id === r.orderId);
                return (
                  <Text key={r.orderId} style={styles.failedTitle} numberOfLines={1}>
                    {order?.listingTitle ?? t('batchLabels.failedOrderFallback')}
                  </Text>
                );
              })}
              <Text style={styles.failedNote}>{t('batchLabels.failedNote')}</Text>
            </View>
          )}
          {successful.length > 0 && (
            <AppButton
              title={t('batchLabels.copyAll')}
              variant="primary"
              size="lg"
              style={styles.copyButton}
              onPress={() => { void handleCopyAll(); }}
            />
          )}
          <AppButton
            title={t('batchLabels.doneButton')}
            variant="ghost"
            style={styles.doneButton}
            onPress={() => navigation.goBack()}
          />
        </View>
      </FlagshipScreen>
    );
  }

  // ── Generating: a live progress count over the sequential attempts. ──
  if (phase === 'generating') {
    return (
      <FlagshipScreen header={header}>
        <View style={styles.container}>
          <FlagshipState
            variant="loading"
            title={t('batchLabels.generating', { done: progress.done, total: progress.total })}
          />
        </View>
      </FlagshipScreen>
    );
  }

  // ── Select: the dispatch queue with the batch controls. ──
  if (orders.length === 0) {
    return (
      <FlagshipScreen header={header}>
        <FlagshipState
          variant="empty"
          title={t('batchLabels.empty')}
          subtitle={t('batchLabels.emptySubtitle')}
        />
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen header={header}>
      <View style={styles.container}>
        <View style={styles.selectBar}>
          <Text style={styles.selectedCount}>
            {t('batchLabels.selectedCount', { count: selectedIds.size })}
          </Text>
          <Pressable
            onPress={toggleAll}
            // A text control names no box of its own — the compact derivation
            // is the recorded floor guarantee (every text control is taller
            // than the assumed glyph, so the target only grew). Round 64:
            // the hand-typed equal object was the slop the hit-area contract
            // ratchets down.
            hitSlop={HitSlop.around(Control.iconCompact)}
            accessibilityRole="button"
            accessibilityLabel={allSelected ? t('batchLabels.clearSelection') : t('batchLabels.selectAll')}
          >
            <Text style={styles.selectAllText}>
              {allSelected ? t('batchLabels.clearSelection') : t('batchLabels.selectAll')}
            </Text>
          </Pressable>
        </View>
        <View style={styles.list}>{orders.map(renderRow)}</View>
        <View style={styles.footer}>
          <AppButton
            title={t('batchLabels.generate', { count: selectedIds.size })}
            variant="primary"
            size="lg"
            disabled={selectedIds.size === 0}
            onPress={() => { void handleGenerate(); }}
          />
        </View>
      </View>
    </FlagshipScreen>
  );
}

function createStyles(colors: ReturnType<typeof useAppTheme>['colors'], bottomInset: number) {
  return StyleSheet.create({
    container: { flex: 1, paddingBottom: bottomInset + Space.lg },
    selectBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Space.lg,
      paddingVertical: Space.sm,
    },
    selectedCount: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
    },
    selectAllText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.brand,
    },
    list: { paddingHorizontal: Space.lg, gap: Space.sm },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      minHeight: Control.row,
      paddingVertical: Space.sm,
      borderRadius: Radius.md,
    },
    rowSelected: { backgroundColor: colors.surfaceAlt },
    thumb: { width: 44, height: 44, borderRadius: Radius.sm },
    thumbPlaceholder: {
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceAlt,
    },
    rowInfo: { flex: 1, gap: Space.xxs },
    rowTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
    },
    rowMeta: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
    },
    rowPrice: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
    },
    footer: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      padding: Space.lg,
      backgroundColor: colors.background,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    scanTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      color: colors.textPrimary,
      paddingHorizontal: Space.lg,
      paddingTop: Space.md,
    },
    scanSubtitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textMuted,
      paddingHorizontal: Space.lg,
      paddingBottom: Space.md,
    },
    scanEmpty: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textMuted,
      paddingHorizontal: Space.lg,
    },
    scanList: { paddingHorizontal: Space.lg, gap: Space.xs },
    failedSection: {
      paddingHorizontal: Space.lg,
      paddingTop: Space.md,
      gap: Space.xs,
    },
    failedHeading: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
      paddingBottom: Space.xs,
    },
    failedTitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.dangerText,
    },
    failedNote: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      paddingTop: Space.xs,
    },
    scanRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.xs,
    },
    scanTracking: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
      flex: 1,
    },
    copyButton: { marginHorizontal: Space.lg, marginTop: Space.lg },
    doneButton: { marginHorizontal: Space.lg, marginTop: Space.sm },
  });
}