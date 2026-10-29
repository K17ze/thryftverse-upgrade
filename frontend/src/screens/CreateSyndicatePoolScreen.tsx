/**
 * CreateSyndicatePoolScreen — the pool creation wizard (web parity:
 * /co-own/pools/create). Step one picks the shared-ownership target from the
 * Co-Own market; step two sets the pool rules (name, member cap, units
 * target, per-member min/max, terms) against a live feasibility summary.
 * Success lands on the new pool's detail screen.
 *
 * The same honesty contract as the directory: when the syndicate routes 404
 * the service layer throws SyndicatesUnavailableError and the screen renders
 * the honest unavailable state rather than an error toast.
 */

import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import {
  createSyndicate,
  listCoOwnAssets,
  SyndicatesUnavailableError,
  SYNDICATE_LIMITS,
  type MarketCoOwnAsset,
} from '../services/marketApi';
import { parseApiError } from '../lib/apiClient';
import { sanitizeDecimalInput, sanitizeIntegerInput } from '../utils/currencyAuthoringFlows';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useToast } from '../context/ToastContext';
import { Radius, Space, Stroke, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AppIcon } from '../components/common/AppIcon';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { CachedImage } from '../components/CachedImage';
import { AppInput } from '../components/ui/AppInput';
import { FlagshipScreen, FlagshipHeader, FlagshipStickyFooter } from '../components/flagship';
import { CoOwnStateCanvas } from '../components/coown';
import { getCategoryFocalPoint } from '../utils/media';
import { haptics } from '../utils/haptics';

type NavT = NativeStackNavigationProp<RootStackParamList>;
type RouteT = RouteProp<RootStackParamList, 'CreateSyndicatePool'>;

const ASSET_PICKER_LIMIT = 60;

