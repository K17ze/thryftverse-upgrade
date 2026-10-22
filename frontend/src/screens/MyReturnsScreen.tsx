/**
 * MyReturnsScreen — the buyer's side of the returns process, in one place.
 *
 * A buyer can open a return from an order, answer or decline a remedy on that
 * order, and escalate it from that order. What they have never had is the list:
 * the place that says which of their purchases is in a returns process, where
 * each one stands, which of them is waiting on them, and what happens to the
 * ones that already finished. Today that information only exists one case at a
 * time, reached from the order it belongs to. A buyer with a claim on two orders
 * has to remember which two.
 *
 * GET /users/me/return-cases already existed and no screen read it. The server
 * now answers that read the way this screen needs: each case carries the item
 * it came from, both parties, the paid total, and which side it is waiting on,
 * ordered with the cases waiting on the reader first and open cases before
 * settled ones. So the top of this list is the top of the queue, and the bottom
 * reads as history. The ordering and the open count come from the same
 * predicates the orders list uses to decide what "needs attention" means, which
 * is why the number on this line and the number on that one cannot disagree.
 *
 * Nothing here is inferred locally. Status wording comes from the same helper
 * the order page uses, including "Refund approved — processing" for an accepted
 * refund whose money has not moved yet; the action line on a row is the same
 * function the order row uses for the same case; the escalation deadline and the
 * seller's declared absence are read from the server's own timestamps. A case
 * with no amount carries no figure — an empty money column, never £0.00.
 *
 * A seller does not come here. Their queue is in the Seller Hub, where the
 * return obligation sits beside the shipping and dispatch obligations it
 * competes with. This is the buyer's surface, and the read asks for the buyer's
 * side so the server can order and count it relative to them.
 */

import React, { useCallback, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, RefreshControl } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { EmptyState } from '../components/EmptyState';
import { OfflineBanner } from '../components/OfflineBanner';
import { ReturnCaseLedgerRow, ReturnCaseLedgerRowSkeleton } from '../components/returns/ReturnCaseLedgerRow';
import { useConnectivity } from '../hooks/useConnectivity';
import { listReturnCases, type ReturnCaseListItem } from '../services/returnsApi';

/** The read's ceiling is the server's own page limit. Asking for it means the
 *  common account gets its whole history in one pass, and the remainder case is
 *  stated instead of silently cut. */
const PAGE_SIZE = 100;

export default function MyReturnsScreen() {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { isOffline } = useConnectivity();

  const [items, setItems] = useState<ReturnCaseListItem[]>([]);
  // Server counts, not a count of what happens to be on screen. Null until the
  // read succeeds: an unread surface states no number.
  const [counts, setCounts] = useState<{
    total: number;
    openTotal: number;
    awaitingViewerCount: number | null;
  } | null>(null);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  // A refresh that failed while a list is already on screen is a partial state,
  // not an empty one: say so, and keep the rows.
  const [refreshFailed, setRefreshFailed] = useState(false);
  const loadedRef = useRef(false);

  const load = useCallback(async (mode: 'initial' | 'refresh') => {
    if (mode === 'initial') {
      setIsInitialLoading(true);
      setLoadFailed(false);
    } else {
      setIsRefreshing(true);
      setRefreshFailed(false);
    }
    try {
      const result = await listReturnCases({ role: 'buyer', limit: PAGE_SIZE });
      setItems(result.items);
      setCounts({
        total: result.total,
        openTotal: result.openTotal,
        awaitingViewerCount: result.awaitingViewerCount,
      });
      setLoadFailed(false);
      loadedRef.current = true;
    } catch {
      if (mode === 'initial') setLoadFailed(true);
      else setRefreshFailed(true);
    } finally {
      setIsInitialLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  // Loading on focus is the propagation this surface needs: accept or decline a
  // remedy on the order page and come back, and the rows change underneath you.
  // The first focus is the initial load; later ones refresh without blanking the
  // list, so a background failure never turns into a fake empty state.
  useFocusEffect(
    useCallback(() => {
      void load(loadedRef.current ? 'refresh' : 'initial');
    }, [load]),
  );

  const openOrder = useCallback((orderId: string) => {
    navigation.navigate('OrderDetail', { orderId });
  }, [navigation]);

  const renderEmpty = useCallback(() => {
    if (loadFailed) {
      return (
        <EmptyState
          icon="cloud-offline-outline"
          density="compact"
          title="Couldn’t load your returns"
          subtitle="Your returns are on your account. This read is what failed."
          ctaLabel="Try again"
          onCtaPress={() => void load('initial')}
        />
      );
    }
    return (
      <EmptyState
        icon="return-down-back-outline"
        density="compact"
        title="No returns"
        subtitle="Nothing you’ve bought is in a returns process."
        hint="A return is opened from the order it belongs to."
        ctaLabel="View orders"
        onCtaPress={() => navigation.navigate('MyOrders')}
      />
    );
  }, [load, loadFailed, navigation]);

  return (
    <View style={styles.container}>
      <ScreenHeader
        title="Returns"
        variant="large"
        onBack={() => navigation.goBack()}
        style={{
          paddingTop: insets.top,
          paddingBottom: Space.sm,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border,
        }}
      />

      {/* The triage line, stated from the server's own counts. Only appears when
          there is an open case, and only states the part it has evidence for —
          an uncounted "waiting on you" renders nothing rather than zero. */}
      {counts && counts.openTotal > 0 ? (
        <View style={styles.summaryRow}>
          <Text style={styles.summaryText}>
            {counts.openTotal === 1 ? '1 open return' : `${counts.openTotal} open returns`}
            {counts.awaitingViewerCount
              ? ` · ${counts.awaitingViewerCount} waiting on you`
              : ''}
          </Text>
        </View>
      ) : null}

      {isOffline && items.length > 0 ? (
        <OfflineBanner onRetry={() => void load('refresh')} />
      ) : null}

      {!isOffline && refreshFailed && items.length > 0 ? (
        <View style={styles.staleRow}>
          <Text style={styles.staleText}>Couldn’t refresh — showing what was loaded</Text>
          <Pressable
            onPress={() => void load('refresh')}
            hitSlop={HitSlop.around(12)}
            accessibilityRole="button"
            accessibilityLabel="Retry refreshing your returns"
          >
            <Text style={styles.staleRetry}>Retry</Text>
          </Pressable>
        </View>
      ) : null}

      <FlashList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <ReturnCaseLedgerRow item={item} viewerRole="buyer" onOpenOrder={openOrder} />
        )}
        ListEmptyComponent={
          isInitialLoading ? <ReturnCaseLedgerRowSkeleton /> : renderEmpty
        }
        ListFooterComponent={
          counts && items.length > 0 && counts.total > items.length ? (
            <Text style={styles.terminal}>
              Showing the {items.length} most recent of {counts.total}
            </Text>
          ) : null
        }
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void load('refresh')}
            tintColor={colors.textSecondary}
            colors={[colors.textSecondary]}
          />
        }
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  summaryRow: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
  },
  summaryText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
    color: colors.textMuted,
  },
  staleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
  },
  staleText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textMuted,
  },
  staleRetry: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.brand,
  },
  listContent: {
    paddingBottom: Space.xl,
  },
  // Honest terminal state, not a spinner or a truncated list.
  terminal: {
    paddingTop: Space.md,
    paddingHorizontal: Space.md,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textMuted,
  },
});
