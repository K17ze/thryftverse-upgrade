import React from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, useWindowDimensions } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useCurrencyContext } from '../context/CurrencyContext';
import { toFiat, toIze, formatIzeAmount } from '../utils/currency';
import { sanitizeDecimalInput, sanitizeIntegerInput } from '../utils/currencyAuthoringFlows';
import { getCreateCoOwnInitialState } from '../utils/syndicatePrefill';
import { createCoOwnAsset, fetchIssuerVerification, signRecourseAgreement, fetchCoOwnPolicy } from '../services/marketApi';
import { fetchUserListingsFromApi, type ListingApiItem } from '../services/listingsApi';
import { parseApiError } from '../lib/apiClient';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { CachedImage } from '../components/CachedImage';
import { getListingCoverUri } from '../utils/media';
import { AppButton } from '../components/ui/AppButton';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize, type IoniconsGlyphName } from '../theme/iconTokens';
import { AppInput } from '../components/ui/AppInput';
import { PriceInput } from '../components/ui/PriceInput';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { Space, Radius, DockConstants, Control, Stroke, LetterSpacing } from '../theme/designTokens';
import { Motion } from '../theme/motionTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useBackendData } from '../context/BackendDataContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../platform/server/queryKeys';
import { useHaptic } from '../hooks/useHaptic';
import { haptics } from '../utils/haptics';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import {
  CoOwnIssueStudioStep,
  CoOwnStickyActionDock,
  CoOwnRiskDisclosure,
  CoOwnCreateStudioSkeleton,
  CoOwnStateCanvas,
} from '../components/coown';

type NavT = NativeStackNavigationProp<RootStackParamList>;
type RouteT = RouteProp<RootStackParamList, 'CreateCoOwn'>;

// The backend enforces a maximum of 20 units per Co-Own issuance.
// This is a real backend constraint, not a UI-only limit.
const DEFAULT_MAX_UNITS = 20;

type Stage = 'select' | 'configure' | 'review' | 'recourse';