type Step = 'asset' | 'rules';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export default function CreateSyndicatePoolScreen() {
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteT>();
  const currentUser = useStore((state) => state.currentUser);
  const { colors } = useAppTheme();
  const { show } = useToast();
  const { formatFromFiat } = useFormattedPrice();

  const [step, setStep] = React.useState<Step>('asset');
  const [assets, setAssets] = React.useState<MarketCoOwnAsset[] | null>(null);
  const [assetsError, setAssetsError] = React.useState(false);
  const [assetsLoading, setAssetsLoading] = React.useState(true);
  const [assetId, setAssetId] = React.useState<string | null>(route.params?.assetId ?? null);

  const [name, setName] = React.useState('');
  const [memberCapRaw, setMemberCapRaw] = React.useState('6');
  const [unitsRaw, setUnitsRaw] = React.useState('10');
  const [minRaw, setMinRaw] = React.useState('100');
  const [maxRaw, setMaxRaw] = React.useState('1000');
  const [terms, setTerms] = React.useState('');
  const [errorsVisible, setErrorsVisible] = React.useState(false);
  const [isCreating, setIsCreating] = React.useState(false);
  const [isUnavailable, setIsUnavailable] = React.useState(false);
  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const loadAssets = React.useCallback(() => {
    setAssetsLoading(true);
    setAssetsError(false);
    listCoOwnAssets({ limit: ASSET_PICKER_LIMIT })
      .then((items) => {
        if (!mountedRef.current) return;
        setAssets(items);
      })
      .catch(() => {
        if (!mountedRef.current) return;
        setAssetsError(true);
      })
      .finally(() => {
        if (mountedRef.current) setAssetsLoading(false);
      });
  }, []);

  React.useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  const asset = React.useMemo(
    () => assets?.find((a) => a.id === assetId) ?? null,
    [assets, assetId],
  );

  const memberCap = Math.floor(Number(memberCapRaw));
  const unitsTarget = Math.floor(Number(unitsRaw));
  const minContribution = Number(minRaw);
  const maxContribution = Number(maxRaw);
  const targetTotal = asset && unitsTarget >= 1 ? unitsTarget * asset.unitPriceGbp : null;

  const formatGbp = React.useCallback(
    (valueGbp: number) => formatFromFiat(valueGbp, 'GBP', { displayMode: 'fiat', fiatFractionDigits: 2 }),
    [formatFromFiat],
  );

  /** Rule validation — every check a pool must pass before it exists
   * (mirrors the web create wizard). */
  const errors = React.useMemo(() => {
    const list: string[] = [];
    if (!name.trim()) list.push('Give the pool a name');
    if (
      !Number.isFinite(memberCap) ||
      memberCap < SYNDICATE_LIMITS.memberCapMin ||
      memberCap > SYNDICATE_LIMITS.memberCapMax
    ) {
      list.push(`Member cap must be ${SYNDICATE_LIMITS.memberCapMin}–${SYNDICATE_LIMITS.memberCapMax}`);
    }
    if (!Number.isFinite(unitsTarget) || unitsTarget < 1) {
      list.push('Units target must be at least 1');
    } else if (asset && unitsTarget > asset.totalUnits) {
      list.push(`Can't exceed the issue size (${asset.totalUnits} units)`);
    }
    if (!Number.isFinite(minContribution) || minContribution <= 0) {
      list.push('Minimum contribution must be above £0');
    }
    if (!Number.isFinite(maxContribution) || maxContribution <= 0) {
      list.push('Maximum contribution must be above £0');
    } else if (Number.isFinite(minContribution) && minContribution > maxContribution) {
      list.push("Minimum can't exceed the maximum");
    }
    if (
      asset &&
      Number.isFinite(unitsTarget) &&
      unitsTarget >= 1 &&
      Number.isFinite(memberCap) &&
      Number.isFinite(maxContribution) &&
      maxContribution > 0
    ) {
      const target = unitsTarget * asset.unitPriceGbp;
      const raiseable = memberCap * maxContribution;
      if (raiseable < target) {
        list.push(
          `${memberCap} members × ${formatGbp(maxContribution)} raises at most ${formatGbp(raiseable)} — below the ${formatGbp(target)} target`,
        );
      }
    }
    return list;
  }, [name, memberCap, unitsTarget, minContribution, maxContribution, asset, formatGbp]);

  const canCreate = asset != null && errors.length === 0;

  const handleClose = React.useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    navigation.navigate('SyndicatePools');
  }, [navigation]);

  const handleCreate = React.useCallback(async () => {
    if (!canCreate) {
      setErrorsVisible(true);
      return;
    }
    if (!currentUser?.id) {
      navigation.navigate('AuthLanding');
      return;
    }
    if (!asset || isCreating) return;
    setIsCreating(true);
    try {
      const created = await createSyndicate({
        name: name.trim(),
        assetId: asset.id,
        memberCap,
        unitsTarget,
        minContributionGbp: round2(minContribution),
        maxContributionGbp: round2(maxContribution),
        termsNote: terms.trim() ? terms.trim() : null,
      });
      haptics.success();
      show('Pool created — invite members to fund it', 'success');
      navigation.replace('SyndicatePoolDetail', { syndicateId: created.id });
    } catch (error) {
      if (error instanceof SyndicatesUnavailableError) {
        setIsUnavailable(true);
      } else {
        haptics.error();
        show(parseApiError(error, 'Could not create the pool').message, 'error');
      }
    } finally {
      if (mountedRef.current) setIsCreating(false);
    }
  }, [canCreate, currentUser, asset, isCreating, name, memberCap, unitsTarget, minContribution, maxContribution, terms, navigation, show]);

  const header = (
    <FlagshipHeader
      title="Start a pool"
      subtitle={step === 'asset' ? 'Pick the asset your pool will buy' : 'Set the pool rules'}
      onClose={handleClose}
      variant="modal"
    />
  );

  if (isUnavailable) {
    return (
      <FlagshipScreen header={header} scrollEnabled={false} contentStyle={styles.canvasContent}>
        <View style={styles.canvasWrap}>
          <CoOwnStateCanvas
            variant="unavailable"
            title="Pools aren't available yet"
            subtitle="Group-buy pools ship once the backend connection lands."
            actionLabel="Back to Co-Own"
            onAction={() => navigation.navigate('CoOwnHub')}
          />
        </View>
      </FlagshipScreen>
    );
  }

  // ── Step 1: pick the shared-ownership target ────────────────────────────
  if (step === 'asset') {
    return (
      <FlagshipScreen
        header={header}
        scrollEnabled
        contentStyle={styles.canvasContent}
        stickyFooter={
          <FlagshipStickyFooter
            actions={[
              {
                label: 'Continue',
                onPress: () => {
                  haptics.tap();
                  setStep('rules');
                },
                disabled: assetId == null,
                size: 'lg',
              },
            ]}
          />
        }
      >
        {assetsLoading ? (
          <View style={styles.statePad} accessibilityRole="progressbar" accessibilityLabel="Loading markets">
            <ActivityIndicator color={colors.textSecondary} />
          </View>
        ) : assetsError || assets == null ? (
          <CoOwnStateCanvas
            variant="error"
            title="Markets unavailable"
            subtitle="We couldn't load the Co-Own market. Check your connection and try again."
            actionLabel="Retry"
            onAction={loadAssets}
          />
        ) : assets.length === 0 ? (
          <CoOwnStateCanvas
            variant="empty"
            title="No assets to pool"
            subtitle="Co-Own assets appear here once issuers list them."
          />
        ) : (
          <View>
            {assets.map((a, index) => {
              const selected = a.id === assetId;
              return (
                <AnimatedPressable
                  key={a.id}
                  onPress={() => {
                    haptics.selection();
                    setAssetId(a.id);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${a.title}, ${formatGbp(a.unitPriceGbp)} per unit`}
                  scaleValue={0.98}
                  style={[
                    styles.assetRow,
                    index > 0 && { borderTopColor: colors.borderSubtle, borderTopWidth: Stroke.hairline },
                  ]}
                >
                  <CachedImage
                    uri={a.imageUrl ?? ''}
                    style={styles.assetThumb}
                    contentFit="cover"
                    focalPoint={getCategoryFocalPoint(a.category ?? a.title)}
                    downscaleWidth={112}
                    emptyIcon="cube-outline"
                  />
                  <View style={styles.assetBody}>
                    <Text style={[styles.assetTitle, { color: colors.textPrimary }]} numberOfLines={2}>
                      {a.title}
                    </Text>
                    <Text style={[styles.assetMeta, { color: colors.textMuted }]} numberOfLines={1}>
                      {formatGbp(a.unitPriceGbp)} / unit · {a.totalUnits} units
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.radio,
                      { borderColor: selected ? colors.brand : colors.border },
                      selected && { backgroundColor: colors.brand },
                    ]}
                  >
                    {selected ? <AppIcon concept="check" size="xs" color="textInverse" decorative /> : null}
                  </View>
                </AnimatedPressable>
              );
            })}
          </View>
        )}
      </FlagshipScreen>
    );
  }

  // ── Step 2: pool rules ──────────────────────────────────────────────────
  return (
    <FlagshipScreen
      header={header}
      scrollEnabled
      keyboardAvoiding
      contentStyle={styles.canvasContent}
      stickyFooter={
        <FlagshipStickyFooter
          actions={[
            {
              label: 'Create pool',
              onPress: () => void handleCreate(),
              // Stay tappable when invalid — handleCreate reveals the rule
              // list via setErrorsVisible so validation shows on press,
              // not only on blur.
              disabled: isCreating,
              loading: isCreating,
              size: 'lg',
            },
          ]}
        />
      }
    >
      {/* Selected target recap — compact, changeable. */}
      {asset ? (
        <View style={[styles.recapRow, { borderBottomColor: colors.borderSubtle }]}>
          <CachedImage
            uri={asset.imageUrl ?? ''}
            style={styles.assetThumb}
            contentFit="cover"
            focalPoint={getCategoryFocalPoint(asset.category ?? asset.title)}
            downscaleWidth={112}
            emptyIcon="cube-outline"
          />
          <View style={styles.assetBody}>
            <Text style={[styles.assetTitle, { color: colors.textPrimary }]} numberOfLines={2}>
              {asset.title}
            </Text>
            <Text style={[styles.assetMeta, { color: colors.textMuted }]} numberOfLines={1}>
              {formatGbp(asset.unitPriceGbp)} / unit
            </Text>
          </View>
          <AnimatedPressable
            onPress={() => {
              haptics.tap();
              setStep('asset');
            }}
            accessibilityRole="button"
            accessibilityLabel="Change target asset"
            style={styles.changeButton}
          >
            <Text style={[styles.changeText, { color: colors.textSecondary }]}>Change</Text>
          </AnimatedPressable>
        </View>
      ) : null}

      <View style={styles.fields}>
        <AppInput
          label="Pool name"
          value={name}
          onChangeText={setName}
          onBlur={() => setErrorsVisible(true)}
          placeholder="e.g. Birkin Circle"
          maxLength={SYNDICATE_LIMITS.nameMaxLength}
        />
        <View style={styles.fieldPair}>
          <View style={styles.fieldHalf}>
            <AppInput
              label="Member cap"
              value={memberCapRaw}
              onChangeText={(v) => setMemberCapRaw(sanitizeIntegerInput(v))}
              onBlur={() => setErrorsVisible(true)}
              keyboardType="number-pad"
              helperText={`${SYNDICATE_LIMITS.memberCapMin}–${SYNDICATE_LIMITS.memberCapMax} members`}
            />
          </View>
          <View style={styles.fieldHalf}>
            <AppInput
              label="Units target"
              value={unitsRaw}
              onChangeText={(v) => setUnitsRaw(sanitizeIntegerInput(v))}
              onBlur={() => setErrorsVisible(true)}
              keyboardType="number-pad"
              helperText={asset ? `Issue size ${asset.totalUnits} units` : undefined}
            />
          </View>
        </View>
        <View style={styles.fieldPair}>
          <View style={styles.fieldHalf}>
            <AppInput
              label="Min contribution"
              value={minRaw}
              onChangeText={(v) => setMinRaw(sanitizeDecimalInput(v))}
              onBlur={() => setErrorsVisible(true)}
              keyboardType="decimal-pad"
              helperText="Per member, in GBP"
            />
          </View>
          <View style={styles.fieldHalf}>
            <AppInput
              label="Max contribution"
              value={maxRaw}
              onChangeText={(v) => setMaxRaw(sanitizeDecimalInput(v))}
              onBlur={() => setErrorsVisible(true)}
              keyboardType="decimal-pad"
              helperText="Per member, cumulative"
            />
          </View>
        </View>
        <AppInput
          label="Terms note"
          value={terms}
          onChangeText={setTerms}
          onBlur={() => setErrorsVisible(true)}
          placeholder="e.g. Holding to spring 2027 resale window. Exits by member vote."
          maxLength={SYNDICATE_LIMITS.termsMaxLength}
          multiline
          helperText="Optional — shown to every member before they commit"
        />
      </View>

      {/* Live feasibility — what these rules would raise. */}
      {asset ? (
        <View style={[styles.feasibility, { borderTopColor: colors.borderSubtle }]}>
          <Text style={[styles.feasibilityLine, { color: colors.textSecondary }]}>
            {targetTotal != null ? (
              <>
                {'Pool target '}
                <Text style={[styles.feasibilityStrong, { color: colors.textPrimary }]}>{formatGbp(targetTotal)}</Text>
                {` — ${unitsTarget} units at ${formatGbp(asset.unitPriceGbp)}`}
              </>
            ) : (
              'Set a units target to see the pool total'
            )}
          </Text>
          {Number.isFinite(memberCap) && Number.isFinite(maxContribution) && maxContribution > 0 ? (
            <Text style={[styles.feasibilityMeta, { color: colors.textMuted }]}>
              Up to {formatGbp(memberCap * maxContribution)} raiseable across {memberCap} members
            </Text>
          ) : null}
          {errorsVisible && errors.length > 0 ? (
            <View style={styles.errorList} accessibilityRole="alert">
              {errors.map((e) => (
                <View key={e} style={styles.errorRow}>
                  <AppIcon name="alert-circle-outline" size="xs" color="dangerText" decorative />
                  <Text style={[styles.errorText, { color: colors.dangerText }]}>{e}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </FlagshipScreen>
  );
}

const styles = StyleSheet.create({
  canvasContent: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
  },
  canvasWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  statePad: {
    paddingVertical: Space.xxl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm + 2,
    paddingVertical: Space.sm + 2,
    minHeight: Control.row,
  },
  assetThumb: {
    width: 56,
    height: 56,
    borderRadius: Radius.md,
  },
  assetBody: {
    flex: 1,
    minWidth: 0,
    gap: Space.xs / 2,
  },
  assetTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  assetMeta: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: Radius.full,
    borderWidth: Stroke.emphasis,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm + 2,
    paddingBottom: Space.md,
    borderBottomWidth: Stroke.hairline,
  },
  changeButton: {
    minHeight: Control.row,
    justifyContent: 'center',
    paddingLeft: Space.md,
  },
  changeText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  fields: {
    paddingTop: Space.md,
    gap: Space.md,
  },
  fieldPair: {
    flexDirection: 'row',
    gap: Space.sm,
  },
  fieldHalf: {
    flex: 1,
    minWidth: 0,
  },
  feasibility: {
    borderTopWidth: Stroke.hairline,
    marginTop: Space.lg,
    paddingTop: Space.md,
    gap: Space.xs,
  },
  feasibilityLine: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  feasibilityStrong: {
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  feasibilityMeta: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  errorList: {
    paddingTop: Space.xs,
    gap: Space.xs,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xs + 2,
  },
  errorText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
});
