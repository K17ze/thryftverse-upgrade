import React from 'react';
import { View, Text, StyleSheet, ScrollView, useWindowDimensions, TextInput, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { AppIcon } from '../components/common/AppIcon';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useToast } from '../context/ToastContext';
import { parseApiError, isMutationOutcomeUnknown } from '../lib/apiClient';
import { fetchCoOwnAssetById, fetchCoOwnHoldings, createCoOwnBuyoutOffer, listCoOwnBuyoutOffers, lookupCoOwnBuyoutOfferByKey, acceptCoOwnBuyoutOffer, MarketCoOwnAsset, MarketCoOwnBuyoutOffer } from '../services/marketApi';
import { AppButton } from '../components/ui/AppButton';
import { PriceInput } from '../components/ui/PriceInput';
import { CachedImage } from '../components/CachedImage';
import { Space, Radius, DockConstants, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { Motion } from '../theme/motionTokens';
import { useConnectivity } from '../hooks/useConnectivity';
import { haptics } from '../utils/haptics';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { sessionStorage } from '../storage/mmkv';
import { makeStableId } from '../utils/createStableId';
import { getAccountScope, isAccountScopeCurrent } from '../lib/accountScope';
import {
  CoOwnStateCanvas,
  CoOwnStickyActionDock } from '../components/coown';
import { groupedNumber } from '../utils/currency';
import { buyoutIntent, buyoutPendingStorageKey, buyoutSubmitGate, readBuyoutPendingOperation, serializeBuyoutPendingOperation } from './buyoutPendingOperation';

type RouteT = RouteProp<RootStackParamList, 'Buyout'>;
type NavT = NativeStackNavigationProp<RootStackParamList>;

export default function BuyoutScreen() {
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteT>();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const { show } = useToast();
  const { isOffline } = useConnectivity();
  const insets = useSafeAreaInsets();
  const currentUser = useStore((state) => state.currentUser);
  const { width: screenWidth } = useWindowDimensions();
  const scrollBottomPadding = Math.max(insets.bottom, Space.md) + DockConstants.singleActionHeight;

  const buyoutAssetId = route.params?.assetId;
  const accountScope = getAccountScope();
  const offersScopeKey = `${buyoutAssetId ?? ''}:${currentUser?.id ?? ''}:${accountScope.ownerId ?? ''}:${accountScope.generation}`;
  const offersScopeKeyRef = React.useRef(offersScopeKey);
  offersScopeKeyRef.current = offersScopeKey;

  const [asset, setAsset] = React.useState<MarketCoOwnAsset | null>(null);
  const [sharesOwned, setSharesOwned] = React.useState(0);
  // F20: a failed holdings fetch must never read as verified zero ownership.
  const [holdingsUnavailable, setHoldingsUnavailable] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isError, setIsError] = React.useState(false);

  // U46: Active buyout offers for this asset, surfaced for holder review.
  const [buyoutOffers, setBuyoutOffers] = React.useState<MarketCoOwnBuyoutOffer[]>([]);
  const [offersUnavailableScope, setOffersUnavailableScope] = React.useState<string | null>(null);
  const [offersRefreshingScope, setOffersRefreshingScope] = React.useState<string | null>(null);
  const offersUnavailable = offersUnavailableScope === offersScopeKey;
  const offersRefreshing = offersRefreshingScope === offersScopeKey;
  const offerRefreshAttemptRef = React.useRef<{ key: string; token: number } | null>(null);
  const offerRefreshTokenRef = React.useRef(0);
  const [offersLoadingScope, setOffersLoadingScope] = React.useState<string | null>(null);
  const offersLoading = offersLoadingScope === offersScopeKey;
  const pendingResolveAttemptRef = React.useRef<{ key: string; token: number } | null>(null);
  const pendingResolveTokenRef = React.useRef(0);
  const [acceptingOfferId, setAcceptingOfferId] = React.useState<string | null>(null);
  const acceptingScopeRef = React.useRef<string | null>(null);
  // Units the holder commits when accepting an offer. Defaults to their
  // full holding; the input lets them commit a partial quantity.
  const [acceptUnits, setAcceptUnits] = React.useState<Record<string, string>>({});

  // Buyout offer creation state
  const [offerPrice, setOfferPrice] = React.useState('');
  const [targetUnits, setTargetUnits] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const submittingScopeRef = React.useRef<string | null>(null);
  // U45: durable operation identity. A lost create response leaves the
  // user uncertain whether the offer was created. We persist an
  // idempotency key so a retry/relaunch resolves the same offer rather
  // than creating a duplicate. The key is stored in session storage keyed
  // by asset + price + target so a changed intent starts a new operation.
  const [pendingIdempotencyKey, setPendingIdempotencyKey] = React.useState<string | null>(null);
  const [pendingIntent, setPendingIntent] = React.useState<string | null>(null);
  const [checkedPendingKey, setCheckedPendingKey] = React.useState<string | null>(null);

  // The unresolved attempt IS the uncertain state. Keeping a second boolean for
  // it is a second place to be wrong: every path that sets one sets the other.
  const hasUnresolvedAttempt = pendingIdempotencyKey !== null;

  React.useEffect(() => {
    const ownerId = accountScope.ownerId;
    setSubmitting(false);
    setAcceptingOfferId(null);
    setAcceptUnits({});
    setCheckedPendingKey(null);
    setOfferPrice('');
    setTargetUnits('');
    setConfirmSheet(sheet => ({ ...sheet, visible: false }));
    if (!ownerId || !buyoutAssetId || ownerId !== currentUser?.id) {
      setPendingIdempotencyKey(null);
      setPendingIntent(null);
      return;
    }
    const key = buyoutPendingStorageKey(ownerId, buyoutAssetId);
    const pending = readBuyoutPendingOperation(sessionStorage.getString(key), ownerId, buyoutAssetId);
    setPendingIdempotencyKey(pending?.idempotencyKey ?? null);
    setPendingIntent(pending?.intent ?? null);
    if (pending) {
      const [price, units] = pending.intent.split(':');
      setOfferPrice(price);
      setTargetUnits(units === 'all-available' ? '' : units ?? '');
    }
  }, [accountScope.ownerId, accountScope.generation, buyoutAssetId, currentUser?.id]);
  const [confirmSheet, setConfirmSheet] = React.useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel: string;
    onConfirm: () => void;
    variant: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', confirmLabel: t('buyout.confirm.confirmLabel'), cancelLabel: t('buyout.confirm.cancelLabel'), onConfirm: () => {}, variant: 'default' });

  React.useEffect(() => {
    if (!buyoutAssetId) { setIsLoading(false); setIsError(true); return; }
    let cancelled = false;
    const requestScope = getAccountScope();
    const requestScopeKey = offersScopeKey;
    const isCurrentRequest = () => !cancelled
      && offersScopeKeyRef.current === requestScopeKey
      && isAccountScopeCurrent(requestScope);
    setIsLoading(true);
    setIsError(false);

    Promise.all([
      fetchCoOwnAssetById(buyoutAssetId),
      currentUser?.id
        ? fetchCoOwnHoldings(currentUser.id).catch(() => null)
        : Promise.resolve([]),
      // Offer book is optional for creating an offer, but its failure must
      // remain distinct from a confirmed empty book for holders.
      listCoOwnBuyoutOffers(buyoutAssetId, { status: 'open', limit: 20 }).catch(() => null),
    ])
      .then(([fetchedAsset, holdings, offers]) => {
        if (!isCurrentRequest()) return;
        setAsset(fetchedAsset);
        if (holdings == null) {
          // Holdings unknown — position rows degrade to unavailable rather
          // than asserting a zero stake.
          setHoldingsUnavailable(true);
          setSharesOwned(0);
        } else {
          setHoldingsUnavailable(false);
          const holding = holdings.find((h) => h.assetId === buyoutAssetId);
          setSharesOwned(holding?.unitsOwned ?? 0);
        }
        setOffersUnavailableScope(offers == null ? requestScopeKey : null);
        if (offers) setBuyoutOffers(offers);
      })
      .catch((err) => {
        if (!isCurrentRequest()) return;
        const parsed = parseApiError(err, t('buyout.errors.loadAssetFallback'));
        show(parsed.message, 'error');
        setIsError(true);
      })
      .finally(() => {
        if (isCurrentRequest()) setIsLoading(false);
      });

    return () => { cancelled = true; };
  }, [buyoutAssetId, currentUser?.id, offersScopeKey, show]);

  const refreshBuyoutOffers = React.useCallback(async () => {
    if (!buyoutAssetId) return;
    const requestScope = getAccountScope();
    const requestScopeKey = offersScopeKey;
    if (!isAccountScopeCurrent(requestScope) || requestScopeKey !== offersScopeKeyRef.current) return;
    // Ref lock closes the same-turn gap before React can render the disabled
    // button; a different asset/account scope can start its own request.
    if (offerRefreshAttemptRef.current?.key === requestScopeKey) return;
    const token = ++offerRefreshTokenRef.current;
    offerRefreshAttemptRef.current = { key: requestScopeKey, token };
    const isCurrentRequest = () => offerRefreshAttemptRef.current?.token === token
      && offersScopeKeyRef.current === requestScopeKey
      && isAccountScopeCurrent(requestScope);
    setOffersRefreshingScope(requestScopeKey);
    try {
      const offers = await listCoOwnBuyoutOffers(buyoutAssetId, { status: 'open', limit: 20 });
      if (!isCurrentRequest()) return;
      setBuyoutOffers(offers);
      setOffersUnavailableScope(null);
    } catch {
      if (isCurrentRequest()) setOffersUnavailableScope(requestScopeKey);
    } finally {
      if (isCurrentRequest()) {
        offerRefreshAttemptRef.current = null;
        setOffersRefreshingScope(null);
      }
    }
  }, [buyoutAssetId, offersScopeKey]);

  // The owner-scoped receipt remains available after an offer leaves the book.
  const resolvePendingOffer = React.useCallback(async () => {
    if (!buyoutAssetId) return;
    const requestScope = getAccountScope();
    const requestScopeKey = offersScopeKey;
    if (!isAccountScopeCurrent(requestScope) || requestScopeKey !== offersScopeKeyRef.current) return;
    if (pendingResolveAttemptRef.current?.key === requestScopeKey || submittingScopeRef.current === requestScopeKey) return;
    const token = ++pendingResolveTokenRef.current;
    pendingResolveAttemptRef.current = { key: requestScopeKey, token };
    const isCurrentRequest = () => pendingResolveAttemptRef.current?.token === token
      && offersScopeKeyRef.current === requestScopeKey
      && isAccountScopeCurrent(requestScope);
    const key = pendingIdempotencyKey;
    setOffersLoadingScope(requestScopeKey);
    try {
      if (!key || !requestScope.ownerId || requestScope.ownerId !== currentUser?.id) return;
      const resolved = await lookupCoOwnBuyoutOfferByKey(buyoutAssetId, key);
      if (!isCurrentRequest()) return;
      if (resolved) {
        sessionStorage.remove(buyoutPendingStorageKey(requestScope.ownerId, buyoutAssetId));
        setPendingIdempotencyKey(null);
        setPendingIntent(null);
        haptics.success();
        show(t('buyout.toast.confirmed'), 'success');
        navigation.replace('AssetDetail', { assetId: buyoutAssetId });
      } else {
        setCheckedPendingKey(key);
      }
    } catch {
      if (isCurrentRequest()) setCheckedPendingKey(null);
    } finally {
      if (isCurrentRequest()) {
        pendingResolveAttemptRef.current = null;
        setOffersLoadingScope(null);
      }
    }
  }, [buyoutAssetId, offersScopeKey, pendingIdempotencyKey, show, navigation, currentUser?.id]);

  React.useEffect(() => {
    if (!buyoutAssetId || !hasUnresolvedAttempt) return;
    void resolvePendingOffer();
  }, [buyoutAssetId, hasUnresolvedAttempt, resolvePendingOffer]);

  const handleBack = React.useCallback(() => {
    if (navigation.canGoBack()) { navigation.goBack(); return; }
    if (buyoutAssetId) navigation.replace('AssetDetail', { assetId: buyoutAssetId });
    else navigation.navigate('CoOwnHub');
  }, [navigation, buyoutAssetId]);

  const handleCreateBuyoutOffer = React.useCallback(async () => {
    if (!asset || asset.id !== buyoutAssetId || !currentUser?.id || submittingScopeRef.current === offersScopeKey) return;
    const priceNum = Number(offerPrice);
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      show(t('buyout.errors.validPrice'), 'error');
      return;
    }
    const unitsNum = targetUnits.trim() ? Number(targetUnits) : undefined;
    if (unitsNum !== undefined && (!Number.isSafeInteger(unitsNum) || unitsNum <= 0)) {
      show(t('buyout.errors.validTargetUnits'), 'error');
      return;
    }
    const intent = buyoutIntent(priceNum, unitsNum);
    // The dock control and this guard read one answer. A second rule here is a
    // second place for the two to disagree.
    const gate = buyoutSubmitGate({
      pending: pendingIdempotencyKey ? { idempotencyKey: pendingIdempotencyKey, intent: pendingIntent ?? '' } : null,
      checkedKey: checkedPendingKey,
      intent,
    });
    if (gate.state === 'awaiting_check' || gate.state === 'changed_offer') return;

    // U44: explicit per-unit / total / target / settlement denomination
    // breakdown shown in the confirmation step. No expiry line: the offer's
    // lifetime is the server's policy (POST /co-own buyout-offers owns
    // expires_at), and a client-predicted timestamp would be a fabricated
    // data point on a money surface — the real expiresAt is stated by the
    // server once the offer exists and is shown on each offer row below.
    const effectiveUnits = unitsNum ?? (holdingsUnavailable ? 0 : Math.max(0, asset.totalUnits - sharesOwned));
    const totalGbp = priceNum * effectiveUnits;
    const breakdown = [
      t('buyout.confirm.breakdownTotal', { price: groupedNumber(priceNum, 2), units: groupedNumber(effectiveUnits, 0), total: groupedNumber(totalGbp, 2) }),
      t('buyout.confirm.breakdownTarget', { count: groupedNumber(effectiveUnits, 0) }),
      t('buyout.confirm.breakdownSettlement'),
    ].join('\n');

    setConfirmSheet({
      visible: true,
      title: t('buyout.confirm.title'),
      message: breakdown,
      confirmLabel: t('buyout.confirm.submit'),
      cancelLabel: t('buyout.confirm.cancel'),
      onConfirm: async () => {
        const requestScope = getAccountScope();
        const isCurrentRequest = () => isAccountScopeCurrent(requestScope)
          && requestScope.ownerId === currentUser.id && offersScopeKeyRef.current === offersScopeKey;
        if (!isCurrentRequest() || !requestScope.ownerId || submittingScopeRef.current === offersScopeKey) return;
        const storageKey = buyoutPendingStorageKey(requestScope.ownerId, asset.id);
        const saved = readBuyoutPendingOperation(sessionStorage.getString(storageKey), requestScope.ownerId, asset.id);
        // The durable record is the authority for what is unresolved, so the
        // gate is answered from it rather than from the mirrored state.
        const gate = buyoutSubmitGate({ pending: saved, checkedKey: checkedPendingKey, intent });
        if (gate.state === 'awaiting_check' || gate.state === 'changed_offer') return;
        const idempotencyKey = saved?.idempotencyKey ?? `buyout-${asset.id}-${makeStableId('key')}`;
        const retirePending = () => {
          const pending = readBuyoutPendingOperation(sessionStorage.getString(storageKey), currentUser.id, asset.id);
          if (pending?.idempotencyKey === idempotencyKey && isCurrentRequest()) sessionStorage.remove(storageKey);
        };
        submittingScopeRef.current = offersScopeKey;
        setSubmitting(true);
        setCheckedPendingKey(null);
        try {
          sessionStorage.set(storageKey, serializeBuyoutPendingOperation({ version: 1, ownerId: requestScope.ownerId, assetId: asset.id, intent, idempotencyKey }));
          setPendingIdempotencyKey(idempotencyKey);
          setPendingIntent(intent);
          await createCoOwnBuyoutOffer(asset.id, {
            bidderUserId: currentUser.id,
            offerPriceGbp: priceNum,
            targetUnits: unitsNum,
            idempotencyKey,
            metadata: { idempotencyKey },
          });
          retirePending();
          if (!isCurrentRequest()) return;
          setPendingIdempotencyKey(null);
          setPendingIntent(null);
          haptics.success();
          show(t('buyout.toast.submitted'), 'success');
          setOfferPrice('');
          setTargetUnits('');
          navigation.replace('AssetDetail', { assetId: asset.id });
        } catch (err) {
          const parsed = parseApiError(err, t('buyout.errors.submitFallback'));
          // One rule for every money mutation in this app. The exceptions this
          // screen used to add were not neutral:
          //  - `IDEMPOTENCY_KEY_REUSED` is the server refusing the request in
          //    words ("already used with different buyout terms",
          //    backend/api/src/routes/coOwn.ts:6117-6123). Kept as unresolved
          //    here, the pending record survived and the lookup below answered
          //    with the EARLIER offer stored under that key, which this screen
          //    then reported as confirmed with a success haptic — a success this
          //    attempt did not produce.
          //  - 401 and 429 are answered by auth and rate-limit hooks before the
          //    handler runs (the route's own `rateLimit` at coOwn.ts:6055), so
          //    nothing was written and nothing is unknown about them.
          const outcomeUnknown = isMutationOutcomeUnknown(parsed, isOffline);
          if (!outcomeUnknown) retirePending();
          if (!isCurrentRequest()) return;
          if (outcomeUnknown) {
            show(t('buyout.toast.unconfirmedInfo'), 'info');
          } else {
            setPendingIdempotencyKey(null);
            setPendingIntent(null);
            show(parsed.message, 'error');
          }
        } finally {
          if (submittingScopeRef.current === offersScopeKey) submittingScopeRef.current = null;
          if (isCurrentRequest()) setSubmitting(false);
        }
      },
      variant: 'default' });
  }, [asset, buyoutAssetId, checkedPendingKey, currentUser?.id, haptics, holdingsUnavailable, isOffline, navigation, offerPrice, offersScopeKey, pendingIdempotencyKey, pendingIntent, sharesOwned, show, t, targetUnits]);

  // One answer, three consumers: what the banner says, what the primary control
  // is allowed to do, and what the submit path refuses. Deriving them from the
  // same gate is the only way to keep the words and the control agreeing.
  const attemptGate = buyoutSubmitGate({
    pending: pendingIdempotencyKey
      ? { idempotencyKey: pendingIdempotencyKey, intent: pendingIntent ?? '' }
      : null,
    checkedKey: checkedPendingKey,
    intent: buyoutIntent(Number(offerPrice), targetUnits.trim() ? Number(targetUnits) : undefined),
  });

  if (isLoading) {
    return (
      <FlagshipScreen
        style={{ backgroundColor: colors.background }}
        header={
          <FlagshipHeader
            title={t('buyout.header.title')}
            subtitle={t('buyout.header.subtitle')}
            onBack={handleBack}
          />
        }
        scrollEnabled={false}
      >
        <CoOwnStateCanvas variant="loading" />
      </FlagshipScreen>
    );
  }

  if (isError || !asset) {
    return (
      <FlagshipScreen
        style={{ backgroundColor: colors.background }}
        header={
          <FlagshipHeader
            title={t('buyout.header.title')}
            subtitle={t('buyout.header.subtitle')}
            onBack={handleBack}
          />
        }
        scrollEnabled={false}
      >
        <CoOwnStateCanvas
          variant="error"
          title={t('buyout.errorState.title')}
          subtitle={t('buyout.errorState.subtitle')}
          actionLabel={t('buyout.errorState.action')}
          onAction={() => navigation.navigate('CoOwnHub')}
        />
      </FlagshipScreen>
    );
  }

  const ownershipPct = !holdingsUnavailable && asset.totalUnits > 0 ? (sharesOwned / asset.totalUnits) * 100 : null;
  const ownsAll = !holdingsUnavailable && asset.totalUnits > 0 && sharesOwned >= asset.totalUnits;
  const remainingUnits = holdingsUnavailable ? null : Math.max(0, asset.totalUnits - sharesOwned);
  const imageHeight = Math.min(screenWidth * 0.5, 240);

  return (
    <FlagshipScreen
      style={{ backgroundColor: colors.background }}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      header={
        <FlagshipHeader
          title={t('buyout.header.title')}
          // The item name is anchored once — in the body under the hero image —
          // not restated here. A header subtitle that repeats the body title is
          // the "duplicate heading" tell (AGENTS.md §4); the header instead names
          // what this screen does, matching the loading/error headers.
          subtitle={t('buyout.header.subtitle')}
          onBack={handleBack}
        />
      }
      scrollEnabled={false}
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: scrollBottomPadding }]} showsVerticalScrollIndicator={false}>
        {/* Item image */}
        {asset.imageUrl ? (
          <CachedImage uri={asset.imageUrl} style={[styles.image, { height: imageHeight }]} contentFit="cover" transition={Motion.transitions.mediaLoad.duration} />
        ) : null}

        {/* Title */}
        <Text style={[styles.title, { color: colors.textPrimary }]}>{asset.title}</Text>

        {/* Position summary — flat section with hairline rows */}
        <View style={[styles.positionSection, { borderBottomColor: colors.borderSubtle }]}>
          <View style={[styles.positionRow, { borderBottomColor: colors.borderSubtle }]}>
            <Text style={[styles.positionLabel, { color: colors.textMuted }]}>{t('buyout.position.yourUnits')}</Text>
            <Text
              style={[styles.positionValue, { color: holdingsUnavailable ? colors.textMuted : colors.textPrimary }]}
            >
              {holdingsUnavailable ? t('buyout.position.unavailable') : `${sharesOwned} / ${asset.totalUnits}` }
            </Text>
          </View>
          <View style={[styles.positionRow, { borderBottomColor: colors.borderSubtle }]}>
            <Text style={[styles.positionLabel, { color: colors.textMuted }]}>{t('buyout.position.ownership')}</Text>
            <Text style={[styles.positionValue, { color: colors.textPrimary }]}>
              {ownershipPct != null ? `${ownershipPct.toFixed(1)}%` : '—'}
            </Text>
          </View>
          <View style={styles.positionRowLast}>
            <Text style={[styles.positionLabel, { color: colors.textMuted }]}>{t('buyout.position.remaining')}</Text>
            <Text style={[styles.positionValue, { color: colors.textPrimary }]}>
              {remainingUnits != null ? `${remainingUnits} units` : '—'}
            </Text>
          </View>
        </View>

        {/* Position consequence — one quiet line, not a centered icon/title/body
            hero (§4). The ownsAll title states the terminal fact; the offer form
            needs no section title (the header already names the screen and each
            field self-labels), only the one mechanic the fields cannot say:
            an offer is a request holders decide on, not an instant purchase. */}
        {ownsAll ? (
          <View style={styles.quietNote}>
            <AppIcon concept="success" variant="filled" size="sm" color="successText" decorative />
            <Text style={[styles.quietNoteText, { color: colors.textPrimary }]}>{t('buyout.position.ownsAll')}</Text>
          </View>
        ) : (
          <Text style={[styles.quietNoteText, { color: colors.textMuted }]}>
            {t('buyout.form.mechanicHint')}
          </Text>
        )}

        {/* Buyout offer form — flat section */}
        {!ownsAll && (
          <View style={styles.formSection}>
            <Text style={[styles.formLabel, { color: colors.textSecondary }]}>{t('buyout.form.price')}</Text>
            {/* Currency travels inside the field (DEP-048 grammar), resolved from
                the reader's currency — this label used to hard-code "GBP £" and
                misstate the currency for every non-GBP reader. */}
            <PriceInput
              variant="field"
              value={offerPrice}
              onChangeText={setOfferPrice}
              keyboardType="decimal-pad"
              placeholder={t('buyout.form.pricePlaceholder')}
              accessibilityLabel={t('buyout.form.priceA11y')}
            />

            <Text style={[styles.formLabel, { color: colors.textSecondary, marginTop: Space.md }]}>{t('buyout.form.targetUnits')}</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.textPrimary }]}
              value={targetUnits}
              onChangeText={setTargetUnits}
              placeholder={remainingUnits != null ? t('buyout.form.targetPlaceholderRemaining', { count: remainingUnits }) : t('buyout.form.targetPlaceholderAll')}
              placeholderTextColor={colors.textMuted}
              keyboardType="numeric"
              accessibilityLabel={t('buyout.form.targetA11y')}
            />
            <Text style={[styles.formHint, { color: colors.textMuted }]}>
              {t('buyout.form.targetHint')}
            </Text>

            {/* U44: live per-unit / total breakdown before submit. Every row
                here is a client-computable truth (price × units, target,
                settlement currency). The offer's expiry is deliberately
                absent — it is the server's policy fact, stated by the offer
                row once the offer exists, never predicted from the handset
                clock before submission (AGENTS.md §11). */}
            {(() => {
              const priceNum = parseFloat(offerPrice);
              if (!priceNum || priceNum <= 0) return null;
              const unitsNum = targetUnits.trim() ? parseInt(targetUnits, 10) : (remainingUnits ?? 0);
              if (!unitsNum || unitsNum <= 0) return null;
              const totalGbp = priceNum * unitsNum;
              return (
                <View style={[styles.breakdown, { borderTopColor: colors.borderSubtle }]}>
                  <Text style={[styles.breakdownLine, { color: colors.textPrimary }]}>
                    {t('buyout.breakdown.line', { price: groupedNumber(priceNum, 2), units: groupedNumber(unitsNum, 0), total: groupedNumber(totalGbp, 2) })}
                  </Text>
                  <View style={[styles.breakdownRow, { borderBottomColor: colors.borderSubtle }]}>
                    <Text style={[styles.breakdownLabel, { color: colors.textMuted }]}>{t('buyout.breakdown.target')}</Text>
                    <Text style={[styles.breakdownValue, { color: colors.textPrimary }]}>{t('buyout.breakdown.units', { count: groupedNumber(unitsNum, 0) })}</Text>
                  </View>
                  <View style={styles.breakdownRowLast}>
                    <Text style={[styles.breakdownLabel, { color: colors.textMuted }]}>{t('buyout.breakdown.settlement')}</Text>
                    <Text style={[styles.breakdownValue, { color: colors.textPrimary }]}>GBP</Text>
                  </View>
                </View>
              );
            })()}
          </View>
        )}

        {/* U45: an unresolved create. Three states, each named: the check has
            not returned, the check returned nothing so this same offer may be
            replayed, or the form now holds a different offer and the primary
            control is inert until the earlier one is resolved. */}
        {hasUnresolvedAttempt && (
          <View style={[styles.uncertainSection, { borderBottomColor: colors.borderSubtle }]}>
            <AppIcon name="cloud-offline-outline" size="lg" color="warningText" decorative />
            <Text style={[styles.uncertainTitle, { color: colors.textPrimary }]}>
              {t('buyout.uncertain.title')}
            </Text>
            <Text style={[styles.uncertainBody, { color: colors.textSecondary }]}>
              {attemptGate.state === 'replay_same_offer'
                ? t('buyout.uncertain.retryBody')
                : attemptGate.state === 'changed_offer'
                  ? t('buyout.uncertain.changedOfferBody')
                  : t('buyout.uncertain.body')}
            </Text>
            <AppButton
              title={offersLoading ? t('buyout.uncertain.checking') : t('buyout.uncertain.retry')}
              onPress={() => { haptics.tap(); void resolvePendingOffer(); }}
              variant="secondary"
              size="md"
              disabled={offersLoading || submitting}
              accessibilityLabel={t('buyout.uncertain.retryA11y')}
              style={{ marginTop: Space.sm, alignSelf: 'stretch' }}
            />
          </View>
        )}

        {/* U46: holder review surface — active buyout offers for this asset.
            Holders who own units (and are not the bidder) can accept. */}
        {!ownsAll && (
          <View style={styles.offersSection}>
            <Text style={[styles.offersSectionTitle, { color: colors.textPrimary }]}>
              {t('buyout.offers.title')}
            </Text>
            {offersUnavailable ? (
              <View>
                <Text style={[styles.offersEmpty, { color: colors.textMuted }]}>
                  {t('buyout.offers.loadError')}
                </Text>
                <AppButton
                  title={offersRefreshing ? t('buyout.offers.retrying') : t('buyout.offers.retry')}
                  onPress={() => { haptics.tap(); void refreshBuyoutOffers(); }}
                  variant="secondary"
                  size="md"
                  disabled={offersRefreshing}
                  accessibilityLabel={t('buyout.offers.retryA11y')}
                  style={{ marginTop: Space.xs, alignSelf: 'flex-start' }}
                />
              </View>
            ) : buyoutOffers.length === 0 ? (
              <Text style={[styles.offersEmpty, { color: colors.textMuted }]}>
                {t('buyout.offers.empty')}
              </Text>
            ) : (
              buyoutOffers.map((offer) => {
                const isOwnBid = offer.bidderUserId === currentUser?.id;
                const canAccept = !holdingsUnavailable && sharesOwned > 0 && !isOwnBid && offer.status === 'open';
                const remainingTarget = Math.max(0, offer.targetUnits - offer.acceptedUnits);
                const offerExpired = new Date(offer.expiresAt).getTime() <= Date.now();
                const maxAccept = Math.min(sharesOwned, remainingTarget);
                const unitsStr = acceptUnits[offer.id] ?? '';
                const unitsNum = unitsStr.trim() ? parseInt(unitsStr, 10) : maxAccept;
                const acceptTotalGbp = (offer.offerPriceGbp) * (unitsNum || 0);
                // Premium vs the asset's reference price — derived from real
                // contract fields so a holder sees the offer in context
                // ("±N percent vs reference"), not an unanchored number.
                const referencePrice = asset.unitPriceGbp;
                const offerPremiumPct = referencePrice > 0
                  ? ((offer.offerPriceGbp - referencePrice) / referencePrice) * 100
                  : null;
                return (
                  <View key={offer.id} style={[styles.offerCard, { borderColor: colors.borderSubtle }]}>
                    <View style={[styles.offerHeader, { borderBottomColor: colors.borderSubtle }]}>
                      <View style={styles.offerHeaderLeft}>
                        <Text style={[styles.offerPrice, { color: colors.textPrimary }]}>
                          {t('buyout.offers.perUnit', { price: groupedNumber(offer.offerPriceGbp, 2) })}
                        </Text>
                        {offerPremiumPct != null && (
                          <Text style={[styles.offerPremium, { color: offerPremiumPct >= 0 ? colors.successText : colors.dangerText }]}>
                            {t('buyout.offers.premium', { pct: (offerPremiumPct >= 0 ? '+' : '') + offerPremiumPct.toFixed(1) })}
                          </Text>
                        )}
                      </View>
                      <Text style={[styles.offerStatus, { color: offerExpired ? colors.textMuted : colors.successText }]}>
                        {offerExpired ? t('buyout.offers.expired') : t('buyout.offers.open')}
                      </Text>
                    </View>
                    <View style={[styles.offerRow, { borderBottomColor: colors.borderSubtle }]}>
                      <Text style={[styles.offerLabel, { color: colors.textMuted }]}>{t('buyout.breakdown.target')}</Text>
                      <Text style={[styles.offerValue, { color: colors.textPrimary }]}>
                        {groupedNumber(offer.targetUnits, 0)} units
                      </Text>
                    </View>
                    <View style={[styles.offerRow, { borderBottomColor: colors.borderSubtle }]}>
                      <Text style={[styles.offerLabel, { color: colors.textMuted }]}>{t('buyout.breakdown.accepted')}</Text>
                      <Text style={[styles.offerValue, { color: colors.textPrimary }]}>
                        {groupedNumber(offer.acceptedUnits, 0)} / {groupedNumber(offer.targetUnits, 0)} units
                      </Text>
                    </View>
                    <View style={[styles.offerRow, { borderBottomColor: colors.borderSubtle }]}>
                      <Text style={[styles.offerLabel, { color: colors.textMuted }]}>{t('buyout.position.remaining')}</Text>
                      <Text style={[styles.offerValue, { color: colors.textPrimary }]}>
                        {groupedNumber(remainingTarget, 0)} units
                      </Text>
                    </View>
                    <View style={styles.offerRowLast}>
                      <Text style={[styles.offerLabel, { color: colors.textMuted }]}>{t('buyout.breakdown.expires')}</Text>
                      <Text style={[styles.offerValue, { color: colors.textPrimary }]}>
                        {new Date(offer.expiresAt).toLocaleString('en-GB', {
                          day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
                        })}
                      </Text>
                    </View>

                    {isOwnBid ? (
                      <Text style={[styles.offerNote, { color: colors.textMuted }]}>
                        {t('buyout.offers.yourOffer')}
                      </Text>
                    ) : canAccept && !offerExpired ? (
                      <View style={styles.offerAccept}>
                        <Text style={[styles.formLabel, { color: colors.textSecondary }]}>
                          {t('buyout.offers.acceptLabel', { count: groupedNumber(maxAccept, 0) })}
                        </Text>
                        <TextInput
                          style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.textPrimary }]}
                          value={unitsStr}
                          onChangeText={(text) => setAcceptUnits((prev) => ({ ...prev, [offer.id]: text }))}
                          placeholder={String(maxAccept)}
                          placeholderTextColor={colors.textMuted}
                          keyboardType="numeric"
                          accessibilityLabel={t('buyout.offers.acceptA11y', { id: offer.id })}
                        />
                        <Text style={[styles.formHint, { color: colors.textMuted }]}>
                          {t('buyout.offers.receiveHint', { total: groupedNumber(acceptTotalGbp, 2), units: groupedNumber(unitsNum, 0) })}
                        </Text>
                        <AppButton
                          title={acceptingOfferId === offer.id ? t('buyout.offers.accepting') : t('buyout.offers.acceptCta')}
                          onPress={() => {
                            haptics.press();
                            void (async () => {
                              if (!currentUser?.id) return;
                              const requestScope = getAccountScope();
                              const isCurrentAccept = () => requestScope.ownerId === currentUser.id
                                && isAccountScopeCurrent(requestScope) && offersScopeKeyRef.current === offersScopeKey;
                              if (!isCurrentAccept() || acceptingScopeRef.current === offersScopeKey) return;
                              const commit = unitsStr.trim() ? Number(unitsStr) : maxAccept;
                              if (!Number.isSafeInteger(commit) || commit <= 0 || commit > maxAccept) {
                                show(t('buyout.errors.validUnitCount'), 'error');
                                return;
                              }
                              acceptingScopeRef.current = offersScopeKey;
                              setAcceptingOfferId(offer.id);
                              try {
                                await acceptCoOwnBuyoutOffer(offer.id, {
                                  holderUserId: currentUser.id,
                                  units: commit,
                                });
                                if (!isCurrentAccept()) return;
                                haptics.success();
                                show(t('buyout.toast.accepted', { count: commit, price: groupedNumber(offer.offerPriceGbp, 2) }), 'success');
                                // Refresh offers to reflect updated accepted_units,
                                // AND the holder's own units — a stale sharesOwned
                                // would leave maxAccept overstated and let the UI
                                // invite an over-commit the server then rejects.
                                const [refreshed, refreshedHoldings] = await Promise.all([
                                  listCoOwnBuyoutOffers(asset.id, { status: 'open', limit: 20 }),
                                  fetchCoOwnHoldings(currentUser.id).catch(() => null),
                                ]);
                                if (!isCurrentAccept()) return;
                                setBuyoutOffers(refreshed);
                                if (refreshedHoldings) {
                                  const holding = refreshedHoldings.find((h) => h.assetId === asset.id);
                                  setSharesOwned(holding?.unitsOwned ?? 0);
                                }
                                setAcceptUnits((prev) => {
                                  const next = { ...prev };
                                  delete next[offer.id];
                                  return next;
                                });
                              } catch (err) {
                                if (!isCurrentAccept()) return;
                                const parsed = parseApiError(err, t('buyout.errors.acceptFallback'));
                                // §37.7 — a response that never arrived is an unknown
                                // outcome, not a failure. The create path above already
                                // holds this line; the accept path must not be the
                                // exception. Asserting a definitive error here would
                                // imply nothing was committed and invite a blind retry
                                // that can double-accept units the holder meant to sell
                                // once. So: never a fake error, never a fake success —
                                // re-read the offer book and holdings so the surface
                                // shows the server's real state, then tell the buyer the
                                // result is unconfirmed and safe to re-check.
                                const outcomeUnknown = isMutationOutcomeUnknown(parsed, isOffline);
                                if (outcomeUnknown) {
                                  try {
                                    const [refreshed, refreshedHoldings] = await Promise.all([
                                      listCoOwnBuyoutOffers(asset.id, { status: 'open', limit: 20 }),
                                      fetchCoOwnHoldings(currentUser.id).catch(() => null),
                                    ]);
                                    if (!isCurrentAccept()) return;
                                    setBuyoutOffers(refreshed);
                                    if (refreshedHoldings) {
                                      const holding = refreshedHoldings.find((h) => h.assetId === asset.id);
                                      setSharesOwned(holding?.unitsOwned ?? 0);
                                    }
                                    setAcceptUnits((prev) => {
                                      const next = { ...prev };
                                      delete next[offer.id];
                                      return next;
                                    });
                                  } catch {
                                    // The re-read also failed (still offline) — leave the
                                    // book untouched; the unconfirmed notice below is
                                    // still the honest answer.
                                  }
                                  show(t('buyout.toast.unconfirmedInfo'), 'info');
                                } else {
                                  show(parsed.message, 'error');
                                }
                              } finally {
                                if (acceptingScopeRef.current === offersScopeKey) acceptingScopeRef.current = null;
                                if (isCurrentAccept()) setAcceptingOfferId(null);
                              }
                            })();
                          }}
                          variant="primary"
                          size="md"
                          disabled={acceptingOfferId !== null}
                          style={{ marginTop: Space.sm, alignSelf: 'stretch' }}
                          accessibilityLabel={t('buyout.offers.acceptSubmitA11y', { id: offer.id })}
                        />
                      </View>
                    ) : !offerExpired ? (
                      <Text style={[styles.offerNote, { color: colors.textMuted }]}>
                        {holdingsUnavailable
                          ? t('buyout.offers.cannotHoldings')
                          : sharesOwned <= 0
                            ? t('buyout.offers.cannotNoUnits')
                            : t('buyout.offers.cannot')}
                      </Text>
                    ) : null}
                  </View>
                );
              })
            )}
          </View>
        )}
      </ScrollView>

      {/* Sticky action dock */}
      <CoOwnStickyActionDock>
        {ownsAll ? (
          <AppButton
            title={t('buyout.dock.backToItem')}
            onPress={() => { haptics.tap(); navigation.replace('AssetDetail', { assetId: asset.id }); }}
            variant="secondary"
            size="lg"
            icon={<AppIcon concept="back" variant="filled" size="sm" color="textPrimary" decorative />}
            accessibilityLabel={t('buyout.dock.backToItemA11y')}
            style={{ flex: 1 }}
          />
        ) : (
          <View style={{ flexDirection: 'row', gap: Space.sm, flex: 1 }}>
            <AppButton
              title={t('buyout.dock.back')}
              onPress={() => { haptics.tap(); handleBack(); }}
              variant="secondary"
              size="lg"
              accessibilityLabel={t('buyout.dock.backA11y')}
              style={{ flex: 1 }}
            />
            <AppButton
              title={submitting ? t('buyout.dock.submitting') : t('buyout.dock.submitOffer')}
              onPress={() => { haptics.press(); void handleCreateBuyoutOffer(); }}
              variant="primary"
              size="lg"
              disabled={submitting || offersLoading || !offerPrice
                || attemptGate.state === 'awaiting_check' || attemptGate.state === 'changed_offer'}
              icon={submitting ? <ActivityIndicator size="small" color={colors.textInverse} /> : <AppIcon concept="send" size="sm" color="textInverse" decorative />}
              accessibilityLabel={t('buyout.dock.submitA11y')}
              style={{ flex: 2 }}
            />
          </View>
        )}
      </CoOwnStickyActionDock>

      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((prev) => ({ ...prev, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel}
        cancelLabel={confirmSheet.cancelLabel}
        onConfirm={confirmSheet.onConfirm}
        variant={confirmSheet.variant}
      />
    </FlagshipScreen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md },
  image: {
    width: '100%',
    borderRadius: Radius.lg,
    marginBottom: Space.md },
  title: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    letterSpacing: TypographyV2.screenTitle.letterSpacing + 0.1,
    lineHeight: TypographyV2.screenTitle.lineHeight,
    marginBottom: Space.md },
  positionSection: {
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth },
  positionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth },
  positionRowLast: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.sm },
  positionLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  positionValue: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  // One quiet line — the position consequence and the offer mechanic. Left
  // edge flush with the position rows above; no centered hero, no border
  // (the position section's hairline already separates the blocks).
  quietNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.sm },
  quietNoteText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    lineHeight: TypographyV2.body.lineHeight },
  formSection: {
    paddingVertical: Space.md },
  formLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginBottom: Space.xs },
  input: {
    borderWidth: Stroke.standard,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'] },
  formHint: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.xs },
  // U44: live breakdown
  breakdown: {
    marginTop: Space.md,
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth },
  breakdownLine: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'],
    marginBottom: Space.sm },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth },
  breakdownRowLast: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.xs },
  breakdownLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  breakdownValue: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'] },
  // U45: uncertain-submit banner
  uncertainSection: {
    paddingVertical: Space.lg,
    gap: Space.sm,
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth },
  uncertainTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing + 0.1,
    textAlign: 'center' },
  uncertainBody: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    lineHeight: TypographyV2.body.lineHeight,
    textAlign: 'center' },
  // U46: holder review surface
  offersSection: {
    paddingVertical: Space.md },
  offersSectionTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing + 0.1,
    marginBottom: Space.sm },
  offersEmpty: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    lineHeight: TypographyV2.body.lineHeight },
  offerCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.md,
    padding: Space.md,
    marginBottom: Space.sm },
  offerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: Space.xs },
  offerHeaderLeft: {
    flex: 1,
    minWidth: 0,
    gap: Space.xxs },
  offerPrice: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'] },
  offerPremium: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] },
  offerStatus: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  offerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth },
  offerRowLast: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.xs },
  offerLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  offerValue: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'] },
  offerNote: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.sm },
  offerAccept: {
    marginTop: Space.sm } });