export default function CreateCoOwnScreen() {
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteT>();
  const { colors } = useAppTheme();
  const { show } = useToast();
  const { t } = useAppTranslation('coOwn');
  const { formatFromFiat } = useFormattedPrice();
  const { currencyCode, fxRates } = useCurrencyContext();
  const haptic = useHaptic();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const scrollBottomPadding = Math.max(insets.bottom, Space.md) + DockConstants.singleActionHeight;
  const { refreshListings } = useBackendData();
  const queryClient = useQueryClient();

  const prefill = route.params;

  const currentUser = useStore((state) => state.currentUser);
  const issuerId = currentUser?.id ?? '';

  // Fetch issuer listings from the backend API (not mockData).
  const [issuerListings, setIssuerListings] = React.useState<ListingApiItem[]>([]);
  const [isLoadingListings, setIsLoadingListings] = React.useState(true);
  const [listingsError, setListingsError] = React.useState(false);

  const loadListings = React.useCallback(() => {
    if (!issuerId) { setIsLoadingListings(false); return; }
    let cancelled = false;
    setIsLoadingListings(true);
    setListingsError(false);

    fetchUserListingsFromApi(issuerId, { status: 'active', limit: 50 })
      .then((result) => {
        if (cancelled) return;
        // Safety filter: only show listings where sellerId === issuerId.
        // The backend should already filter by userId, but this prevents
        // any cross-user listing leakage.
        const ownListings = result.items.filter((item) => item.sellerId === issuerId);
        setIssuerListings(ownListings);
      })
      .catch(() => {
        if (cancelled) return;
        // Preserve any previously loaded listings; mark as error so the
        // UI can distinguish "fetch failed" from "no listings".
        setListingsError(true);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingListings(false);
      });

    return () => { cancelled = true; };
  }, [issuerId]);

  React.useEffect(() => {
    return loadListings();
  }, [loadListings]);

  const initialState = React.useMemo(
    () => getCreateCoOwnInitialState(prefill, issuerListings[0]?.id ?? ''),
    [prefill, issuerListings]
  );

  const [stage, setStage] = React.useState<Stage>('select');
  const [selectedListingId, setSelectedListingId] = React.useState(initialState.selectedListingId);
  const [totalUnitsInput, setTotalUnitsInput] = React.useState(initialState.totalUnitsInput);
  const [unitPriceInput, setUnitPriceInput] = React.useState(initialState.unitPriceInput);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [recourseAccepted, setRecourseAccepted] = React.useState(false);
  const [createdAssetId, setCreatedAssetId] = React.useState<string | null>(null);
  // Leaving the recourse stage strands a created-but-unsigned asset —
  // confirm before navigating out so the issuer knows signing can
  // resume later (same discard-confirm pattern as EditGroupScreen).
  const [leaveConfirmVisible, setLeaveConfirmVisible] = React.useState(false);

  // ── WS2: Issuer KYC gate ──
  // The backend requires 'id' or 'seller' tier to issue. Fetch the
  // current tier so we can show a blocking notice before the user
  // reaches the issue button (fail fast, don't let them fill the form
  // only to hit a 403).
  const [issuerTier, setIssuerTier] = React.useState<'email' | 'id' | 'seller' | null | 'loading' | 'unavailable'>('loading');
  const loadVerification = React.useCallback(() => {
    if (!issuerId) { setIssuerTier(null); return; }
    let cancelled = false;
    setIssuerTier('loading');
    fetchIssuerVerification(issuerId)
      .then((result) => { if (!cancelled) setIssuerTier(result?.tier ?? 'email'); })
      .catch(() => { if (!cancelled) setIssuerTier('unavailable'); });
    return () => { cancelled = true; };
  }, [issuerId]);

  React.useEffect(() => {
    return loadVerification();
  }, [loadVerification]);

  const canIssue = issuerTier === 'id' || issuerTier === 'seller';

  // ── Trust profile (WS1) ──
  // Legal vehicle type is required for issuance (equity-market pattern:
  // no listing without a disclosed legal wrapper). Defaults to 'spv'.
  const [legalVehicleType, setLegalVehicleType] = React.useState<'spv' | 'llc' | 'trust' | 'series_llc' | 'none'>('spv');
  const [legalVehicleName, setLegalVehicleName] = React.useState('');
  const [legalVehicleJurisdiction, setLegalVehicleJurisdiction] = React.useState('');
  const [issuerJurisdiction, setIssuerJurisdiction] = React.useState('');
  const [custodianName, setCustodianName] = React.useState('');
  const [custodianLocation, setCustodianLocation] = React.useState('');
  const [custodyInsured, setCustodyInsured] = React.useState(false);
  const [custodyInsurer, setCustodyInsurer] = React.useState('');
  const [authenticityMethod, setAuthenticityMethod] = React.useState('');
  const [provenance, setProvenance] = React.useState('');
  const [conditionGrade, setConditionGrade] = React.useState('');
  const [appraisalValueInput, setAppraisalValueInput] = React.useState('');
  const [appraisalValuedAt, setAppraisalValuedAt] = React.useState('');
  const [appraisalValuer, setAppraisalValuer] = React.useState('');
  const [custodyPolicyRef, setCustodyPolicyRef] = React.useState('');
  const [custodyCoverageInput, setCustodyCoverageInput] = React.useState('');
  const [buyerProtectionTermsUrl, setBuyerProtectionTermsUrl] = React.useState('');
  const [buyerProtection, setBuyerProtection] = React.useState(false);
  const [maxIssuanceUnits, setMaxIssuanceUnits] = React.useState(DEFAULT_MAX_UNITS);

  React.useEffect(() => {
    let live = true;
    fetchCoOwnPolicy().then((policy) => {
      if (live && Number.isInteger(policy.maxIssuanceUnits) && policy.maxIssuanceUnits > 0) setMaxIssuanceUnits(policy.maxIssuanceUnits);
    }).catch(() => { /* server remains authoritative; keep the last-known UI fallback */ });
    return () => { live = false; };
  }, []);

  const handleTotalUnitsChange = React.useCallback((value: string) => {
    const sanitized = sanitizeIntegerInput(value);
    if (!sanitized) { setTotalUnitsInput(''); return; }
    const parsed = Math.floor(Number(sanitized));
    if (!Number.isFinite(parsed) || parsed <= 0) { setTotalUnitsInput('1'); return; }
    setTotalUnitsInput(String(Math.min(maxIssuanceUnits, parsed)));
  }, [maxIssuanceUnits]);

  const fromDisplayToGbp = React.useCallback(
    (amountDisplay: number) => {
      if (currencyCode === 'GBP') return amountDisplay;
      const amountIze = toIze(amountDisplay, currencyCode, fxRates);
      return toFiat(amountIze, 'GBP', fxRates);
    },
    [currencyCode, fxRates]
  );

  React.useEffect(() => {
    if (!issuerListings.length) return;
    if (!issuerListings.some((item) => item.id === selectedListingId)) {
      setSelectedListingId(issuerListings[0].id);
    }
  }, [issuerListings, selectedListingId]);

  const selectedListing = React.useMemo(
    () => issuerListings.find((item) => item.id === selectedListingId),
    [issuerListings, selectedListingId]
  );

  const issueCoOwn = async () => {
    if (!selectedListing) {
      show(t('create.errors.selectListing'), 'error');
      return;
    }
    if (!issuerId) {
      show(t('create.errors.signIn'), 'error');
      return;
    }

    const totalUnits = Number(totalUnitsInput);
    if (!Number.isFinite(totalUnits) || totalUnits < 1 || totalUnits > maxIssuanceUnits || !Number.isInteger(totalUnits)) {
      show(t('create.errors.unitsRange', { max: maxIssuanceUnits }), 'error');
      return;
    }

    const unitPriceGBP = fromDisplayToGbp(Number(unitPriceInput));
    if (!Number.isFinite(unitPriceGBP) || unitPriceGBP <= 0) {
      show(t('create.errors.unitPrice', { currency: currencyCode }), 'error');
      return;
    }

    const unitPriceStable = toIze(unitPriceGBP, 'GBP', fxRates);
    if (!Number.isFinite(unitPriceStable) || unitPriceStable <= 0) {
      show(t('create.errors.stableValue'), 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const imageUrl = getListingCoverUri(selectedListing.images, selectedListing.imageUrl ?? '');
      const result = await createCoOwnAsset({
        id: `coown_${selectedListing.id}`.slice(0, 64),
        listingId: selectedListing.id,
        issuerId,
        title: selectedListing.title,
        imageUrl,
        totalUnits,
        unitPriceGbp: unitPriceGBP,
        unitPriceStable,
        settlementMode: 'ONEZE',
        // ── Trust profile (WS1) ──
        legalVehicleType,
        legalVehicleName: legalVehicleType !== 'none' ? legalVehicleName.trim() || undefined : undefined,
        legalVehicleJurisdiction: legalVehicleJurisdiction.trim() || undefined,
          issuerJurisdiction: issuerJurisdiction.trim() || undefined,
        custodianName: custodianName.trim() || undefined,
        custodianLocation: custodianLocation.trim() || undefined,
        custodyInsured: custodyInsured || undefined,
        custodyInsurer: custodyInsured ? custodyInsurer.trim() || undefined : undefined,
        authenticityMethod: authenticityMethod.trim() || undefined,
        // Entered methodology is evidence metadata only. Verification must be
        // awarded by the server-side review flow, never asserted by the issuer.
        authenticityStatus: authenticityMethod.trim() ? 'pending' : 'unverified',
        provenance: provenance.trim() || undefined,
        conditionGrade: conditionGrade.trim() || undefined,
        appraisalValueGbp: appraisalValueInput ? Number(appraisalValueInput) : undefined,
        appraisalValuedAt: appraisalValuedAt ? new Date(appraisalValuedAt).toISOString() : undefined,
        appraisalValuer: appraisalValuer.trim() || undefined,
        custodyPolicyRef: custodyPolicyRef.trim() || undefined,
        custodyCoverageGbp: custodyCoverageInput ? Number(custodyCoverageInput) : undefined,
        buyerProtection,
        buyerProtectionTermsUrl: buyerProtectionTermsUrl.trim() || undefined,
      });
      // Store the created asset ID for the recourse signing step
      const assetId = result.asset.id;
      setCreatedAssetId(assetId);
      // Move to the recourse agreement signing stage
      setStage('recourse');
    } catch (err) {
      show(parseApiError(err, t('create.errors.issueFallback')).message, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const signAndFinish = async () => {
    if (!createdAssetId) {
      show(t('create.errors.assetNotCreated'), 'error');
      return;
    }
    if (!recourseAccepted) {
      show(t('create.errors.recourseRequired'), 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      await signRecourseAgreement(createdAssetId, { personalGuarantee: true });
      show(t('create.success.issued'), 'success');
      // The backend pauses the listing when a co-own asset is created from
      // it. Refresh the feed + invalidate the listing detail so the paused
      // status propagates immediately when the user returns.
      void refreshListings();
      if (selectedListing) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(selectedListing.id) });
      }
      // Co-Own query keys are camelCase 'coOwn' — the previous lowercase
      // 'coown' key never matched a live query. The issuance gives the
      // issuer a new holding, so invalidate their holdings prefix; the
      // assets catalogue itself is direct-fetch + focus refetch.
      if (issuerId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.coOwn.holdings(issuerId) });
      }
      navigation.goBack();
    } catch (err) {
      const { message } = parseApiError(err, t('create.errors.signFallback'));
      show(t('create.errors.signPartial', { message }), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const estimatedValue = React.useMemo(() => {
    const units = Number(totalUnitsInput);
    const unitPrice = fromDisplayToGbp(Number(unitPriceInput));
    if (!Number.isFinite(units) || !Number.isFinite(unitPrice)) return 0;
    return units * unitPrice;
  }, [fromDisplayToGbp, totalUnitsInput, unitPriceInput]);

  const estimatedValueIze = React.useMemo(
    () => (estimatedValue > 0 ? toIze(estimatedValue, 'GBP', fxRates) : 0),
    [estimatedValue, fxRates]
  );

  const unitPriceStablePreview = React.useMemo(() => {
    const unitPriceGBP = fromDisplayToGbp(Number(unitPriceInput));
    if (!Number.isFinite(unitPriceGBP) || unitPriceGBP <= 0) return 0;
    return toIze(unitPriceGBP, 'GBP', fxRates);
  }, [fromDisplayToGbp, fxRates, unitPriceInput]);

  const previewImage = selectedListing
    ? getListingCoverUri(selectedListing.images, selectedListing.imageUrl ?? '')
    : '';

  const canProceedToConfigure = !!selectedListing && canIssue;
  const canProceedToReview = !!selectedListing
    && Number(totalUnitsInput) >= 1
    && Number(totalUnitsInput) <= maxIssuanceUnits
    && Number(unitPriceInput) > 0
    && canIssue;

  const handleNext = () => {
    if (stage === 'select' && canProceedToConfigure) {
      haptic.medium();
      setStage('configure');
    } else if (stage === 'configure' && canProceedToReview) {
      haptic.medium();
      setStage('review');
    }
  };

  const handleBack = () => {
    if (stage === 'configure') {
      setStage('select');
    } else if (stage === 'review') {
      setStage('configure');
    } else if (stage === 'recourse') {
      // Don't go back to review — the asset is already created.
      // Going back would create a duplicate. Confirm before navigating
      // out: the asset stays unsigned (and untradeable) until the
      // issuer returns to sign it.
      setLeaveConfirmVisible(true);
    } else {
      navigation.goBack();
    }
  };

  const stageTitles: Record<Stage, string> = {
    select: t('create.stages.select'),
    configure: t('create.stages.configure'),
    review: t('create.stages.review'),
    recourse: t('create.stages.recourse'),
  };

  const renderListingCard = ({ item }: { item: ListingApiItem }) => {
    const selected = item.id === selectedListingId;
    return (
      <AnimatedPressable
        style={[
          styles.listingCard,
          { backgroundColor: colors.surface, borderColor: selected ? colors.brand : colors.border },
        ]}
        onPress={() => { haptic.selection(); setSelectedListingId(item.id); }}
        scaleValue={0.97}
        accessibilityRole="button"
        accessibilityLabel={t('create.a11y.selectListingItem', { title: item.title })}
        accessibilityState={{ selected }}
      >
        <CachedImage
          uri={getListingCoverUri(item.images, item.imageUrl ?? '')}
          style={styles.listingImage}
          containerStyle={styles.listingImageContainer}
          contentFit="cover"
        />
        <View style={styles.listingMeta}>
          <Text style={[styles.listingTitle, { color: colors.textPrimary }]} numberOfLines={1}>{item.title}</Text>
          <Text style={[styles.listingPrice, { color: colors.textSecondary }]}>
            {formatFromFiat(item.priceGbp, 'GBP', { displayMode: 'fiat' })}
          </Text>
        </View>
        {selected && (
          <View style={[styles.selectedTick, { backgroundColor: colors.brand }]}>
            <AppIcon name="checkmark" size={IconSize.micro} color="background" accessible={false} />
          </View>
        )}
      </AnimatedPressable>
    );
  };

  // ── Loading state ──
  if (isLoadingListings) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('create.header.title')}
            subtitle={t('create.header.subtitle')}
            onBack={handleBack}
          />
        }
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      >
        <CoOwnCreateStudioSkeleton />
      </FlagshipScreen>
    );
  }

  // ── Listings fetch failed (unavailable) ──
  if (listingsError && issuerListings.length === 0) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('create.header.title')}
            subtitle={t('create.header.subtitle')}
            onBack={handleBack}
          />
        }
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      >
        <CoOwnStateCanvas
          variant="error"
          title={t('create.errorState.title')}
          subtitle={t('create.errorState.subtitle')}
          actionLabel={t('create.errorState.action')}
          onAction={() => { haptics.tap(); loadListings(); }}
        />
      </FlagshipScreen>
    );
  }

  // ── Empty state (no listings) ──
  if (issuerListings.length === 0) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title={t('create.header.title')}
            subtitle={t('create.header.subtitle')}
            onBack={handleBack}
          />
        }
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      >
        <CoOwnStateCanvas
          variant="empty"
          title={issuerId ? t('create.emptyState.noListings.title') : t('create.emptyState.signIn.title')}
          subtitle={issuerId
            ? t('create.emptyState.noListings.subtitle')
            : t('create.emptyState.signIn.subtitle')
          }
          actionLabel={issuerId ? t('create.emptyState.noListings.action') : t('create.emptyState.signIn.action')}
          onAction={() => {
            haptics.tap();
            if (issuerId) navigation.navigate('Sell');
            else navigation.goBack();
          }}
          emptyGraphicVariant="box"
        />
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={stageTitles[stage]}
          subtitle={t('create.header.title')}
          onBack={handleBack}
        />
      }
      scrollEnabled={false}
      keyboardAvoiding
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: scrollBottomPadding }]} showsVerticalScrollIndicator={false}>
        {/* ── Stage 1: Select listing ── */}
        {stage === 'select' && (
          <Reanimated.View entering={reducedMotion ? undefined : FadeIn.duration(Motion.transitions.mediaLoad.duration)}>
            <CoOwnIssueStudioStep
              stepNumber={1}
              totalSteps={4}
              title={t('create.steps.select.title')}
              description={t('create.steps.select.description')}
            >
              {/* ── WS2: KYC gate ──
                  Issuers must have 'id' or 'seller' tier verification to
                  issue. Show a blocking notice before the listing selector
                  so the user doesn't fill the form only to hit a 403.
                  Verification fetch failure is shown as "unavailable" with
                  retry — not silently downgraded to email tier. */}
              {issuerTier === 'unavailable' && (
                <View style={[styles.kycGateCard, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
                  <AppIcon name="cloud-offline-outline" size={IconSize.md} color="warningText" accessible={false} />
                  <View style={styles.kycGateBody}>
                    <Text style={[styles.kycGateTitle, { color: colors.textPrimary }]}>
                      {t('create.kyc.unavailable.title')}
                    </Text>
                    <Text style={[styles.kycGateText, { color: colors.textSecondary }]}>
                      {t('create.kyc.unavailable.text')}
                    </Text>
                    <Pressable
                      style={[styles.kycRetryBtn, { borderColor: colors.border }]}
                      onPress={() => { haptics.tap(); loadVerification(); }}
                      accessibilityRole="button"
                      accessibilityLabel={t('create.a11y.retryVerification')}
                    >
                      <Text style={[styles.kycRetryText, { color: colors.textPrimary }]}>
                        {t('create.kyc.unavailable.retry')}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              )}
              {issuerTier !== 'loading' && issuerTier !== 'unavailable' && !canIssue && (
                <View style={[styles.kycGateCard, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
                  <AppIcon name="lock-closed-outline" size={IconSize.md} color="warningText" accessible={false} />
                  <View style={styles.kycGateBody}>
                    <Text style={[styles.kycGateTitle, { color: colors.textPrimary }]}>
                      {t('create.kyc.required.title')}
                    </Text>
                    <Text style={[styles.kycGateText, { color: colors.textSecondary }]}>
                      {t('create.kyc.required.text')}
                    </Text>
                  </View>
                </View>
              )}
              {/* FlashList v2 measures actual item heights — no estimatedItemSize needed. */}
              <FlashList
                data={issuerListings}
                horizontal
                keyExtractor={(item) => item.id}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.listingListContent}
                renderItem={renderListingCard}
              />

              {selectedListing && (
                <View style={[styles.previewCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <CachedImage uri={previewImage} style={styles.previewImage} containerStyle={styles.previewImageContainer} contentFit="cover" />
                  <View style={styles.previewMeta}>
                    <Text style={[styles.previewTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                      {selectedListing.title}
                    </Text>
                    <Text style={[styles.previewPrice, { color: colors.textSecondary }]}>
                      {formatFromFiat(selectedListing.priceGbp, 'GBP', { displayMode: 'fiat' })}
                    </Text>
                  </View>
                </View>
              )}
            </CoOwnIssueStudioStep>
          </Reanimated.View>
        )}

        {/* ── Stage 2: Configure units and price ── */}
        {stage === 'configure' && (
          <Reanimated.View entering={reducedMotion ? undefined : FadeIn.duration(Motion.transitions.mediaLoad.duration)}>
            <CoOwnIssueStudioStep
              stepNumber={2}
              totalSteps={4}
              title={t('create.steps.configure.title')}
              description={t('create.steps.configure.description')}
            >
              {/* Selected listing context */}
              <View style={[styles.contextCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <CachedImage uri={previewImage} style={styles.contextImage} contentFit="cover" />
                <View style={styles.contextInfo}>
                  <Text style={[styles.contextTitle, { color: colors.textPrimary }]} numberOfLines={1}>{selectedListing?.title}</Text>
                  <Text style={[styles.contextPrice, { color: colors.textSecondary }]}>
                    {selectedListing ? formatFromFiat(selectedListing.priceGbp, 'GBP', { displayMode: 'fiat' }) : '—'}
                  </Text>
                </View>
              </View>

              {/* Total units */}
              <View style={styles.formCard}>
                <View style={styles.formLabelRow}>
                  <Text style={[styles.formLabel, { color: colors.textMuted }]}>{t('create.form.totalUnits')}</Text>
                  <Text style={[styles.formHint, { color: colors.textMuted }]}>{t('create.form.maxUnits', { max: maxIssuanceUnits })}</Text>
                </View>
                <AppInput
                  value={totalUnitsInput}
                  onChangeText={handleTotalUnitsChange}
                  keyboardType="number-pad"
                  placeholder="1"
                  suffix={t('create.form.unitsSuffix')}
                  accessibilityLabel={t('create.a11y.totalUnits')}
                />
                <View style={styles.unitPresets}>
                  {[5, 10, 20].map((preset) => (
                    <AnimatedPressable
                      key={preset}
                      style={[styles.unitPreset, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
                      onPress={() => { haptic.selection(); setTotalUnitsInput(String(preset)); }}
                      accessibilityRole="button"
                      accessibilityLabel={t('create.a11y.setUnits', { count: preset })}
                      scaleValue={0.97}
                      hapticFeedback="light"
                    >
                      <Text style={[styles.unitPresetText, { color: colors.textSecondary }]}>{preset}</Text>
                    </AnimatedPressable>
                  ))}
                </View>
              </View>

              {/* Unit price — display-denominated; converts display→GBP at
                  issuance (fromDisplayToGbp). The shared money field carries
                  the reader's currency glyph inside (DEP-048). */}
              <View style={styles.formCard}>
                <Text style={[styles.formLabel, { color: colors.textMuted }]}>{t('create.form.unitPrice', { currency: currencyCode })}</Text>
                <PriceInput
                  variant="field"
                  value={unitPriceInput}
                  onChangeText={(value) => setUnitPriceInput(sanitizeDecimalInput(value))}
                  placeholder="0.00"
                  accessibilityLabel={t('create.a11y.unitPrice')}
                />
              </View>

              {/* ── Legal & custody (WS1) ──
                  Equity-market pattern: the legal wrapper and custody
                  arrangement must be disclosed before issuance. The
                  legal vehicle type is required; other fields are
                  optional but shown so the issuer can substantiate
                  trust signals on the asset detail screen. */}
              <View style={styles.formCard}>
                <Text style={[styles.formLabel, { color: colors.textMuted }]}>{t('create.form.legalVehicle')}</Text>
                <Text style={[styles.formHint, { color: colors.textMuted, marginBottom: Space.sm }]}>
                  {t('create.form.legalVehicleHint')}
                </Text>
                <View style={styles.vehicleTypeRow}>
                  {(['spv', 'llc', 'trust', 'series_llc', 'none'] as const).map((vt) => (
                    <AnimatedPressable
                      key={vt}
                      style={[
                        styles.vehicleTypeChip,
                        {
                          backgroundColor: legalVehicleType === vt ? colors.surfaceAlt : 'transparent',
                          borderColor: legalVehicleType === vt ? colors.border : colors.borderSubtle,
                        },
                      ]}
                      onPress={() => { haptic.selection(); setLegalVehicleType(vt); }}
                      accessibilityRole="button"
                      accessibilityLabel={t('create.a11y.legalVehicle', { type: t(`create.vehicle.${vt}`) })}
                      scaleValue={0.97}
                      hapticFeedback="light"
                    >
                      <Text style={[styles.vehicleTypeText, { color: legalVehicleType === vt ? colors.textPrimary : colors.textSecondary }]}>
                        {t(`create.vehicle.${vt}`)}
                      </Text>
                    </AnimatedPressable>
                  ))}
                </View>
                {legalVehicleType !== 'none' && (
                  <>
                    <AppInput
                      value={legalVehicleName}
                      onChangeText={setLegalVehicleName}
                      placeholder={t('create.placeholder.vehicleName')}
                      accessibilityLabel={t('create.a11y.vehicleName')}
                    />
                    <AppInput
                      value={legalVehicleJurisdiction}
                      onChangeText={setLegalVehicleJurisdiction}
                      placeholder={t('create.placeholder.vehicleJurisdiction')}
                      accessibilityLabel={t('create.a11y.vehicleJurisdiction')}
                    />
                  </>
                )}
              </View>

              <View style={styles.formCard}>
                <Text style={[styles.formLabel, { color: colors.textMuted }]}>{t('create.form.custodian')}</Text>
                <AppInput
                  value={custodianName}
                  onChangeText={setCustodianName}
                  placeholder={t('create.placeholder.custodianName')}
                  accessibilityLabel={t('create.a11y.custodianName')}
                />
                <AppInput
                  value={custodianLocation}
                  onChangeText={setCustodianLocation}
                  placeholder={t('create.placeholder.custodianLocation')}
                  accessibilityLabel={t('create.a11y.custodianLocation')}
                />
                <View style={styles.insuranceRow}>
                  <AnimatedPressable
                    style={[styles.insuranceToggle, { borderColor: custodyInsured ? colors.brand : colors.border }]}
                    onPress={() => { haptic.selection(); setCustodyInsured((v) => !v); }}
                    accessibilityRole="switch"
                    accessibilityLabel={t('create.a11y.toggleCustodyInsurance')}
                    accessibilityState={{ checked: custodyInsured }}
                    scaleValue={0.97}
                    hapticFeedback="light"
                  >
                    <AppIcon
                      name={custodyInsured ? 'checkmark-circle' : 'ellipse-outline'}
                      size={IconSize.compact}
                      color={custodyInsured ? 'brand' : 'textMuted'}
                      accessible={false}
                    />
                    <Text style={[styles.insuranceToggleText, { color: custodyInsured ? colors.textPrimary : colors.textSecondary }]}>
                      {t('create.form.insured')}
                    </Text>
                  </AnimatedPressable>
                </View>
                {custodyInsured && (
                  <>
                    <AppInput value={custodyInsurer} onChangeText={setCustodyInsurer} placeholder={t('create.placeholder.insurerName')} accessibilityLabel={t('create.a11y.insurerName')} />
                    <AppInput value={custodyPolicyRef} onChangeText={setCustodyPolicyRef} placeholder={t('create.placeholder.policyRef')} accessibilityLabel={t('create.a11y.policyRef')} />
                    {/* GBP-denominated legal disclosure — persists as
                        `custodyCoverageGbp` verbatim. */}
                    <PriceInput variant="field" currencyCode="GBP" value={custodyCoverageInput} onChangeText={setCustodyCoverageInput} placeholder={t('create.placeholder.coverageGbp')} accessibilityLabel={t('create.a11y.coverageGbp')} />
                  </>
                )}
              </View>

              <View style={styles.formCard}>
                <Text style={[styles.formLabel, { color: colors.textMuted }]}>{t('create.form.authenticity')}</Text>
                <AppInput
                  value={authenticityMethod}
                  onChangeText={setAuthenticityMethod}
                  placeholder={t('create.placeholder.verificationMethod')}
                  accessibilityLabel={t('create.a11y.verificationMethod')}
                />
                <AppInput value={provenance} onChangeText={setProvenance} placeholder={t('create.placeholder.provenance')} accessibilityLabel={t('create.a11y.provenance')} multiline />
                  <AppInput value={issuerJurisdiction} onChangeText={setIssuerJurisdiction} placeholder={t('create.placeholder.issuerJurisdiction')} accessibilityLabel={t('create.a11y.issuerJurisdiction')} />
                <AppInput value={conditionGrade} onChangeText={setConditionGrade} placeholder={t('create.placeholder.conditionGrade')} accessibilityLabel={t('create.a11y.conditionGrade')} />
                {/* GBP-denominated — persists as `appraisalValueGbp` verbatim. */}
                <PriceInput variant="field" currencyCode="GBP" value={appraisalValueInput} onChangeText={setAppraisalValueInput} placeholder={t('create.placeholder.appraisalValueGbp')} accessibilityLabel={t('create.a11y.appraisalValue')} />
                <AppInput value={appraisalValuedAt} onChangeText={setAppraisalValuedAt} placeholder={t('create.placeholder.appraisalDate')} accessibilityLabel={t('create.a11y.appraisalDate')} />
                <AppInput value={appraisalValuer} onChangeText={setAppraisalValuer} placeholder={t('create.placeholder.appraiser')} accessibilityLabel={t('create.a11y.appraiser')} />
                <AnimatedPressable style={[styles.insuranceToggle, { borderColor: buyerProtection ? colors.brand : colors.border }]} onPress={() => setBuyerProtection((v) => !v)} accessibilityRole="switch" accessibilityLabel={t('create.a11y.toggleBuyerProtection')} accessibilityState={{ checked: buyerProtection }}>
                  <Text style={{ color: colors.textPrimary }}>{buyerProtection ? t('create.form.buyerProtectionOn') : t('create.form.buyerProtectionOff')}</Text>
                </AnimatedPressable>
                {buyerProtection && <AppInput value={buyerProtectionTermsUrl} onChangeText={setBuyerProtectionTermsUrl} placeholder={t('create.placeholder.buyerProtectionUrl')} accessibilityLabel={t('create.a11y.buyerProtectionUrl')} />}
              </View>

              {/* Estimated value */}
              <View style={[styles.estimateCard, { borderTopColor: colors.border }]}>
                <Text style={[styles.formLabel, { color: colors.textMuted }]}>{t('create.form.estimatedValue')}</Text>
                <View style={styles.estimatedRow}>
                  <View>
                    <Text style={[styles.estimatedValue, { color: colors.textPrimary }]}>
                      {estimatedValue > 0 ? formatFromFiat(estimatedValue, 'GBP', { displayMode: 'fiat' }) : '—'}
                    </Text>
                    <Text style={[styles.estimatedSub, { color: colors.textMuted }]}>
                      {estimatedValueIze > 0 ? `${formatIzeAmount(estimatedValueIze)} ${t('create.form.stablecoinUnit')}` : ''}
                    </Text>
                  </View>
                  <View style={styles.stablePreview}>
                    <Text style={[styles.stableLabel, { color: colors.textMuted }]}>{t('create.form.stablePerUnit')}</Text>
                    <Text style={[styles.stableValue, { color: colors.textSecondary }]}>
                      {unitPriceStablePreview > 0 ? formatIzeAmount(unitPriceStablePreview) : '—'}
                    </Text>
                  </View>
                </View>
              </View>
            </CoOwnIssueStudioStep>
          </Reanimated.View>
        )}

        {/* ── Stage 3: Review and issue ── */}
        {stage === 'review' && (
          <Reanimated.View entering={reducedMotion ? undefined : FadeIn.duration(Motion.transitions.mediaLoad.duration)}>
            <CoOwnIssueStudioStep
              stepNumber={3}
              totalSteps={4}
              title={t('create.steps.review.title')}
              description={t('create.steps.review.description')}
            >
              {/* Asset preview */}
              <View style={[styles.reviewAssetCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <CachedImage uri={previewImage} style={styles.reviewAssetImage} contentFit="cover" />
                <View style={styles.reviewAssetInfo}>
                  <Text style={[styles.reviewAssetTitle, { color: colors.textPrimary }]} numberOfLines={2}>
                    {selectedListing?.title} {t('create.review.splitSuffix')}
                  </Text>
                  <Text style={[styles.reviewAssetSub, { color: colors.textSecondary }]}>{t('create.review.issuance')}</Text>
                </View>
              </View>

              {/* Summary */}
              <View style={[styles.summaryCard, { borderTopColor: colors.border }]}>
                <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>{t('create.review.summary')}</Text>
                <View style={[styles.summaryRow, { borderColor: colors.border }]}>
                  <Text style={[styles.summaryKey, { color: colors.textSecondary }]}>{t('create.review.listing')}</Text>
                  <Text style={[styles.summaryValue, { color: colors.textPrimary }]} numberOfLines={1}>{selectedListing?.title}</Text>
                </View>
                <View style={[styles.summaryRow, { borderColor: colors.border }]}>
                  <Text style={[styles.summaryKey, { color: colors.textSecondary }]} numberOfLines={1}>{t('create.review.totalUnits')}</Text>
                  <Text style={[styles.summaryValue, { color: colors.textPrimary }]} numberOfLines={1}>{totalUnitsInput}</Text>
                </View>
                <View style={[styles.summaryRow, { borderColor: colors.border }]}>
                  <Text style={[styles.summaryKey, { color: colors.textSecondary }]} numberOfLines={1}>{t('create.review.unitPrice')}</Text>
                  <Text style={[styles.summaryValue, { color: colors.textPrimary }]} numberOfLines={1}>
                    {Number(unitPriceInput) > 0 ? `${unitPriceInput} ${currencyCode}` : '—'}
                  </Text>
                </View>
                <View style={[styles.summaryRow, { borderColor: colors.border }]}>
                  <Text style={[styles.summaryKey, { color: colors.textSecondary }]} numberOfLines={1}>{t('create.review.settlement')}</Text>
                  {/* Canonical settlement unit — the create payload sends
                      settlementMode: 'ONEZE', never TVUSD. */}
                  <Text style={[styles.summaryValue, { color: colors.textPrimary }]} numberOfLines={1}>1ZE</Text>
                </View>
                <View style={[styles.summaryRow, { borderColor: colors.border }]}>
                  <Text style={[styles.summaryKey, { color: colors.textSecondary }]} numberOfLines={1}>{t('create.review.legalVehicle')}</Text>
                  <Text style={[styles.summaryValue, { color: colors.textPrimary }]} numberOfLines={1}>
                    {t(`create.vehicle.${legalVehicleType}`)}
                    {legalVehicleType !== 'none' && legalVehicleName ? ` · ${legalVehicleName}` : ''}
                  </Text>
                </View>
                <View style={[styles.totalRow, { borderColor: colors.border }]}>
                  <Text style={[styles.totalKey, { color: colors.textPrimary }]} numberOfLines={1}>{t('create.review.totalValue')}</Text>
                  <Text style={[styles.totalValue, { color: colors.textPrimary }]} numberOfLines={1}>
                    {estimatedValue > 0 ? formatFromFiat(estimatedValue, 'GBP', { displayMode: 'fiat' }) : '—'}
                  </Text>
                </View>
              </View>

              {/* Risk disclosure */}
              <CoOwnRiskDisclosure />
            </CoOwnIssueStudioStep>
          </Reanimated.View>
        )}

        {/* ── Stage 4: Recourse agreement — seller signs personal liability ── */}
        {stage === 'recourse' && (
          <Reanimated.View entering={reducedMotion ? undefined : FadeIn.duration(Motion.transitions.mediaLoad.duration)}>
            <CoOwnIssueStudioStep
              stepNumber={4}
              totalSteps={4}
              title={t('create.steps.recourse.title')}
              description={t('create.steps.recourse.description')}
            >
              {/* Liability summary */}
              <View style={[styles.recourseSummaryCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <View style={styles.recourseLiabilityRow}>
                  <AppIcon name="checkmark-done" size={IconSize.md} color="brand" accessible={false} />
                  <View style={styles.recourseLiabilityBody}>
                    <Text style={[styles.recourseLiabilityLabel, { color: colors.textMuted }]}>
                      {t('create.recourse.personalLiability')}
                    </Text>
                    <Text style={[styles.recourseLiabilityValue, { color: colors.textPrimary }]}>
                      {estimatedValue > 0
                        ? formatFromFiat(estimatedValue, 'GBP', { displayMode: 'fiat' })
                        : '—'}
                    </Text>
                  </View>
                </View>
                <View style={styles.recourseLiabilityBullets}>
                  <Text style={[styles.recourseBulletText, { color: colors.textSecondary }]}>
                    {'\u2022'} {t('create.recourse.bullet1')}
                  </Text>
                  <Text style={[styles.recourseBulletText, { color: colors.textSecondary }]}>
                    {'\u2022'} {t('create.recourse.bullet2')}
                  </Text>
                  <Text style={[styles.recourseBulletText, { color: colors.textSecondary }]}>
                    {'\u2022'} {t('create.recourse.bullet3')}
                  </Text>
                  <Text style={[styles.recourseBulletText, { color: colors.textSecondary }]}>
                    {'\u2192'} {t('create.recourse.bullet4')}
                  </Text>
                </View>
              </View>

              {/* Obligations list */}
              <View style={styles.recourseObligationsList}>
                <Text style={[styles.recourseObligationsTitle, { color: colors.textSecondary }]}>
                  {t('create.recourse.obligationsTitle')}
                </Text>
                {([
                  { icon: 'lock-closed-outline', text: t('create.recourse.obligation1') },
                  { icon: 'search-outline', text: t('create.recourse.obligation2') },
                  { icon: 'hand-right-outline', text: t('create.recourse.obligation3') },
                  { icon: 'cash-outline', text: t('create.recourse.obligation4') },
                ] as Array<{ icon: IoniconsGlyphName; text: string }>).map((ob, i) => (
                  <View key={i} style={[styles.recourseObligationRow, i < 3 && { borderBottomColor: colors.borderSubtle }]}>
                    <AppIcon name={ob.icon} size={IconSize.sm} color="textMuted" accessible={false} />
                    <Text style={[styles.recourseObligationText, { color: colors.textSecondary }]}>
                      {ob.text}
                    </Text>
                  </View>
                ))}
              </View>

              {/* Acceptance checkbox */}
              <Pressable
                style={({ pressed }) => [
                  styles.recourseAcceptRow,
                  { borderColor: recourseAccepted ? colors.brand : colors.border },
                  pressed && { opacity: 0.7 },
                ]}
                onPress={() => { haptic.selection(); setRecourseAccepted(!recourseAccepted); }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: recourseAccepted }}
                accessibilityLabel={t('create.a11y.acceptLiability')}
              >
                <View style={[
                  styles.recourseCheckbox,
                  {
                    backgroundColor: recourseAccepted ? colors.brand : 'transparent',
                    borderColor: recourseAccepted ? colors.brand : colors.border,
                  },
                ]}>
                  {recourseAccepted && (
                    <AppIcon name="checkmark" size={IconSize.xs} color="background" accessible={false} />
                  )}
                </View>
                <Text style={[styles.recourseAcceptText, { color: colors.textPrimary }]}>
                  {t('create.recourse.acceptText')}
                </Text>
              </Pressable>
            </CoOwnIssueStudioStep>
          </Reanimated.View>
        )}
      </ScrollView>

      {/* Sticky action dock */}
      <CoOwnStickyActionDock>
        {stage === 'review' ? (
          <AppButton
            title={isSubmitting ? t('create.actions.issuing') : t('create.actions.issue')}
            icon={<AppIcon name="speedometer-outline" size={IconSize.sm} color="background" accessible={false} />}
            onPress={() => void issueCoOwn()}
            variant="primary"
            size="lg"
            disabled={isSubmitting}
            hapticFeedback="heavy"
            accessibilityLabel={t('create.a11y.issue')}
            style={{ flex: 1 }}
          />
        ) : stage === 'recourse' ? (
          <AppButton
            title={isSubmitting ? t('create.actions.signing') : t('create.actions.signFinish')}
            icon={<AppIcon name="checkmark-done" size={IconSize.sm} color="background" accessible={false} />}
            onPress={() => void signAndFinish()}
            variant="primary"
            size="lg"
            disabled={isSubmitting || !recourseAccepted}
            hapticFeedback="heavy"
            accessibilityLabel={t('create.a11y.signFinish')}
            style={{ flex: 1 }}
          />
        ) : (
          <AppButton
            title={t('create.actions.next')}
            icon={<AppIcon name="arrow-forward" size={IconSize.compact} color="background" accessible={false} />}
            onPress={handleNext}
            variant="primary"
            size="lg"
            disabled={stage === 'select' ? !canProceedToConfigure : !canProceedToReview}
            hapticFeedback="medium"
            accessibilityLabel={t('create.a11y.nextStep')}
            style={{ flex: 1 }}
          />
        )}
      </CoOwnStickyActionDock>

      {/* Unsigned-asset guard — leaving the recourse stage strands the
          created asset; confirm so the issuer knows it can be signed later. */}
      <ConfirmationSheet
        visible={leaveConfirmVisible}
        onDismiss={() => setLeaveConfirmVisible(false)}
        title={t('create.leaveConfirm.title')}
        message={t('create.leaveConfirm.message')}
        confirmLabel={t('create.leaveConfirm.confirm')}
        cancelLabel={t('create.leaveConfirm.cancel')}
        onConfirm={() => {
          setLeaveConfirmVisible(false);
          navigation.goBack();
        }}
      />
    </FlagshipScreen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
  },
  listingListContent: {
    gap: Space.md,
    paddingRight: Space.md,
  },
  listingCard: {
    width: Space.xl * 5,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.sm,
    gap: Space.xs,
    position: 'relative',
  },
  listingImageContainer: {
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  listingImage: {
    width: '100%',
    height: Space.xxl * 2 + Space.lg,
  },
  listingMeta: {
    gap: Space.xs,
  },
  listingTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  listingPrice: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  selectedTick: {
    position: 'absolute',
    top: Space.xs,
    right: Space.xs,
    width: Space.mdLg,
    height: Space.mdLg,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
    marginTop: Space.lg,
  },
  previewImageContainer: {
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  previewImage: {
    width: Space.xl + Space.lg,
    height: Space.xl + Space.lg,
  },
  previewMeta: {
    flex: 1,
    gap: Space.xs,
  },
  previewTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  previewPrice: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  contextCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
  },
  contextImage: {
    width: Space.xl + Space.lg,
    height: Space.xl + Space.lg,
    borderRadius: Radius.md,
  },
  contextInfo: {
    flex: 1,
    gap: Space.xs,
  },
  contextTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  contextPrice: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  formCard: {
    paddingVertical: Space.md,
    gap: Space.sm,
  },
  formLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  formLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.wide + 0.08,
    textTransform: 'uppercase',
  },
  formHint: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  unitPresets: {
    flexDirection: 'row',
    gap: Space.sm,
  },
  unitPreset: {
    flex: 1,
    paddingVertical: Space.sm,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
  },
  unitPresetText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
  vehicleTypeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.xs,
    marginBottom: Space.sm,
  },
  vehicleTypeChip: {
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
  },
  vehicleTypeText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
  kycGateCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    padding: Space.md,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: Space.md,
  },
  kycGateBody: {
    flex: 1,
    gap: Space.xs,
  },
  kycGateTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
  kycGateText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
  },
  kycRetryBtn: {
    alignSelf: 'flex-start',
    paddingVertical: Space.xs,
    paddingHorizontal: Space.md,
    borderRadius: Radius.sm,
    borderWidth: Stroke.standard,
    marginTop: Space.xs,
  },
  kycRetryText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  insuranceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm,
  },
  insuranceToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.xs,
    paddingHorizontal: Space.sm,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  insuranceToggleText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
  estimateCard: {
    paddingVertical: Space.md,
    gap: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  estimatedRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  estimatedValue: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
  },
  estimatedSub: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.xxs,
  },
  stablePreview: {
    alignItems: 'flex-end',
    gap: Space.xs,
  },
  stableLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  stableValue: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  reviewAssetCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
  },
  reviewAssetImage: {
    width: Space.xl * 2,
    height: Space.xl * 2,
    borderRadius: Radius.md,
  },
  reviewAssetInfo: {
    flex: 1,
    gap: Space.xs,
  },
  reviewAssetTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  reviewAssetSub: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  summaryCard: {
    paddingVertical: Space.md,
    gap: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  summaryLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.wide + 0.18,
    textTransform: 'uppercase',
    marginBottom: Space.sm,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Space.md,
  },
  summaryKey: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    flexShrink: 0,
  },
  summaryValue: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    flex: 1,
    minWidth: 0,
    textAlign: 'right',
    marginLeft: Space.md,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: Space.md,
    marginTop: Space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Space.md,
  },
  totalKey: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    flexShrink: 1,
    minWidth: 0,
  },
  totalValue: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    flexShrink: 0,
  },
  // ── Recourse agreement stage ──
  recourseSummaryCard: {
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
    gap: Space.sm,
  },
  recourseLiabilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  recourseLiabilityBody: {
    flex: 1,
    gap: Space.xxs,
  },
  recourseLiabilityLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.wide + 0.08,
    textTransform: 'uppercase',
  },
  recourseLiabilityValue: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
  },
  recourseLiabilityBullets: {
    gap: Space.xs,
  },
  recourseBulletText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    lineHeight: TypographyV2.body.lineHeight,
  },
  recourseObligationsList: {
    gap: 0,
    marginTop: Space.md,
  },
  recourseObligationsTitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.wide + 0.18,
    textTransform: 'uppercase',
    marginBottom: Space.sm,
  },
  recourseObligationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  recourseObligationText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    lineHeight: TypographyV2.body.lineHeight - 1,
  },
  recourseAcceptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.md,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    marginTop: Space.md,
  },
  recourseCheckbox: {
    width: Control.icon,
    height: Control.icon,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard + Stroke.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recourseAcceptText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    lineHeight: TypographyV2.body.lineHeight - 1,
  },
});
