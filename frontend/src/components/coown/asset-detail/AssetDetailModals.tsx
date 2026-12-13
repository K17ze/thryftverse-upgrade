import React from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, Linking } from 'react-native';
import { useAppTheme } from '../../../theme/ThemeContext';
import { IconSize } from '../../../theme/iconTokens';
import { AppIcon } from '../../common/AppIcon';
import { Space, PressScale, Control, HitSlop } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { BottomSheet } from '../../BottomSheet';
import { FullscreenMediaViewer } from '../../product';
import { SaveToCollectionModal } from '../../ui/SaveToCollectionModal';
import { ShareSheet } from '../../ShareSheet';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import {
  CoOwnFirstTradeGuide,
  CoOwnRightsSheet,
  CoOwnRiskDisclosure,
  CoOwnSupplySheet,
  CoOwnOverflowSheet,
  CoOwnPriceAlertForm,
  CoOwnAssetDossier,
  type CoOwnRightsRow,
} from '..';
import { CoOwnAssetProspectus } from '../CoOwnAssetProspectus';
import { formatCoOwnGbp } from '../../../utils/currency';
import { formatContractRatePercent, formatTableRatePercent } from '../assetFeeDisclosure';
import type { MarketCoOwnAsset } from '../../../services/marketApi';

export interface AssetDetailModalsProps {
  asset: MarketCoOwnAsset;
  images: string[];
  fullscreenIndex: number;
  onActiveFullscreenIndexChange: (index: number) => void;
  fullscreenVisible: boolean;
  guideVisible: boolean;
  /** Full pending trade draft preserved through the education guide. */
  pendingTradeSide: { side: 'buy' | 'sell'; limitPrice?: number } | null;
  rightsSheetVisible: boolean;
  riskDisclosureVisible: boolean;
  supplySheetVisible: boolean;
  overflowVisible: boolean;
  dossierSheetVisible: boolean;
  /** Wave A: prospectus sheet — issuer/vehicle/economics/fees/
   *  conflicts/key risks/documents. */
  prospectusSheetVisible: boolean;
  priceAlertVisible: boolean;
  alertTargetPrice: string;
  alertCondition: 'above' | 'below';
  alertSubmitting: boolean;
  /** U52: Denomination currency code. */
  alertDenomination?: string;
  /** U52: Trigger basis for the price alert. */
  alertTriggerBasis?: 'last_trade' | 'reference';
  /** U52: Current observed price in GBP major units. */
  alertCurrentPriceGbp?: number | null;
  yourUnits: number | null;
  totalUnits: number;
  availableUnits: number;
  allocatedPct: number;
  viewerPct: number | null;
  feePct: string;
  rightsRows: CoOwnRightsRow[];
  isWatched: boolean;
  social: {
    collectionModalVisible: boolean;
    closeCollectionPicker: () => void;
    shareVisible: boolean;
    closeShare: () => void;
    isLiked: boolean;
    openShare: () => void;
  };
  onCloseSheet: (sheet: 'fullscreen' | 'guide' | 'rights' | 'riskDisclosure' | 'supply' | 'overflow' | 'dossier' | 'prospectus') => void;
  onClearPendingTradeSide: () => void;
  onGuideComplete: () => void;
  onGuideContinueToTrade: () => void;
  onToggleFav: () => void;
  onToggleWatch: (assetId: string) => void;
  onClosePriceAlert: () => void;
  onAlertTargetPriceChange: (val: string) => void;
  onAlertConditionChange: (val: 'above' | 'below') => void;
  onCreatePriceAlert: () => void;
  onNavigateOrderHistory: () => void;
  onNavigatePriceAlerts: () => void;
  onNavigateIssue: () => void;
  /** Pillar 2: Opens the full due diligence screen (separate from
   *  issue reporting). The dossier sheet's "Full due diligence" link
   *  uses this — not onNavigateIssue. */
  onOpenDiligence: () => void;
  /** Pillar 2: Opens the risk disclosure sheet from the dossier sheet. */
  onOpenRiskDisclosure: () => void;
  /** Wave A: Opens the asset prospectus sheet (from the dossier sheet
   *  and the Overview "Ownership rights & prospectus" row). */
  onOpenProspectus?: () => void;
  /** Wave A: Whether the viewer has acknowledged the risk disclosure.
   *  Forwarded to CoOwnRiskDisclosure when onAcknowledgeRisk is set. */
  riskAcknowledged?: boolean;
  /** While the consent POST is in flight — disables the acknowledge
   *  control so a double-tap can't submit twice. */
  riskAcknowledging?: boolean;
  /** Wave A: Marks the risk disclosure as acknowledged. */
  onAcknowledgeRisk?: () => void;
}

export const AssetDetailModals = React.memo(function AssetDetailModals({
  asset,
  images,
  fullscreenIndex,
  onActiveFullscreenIndexChange,
  fullscreenVisible,
  guideVisible,
  pendingTradeSide,
  rightsSheetVisible,
  riskDisclosureVisible,
  supplySheetVisible,
  overflowVisible,
  dossierSheetVisible,
  prospectusSheetVisible,
  priceAlertVisible,
  alertTargetPrice,
  alertCondition,
  alertSubmitting,
  alertDenomination = 'GBP',
  alertTriggerBasis = 'last_trade',
  alertCurrentPriceGbp = null,
  yourUnits,
  totalUnits,
  availableUnits,
  allocatedPct,
  viewerPct,
  feePct,
  rightsRows,
  isWatched,
  social,
  onCloseSheet,
  onClearPendingTradeSide,
  onGuideComplete,
  onGuideContinueToTrade,
  onToggleFav,
  onToggleWatch,
  onClosePriceAlert,
  onAlertTargetPriceChange,
  onAlertConditionChange,
  onCreatePriceAlert,
  onNavigateOrderHistory,
  onNavigatePriceAlerts,
  onNavigateIssue,
  onOpenDiligence,
  onOpenRiskDisclosure,
  onOpenProspectus,
  riskAcknowledged,
  riskAcknowledging,
  onAcknowledgeRisk,
}: AssetDetailModalsProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');

  return (
    <>
      {/* Save to collection + share */}
      <SaveToCollectionModal
        visible={social.collectionModalVisible}
        itemId={asset.listingId}
        itemPreview={{ title: asset.title, imageUri: images[0] }}
        onClose={social.closeCollectionPicker}
      />
      <ShareSheet
        visible={social.shareVisible}
        onDismiss={social.closeShare}
        url={`https://thryftverse.com/asset/${asset.id}`}
        title={asset.title}
      />

      {/* Fullscreen media viewer */}
      <FullscreenMediaViewer
        images={images}
        initialIndex={fullscreenIndex}
        visible={fullscreenVisible}
        onActiveIndexChange={onActiveFullscreenIndexChange}
        onClose={() => onCloseSheet('fullscreen')}
      />

      {/* First-trade guided education */}
      <CoOwnFirstTradeGuide
        visible={guideVisible}
        onClose={() => {
          onCloseSheet('guide');
          onClearPendingTradeSide();
        }}
        onComplete={onGuideComplete}
        onContinueToTrade={pendingTradeSide ? onGuideContinueToTrade : undefined}
      />

      {/* Rights & risks sheet — 13-row modal */}
      <CoOwnRightsSheet
        visible={rightsSheetVisible}
        onClose={() => onCloseSheet('rights')}
        disclosureVersion={
          asset.rights
            ? asset.rights.version
              ? t('diligence.meta.rightsVersion', { version: asset.rights.version })
              : t('diligence.meta.versionUnavailable')
            : t('diligence.meta.unpublished')
        }
        rights={rightsRows}
      />

      {/* Risk disclosure bottom sheet */}
      <BottomSheet
        visible={riskDisclosureVisible}
        onDismiss={() => onCloseSheet('riskDisclosure')}
        snapPoint={0.7}
      >
        <View style={[styles.riskDisclosureSheetHeader, { borderBottomColor: colors.borderSubtle }]}>
          <Text style={[styles.riskDisclosureSheetTitle, { color: colors.textPrimary }]}>
            {t('trustSheets.riskDisclosureTitle')}
          </Text>
          <Pressable
            onPress={() => onCloseSheet('riskDisclosure')}
            hitSlop={{ top: HitSlop.around(IconSize.lg), bottom: HitSlop.around(IconSize.lg), left: 12, right: 12 }}
            style={({ pressed }) => [styles.sheetCloseTarget, pressed && { opacity: 0.85, transform: [{ scale: PressScale.gentle }] }]}
            accessibilityLabel={t('trustSheets.riskDisclosureCloseA11y')}
            accessibilityRole="button"
          >
            <AppIcon name="close" size={IconSize.lg} color="textSecondary" accessible={false} />
          </Pressable>
        </View>
        <ScrollView style={styles.riskDisclosureSheetScroll} contentContainerStyle={styles.riskDisclosureSheetContent}>
          <CoOwnRiskDisclosure
            disclosures={asset.riskDisclosures ?? null}
            acknowledged={riskAcknowledged}
            acknowledging={riskAcknowledging}
            onAcknowledge={onAcknowledgeRisk}
            onReportIssue={() => {
              onCloseSheet('riskDisclosure');
              onNavigateIssue();
            }}
          />
        </ScrollView>
      </BottomSheet>

      {/* Asset dossier sheet — provenance, custody, valuation, fees.
          Pillar 2: consolidates the former inline provenance grid,
          condition/custody rows, and fee section into one tappable
          sheet. Reuses CoOwnAssetDossier for the structured rows. */}
      <BottomSheet
        visible={dossierSheetVisible}
        onDismiss={() => onCloseSheet('dossier')}
        snapPoint={0.82}
      >
        <View style={[styles.riskDisclosureSheetHeader, { borderBottomColor: colors.borderSubtle }]}>
          <Text style={[styles.riskDisclosureSheetTitle, { color: colors.textPrimary }]}>
            {t('trustSheets.dossierTitle')}
          </Text>
          <Pressable
            onPress={() => onCloseSheet('dossier')}
            hitSlop={{ top: HitSlop.around(IconSize.lg), bottom: HitSlop.around(IconSize.lg), left: 12, right: 12 }}
            style={({ pressed }) => [styles.sheetCloseTarget, pressed && { opacity: 0.85, transform: [{ scale: PressScale.gentle }] }]}
            accessibilityLabel={t('trustSheets.dossierCloseA11y')}
            accessibilityRole="button"
          >
            <AppIcon name="close" size={IconSize.lg} color="textSecondary" accessible={false} />
          </Pressable>
        </View>
        <ScrollView style={styles.riskDisclosureSheetScroll} contentContainerStyle={styles.riskDisclosureSheetContent}>
          <CoOwnAssetDossierSheetContent
            asset={asset}
            onOpenDiligence={onOpenDiligence}
            onOpenRiskDisclosure={onOpenRiskDisclosure}
            onOpenProspectus={onOpenProspectus}
          />
        </ScrollView>
      </BottomSheet>

      {/* Asset prospectus sheet — Wave A trust composition. The legal
          wrapper (issuer, vehicle, economics, fees, conflicts, key
          risks, documents) stated plainly in one flat sheet. */}
      <BottomSheet
        visible={prospectusSheetVisible}
        onDismiss={() => onCloseSheet('prospectus')}
        snapPoint={0.85}
      >
        <View style={[styles.riskDisclosureSheetHeader, { borderBottomColor: colors.borderSubtle }]}>
          <Text style={[styles.riskDisclosureSheetTitle, { color: colors.textPrimary }]} accessibilityRole="header">
            {t('trustSheets.prospectusTitle')}
          </Text>
          <Pressable
            onPress={() => onCloseSheet('prospectus')}
            hitSlop={{ top: HitSlop.around(IconSize.lg), bottom: HitSlop.around(IconSize.lg), left: 12, right: 12 }}
            style={({ pressed }) => [styles.sheetCloseTarget, pressed && { opacity: 0.85, transform: [{ scale: PressScale.gentle }] }]}
            accessibilityLabel={t('trustSheets.prospectusCloseA11y')}
            accessibilityRole="button"
          >
            <AppIcon name="close" size={IconSize.lg} color="textSecondary" accessible={false} />
          </Pressable>
        </View>
        <ScrollView style={styles.riskDisclosureSheetScroll} contentContainerStyle={styles.riskDisclosureSheetContent}>
          <CoOwnAssetProspectus
            asset={asset}
            onOpenRiskDisclosure={onOpenRiskDisclosure}
          />
        </ScrollView>
      </BottomSheet>

      {/* Supply and cap table sheet */}
      <CoOwnSupplySheet
        visible={supplySheetVisible}
        onClose={() => onCloseSheet('supply')}
        unitPriceLabel={formatCoOwnGbp(asset.unitPriceGbp)}
        totalUnits={totalUnits}
        availableUnits={availableUnits}
        allocatedPct={allocatedPct}
        viewerUnits={yourUnits}
        viewerPct={viewerPct}
        settlementMode={asset.settlementMode}
        feePct={feePct}
        holderCount={asset.holders}
        status={asset.isOpen ? (availableUnits > 0 ? 'open' : 'closed') : 'paused'}
        supply={{
          authorised: null,
          issued: null,
          publicFloat: null,
          treasury: null,
        }}
        rightsVersion={asset.rights?.version ? `v${asset.rights.version}` : undefined}
      />

      {/* Overflow sheet — lower-frequency actions */}
      <CoOwnOverflowSheet
        visible={overflowVisible}
        onClose={() => onCloseSheet('overflow')}
        onShare={social.openShare}
        onOrderHistory={onNavigateOrderHistory}
        onToggleFav={onToggleFav}
        isFav={social.isLiked}
        onWatch={() => {
          onToggleWatch(asset.id);
          onCloseSheet('overflow');
        }}
        isWatched={isWatched}
        onPriceAlert={() => {
          onCloseSheet('overflow');
          onNavigatePriceAlerts();
        }}
        onReport={() => {
          onCloseSheet('overflow');
          onNavigateIssue();
        }}
      />

      {/* Price alert creation modal */}
      <CoOwnPriceAlertForm
        visible={priceAlertVisible}
        onClose={onClosePriceAlert}
        alertTargetPrice={alertTargetPrice}
        onAlertTargetPriceChange={onAlertTargetPriceChange}
        alertCondition={alertCondition}
        onAlertConditionChange={onAlertConditionChange}
        alertSubmitting={alertSubmitting}
        onSubmit={onCreatePriceAlert}
        denomination={alertDenomination}
        triggerBasis={alertTriggerBasis}
        currentPriceGbp={alertCurrentPriceGbp}
      />
    </>
  );
});

/** Maps the asset contract to CoOwnAssetDossier props and renders the
 *  dossier content inside the sheet. Also renders the provenance text,
 *  document chips, fee schedule, risk disclosure, and due diligence
 *  link that were formerly inline on the Overview tab. */
function CoOwnAssetDossierSheetContent({
  asset,
  onOpenDiligence,
  onOpenRiskDisclosure,
  onOpenProspectus,
}: {
  asset: MarketCoOwnAsset;
  onOpenDiligence: () => void;
  onOpenRiskDisclosure: () => void;
  onOpenProspectus?: () => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');

  // Map asset contract → CoOwnAssetDossier structured props.
  // NOTE: the asset contract only exposes a freeform `provenance` string,
  // not a structured timeline of dated events. Forcing it into the
  // CoOwnAssetDossier timeline (which expects {event, date, note})
  // would invent acquisition events/dates the issuer never supplied.
  // Instead we render provenance as an honest freeform text block
  // below the structured dossier, and only pass condition/protection/
  // appraisal (which ARE structured on the contract) into the dossier.
  const condition = asset.conditionGrade
    ? { grade: asset.conditionGrade }
    : undefined;
  // Wave A: custody is split into two honest groups — "Asset
  // protection" (who holds/insures the physical asset) and "Money
  // protection" (how buyer funds are safeguarded). The former `storage`
  // prop is retained on CoOwnAssetDossier for the due-diligence screen;
  // the dossier sheet uses the split props. Fields the issuer did not
  // publish keep the existing "not published" fallback labels.
  const hasAssetProtectionData =
    Boolean(asset.custodianName || asset.custodianLocation) ||
    asset.custodyInsured != null ||
    Boolean(asset.custodyInsurer) ||
    Boolean(asset.custodyPolicyRef) ||
    asset.custodyCoverageGbp != null;
  const assetProtection = hasAssetProtectionData
    ? {
        custodian: asset.custodianName ?? t('trustSheets.custodianUnpublished'),
        location: asset.custodianLocation ?? t('trustSheets.locationUnpublished'),
        insured: asset.custodyInsured,
        insurer: asset.custodyInsurer ?? undefined,
        policyRef: asset.custodyPolicyRef ?? undefined,
        coverageGbp: asset.custodyCoverageGbp ?? undefined,
      }
    : undefined;
  const moneyProtection =
    asset.safeguarded != null ||
    Boolean(asset.safeguardingPartner) ||
    Boolean(asset.escrowPartner) ||
    asset.buyerProtection != null
      ? {
          safeguarded: asset.safeguarded,
          safeguardingPartner: asset.safeguardingPartner ?? undefined,
          escrowPartner: asset.escrowPartner ?? undefined,
          buyerProtection: asset.buyerProtection,
        }
      : undefined;
  // The appraisal column is appraisal_value_gbp — GBP major units. It used to
  // be mapped as currency '1ZE', which printed a sterling appraisal with a
  // 1ZE suffix; the dossier type carries 'GBP' for exactly this case, and the
  // dossier renders that column through formatCoOwnGbp — '£8,500.00', the same
  // notation every other surface for the column uses (one column, one notation).
  const appraisal = asset.appraisalValueGbp != null
    ? {
        value: asset.appraisalValueGbp,
        currency: 'GBP' as const,
        valuedAt: asset.appraisalValuedAt ?? t('trustSheets.valuationDateUnpublished'),
        valuer: asset.appraisalValuer ?? undefined,
      }
    : undefined;

  // Document references — surfaced as tappable chips inside the sheet
  const dossierDocuments: { label: string; url: string; accessibilityLabel: string }[] = [];
  if (asset.escrowTermsUrl) dossierDocuments.push({ label: t('prospectus.docs.escrowTerms'), url: asset.escrowTermsUrl, accessibilityLabel: t('prospectus.docs.escrowTermsA11y') });
  if (asset.safeguardingEvidenceUrl) dossierDocuments.push({ label: t('prospectus.docs.safeguardingEvidence'), url: asset.safeguardingEvidenceUrl, accessibilityLabel: t('prospectus.docs.safeguardingEvidenceA11y') });
  if (asset.safeguardingTermsUrl) dossierDocuments.push({ label: t('prospectus.docs.safeguardingTerms'), url: asset.safeguardingTermsUrl, accessibilityLabel: t('prospectus.docs.safeguardingTermsA11y') });
  if (asset.buyerProtectionTermsUrl) dossierDocuments.push({ label: t('prospectus.docs.buyerProtection'), url: asset.buyerProtectionTermsUrl, accessibilityLabel: t('prospectus.docs.buyerProtectionA11y') });
  const hasDocuments = dossierDocuments.length > 0;

  return (
    <View>
      {/* Provenance — freeform text from the asset contract, rendered
       *  honestly as a text block rather than forced into a structured
       *  timeline with invented event/date fields. */}
      {asset.provenance ? (
        <View style={dossierStyles.provenanceBlock}>
          <Text style={[dossierStyles.provenanceHeader, { color: colors.textPrimary }]}>
            {t('dossier.sections.provenance')}
          </Text>
          <Text style={[dossierStyles.provenanceText, { color: colors.textSecondary }]}>
            {asset.provenance}
          </Text>
        </View>
      ) : null}

      <CoOwnAssetDossier
        condition={condition}
        appraisal={appraisal}
        assetProtection={assetProtection}
        moneyProtection={moneyProtection}
      />

      {/* Document chips — only when documents exist. Rendered directly
       *  after the dossier, whose last section is "Money protection",
       *  so the chips group under that heading. */}
      {hasDocuments && (
        <View style={dossierStyles.documentsStrip}>
          {dossierDocuments.map((doc, idx) => (
            <Pressable
              key={idx}
              onPress={() => void Linking.openURL(doc.url)}
              hitSlop={HitSlop.around(IconSize.micro)}
              style={({ pressed }) => [dossierStyles.docChip, pressed && { opacity: 0.7 }]}
              accessibilityRole="link"
              accessibilityLabel={doc.accessibilityLabel}
            >
              <AppIcon concept="document" size={IconSize.micro} color="brand" accessible={false} />
              <Text style={[dossierStyles.docChipText, { color: colors.brand }]} numberOfLines={1}>
                {doc.label}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      {/* Fee schedule — flat rows, no separate card. Renders the
       *  structured feeSchedule (Wave 10/11) when present, plus the
       *  trading fee rate and rights/operating cost text. Missing
       *  structured fields are explicitly labelled "Not published"
       *  rather than silently omitted, so buyers can see what the
       *  issuer has and has not committed to. */}
      {(() => {
        const fs = asset.feeSchedule;
        const hasStructuredFees = fs != null && (
          fs.managementFeePct != null ||
          fs.performanceFeePct != null ||
          fs.platformFeePct != null ||
          fs.sourcingFeeGbp != null
        );
        const hasAnyFee =
          asset.tradingFeeRate != null ||
          Boolean(asset.rights?.feeRights) ||
          hasStructuredFees;
        if (!hasAnyFee) return null;
        // The fee schedule fields are percentage numbers, in the unit the fee columns store them in:
        // coOwn_assets.management_fee_pct is 1.500 for a 1.5% fee and performance_fee_pct is 20.000 for a
        // 20% one. This block multiplied them by a hundred anyway, so a 1.5% annual management fee read as
        // "150% per year" and a 20% performance fee as "2000% of profit". The trading fee in the row above
        // is the opposite unit - a ratio, 0.01 for 1% - so it is formatted as one, through the same module.
        const fmtPct = (v: number | null | undefined) => formatTableRatePercent(v);
        const fmtRatio = (v: number | null | undefined) => formatContractRatePercent(v);
        // The sourcing fee column is sourcing_fee_gbp — GBP. The other fee
        // fields on these rows are rates, formatted as rates above.
        const fmtGbp = (v: number | null | undefined) =>
          v == null ? t('trustSheets.feeNotPublished') : formatCoOwnGbp(v);
        return (
          <View style={dossierStyles.feeBlock}>
            <Text style={[dossierStyles.feeHeader, { color: colors.textPrimary }]}>
              {t('prospectus.sections.fees')}
            </Text>
            {asset.tradingFeeRate != null && (
              <View style={dossierStyles.feeRow}>
                <Text style={[dossierStyles.feeLabel, { color: colors.textMuted }]}>
                  {t('trustSheets.feeTradingLabel')}
                </Text>
                <Text style={[dossierStyles.feeValue, { color: colors.textPrimary }]}>
                  {t('trustSheets.feeTradingValue', { rate: fmtRatio(asset.tradingFeeRate) })}
                </Text>
              </View>
            )}
            {fs?.managementFeePct != null && (
              <View style={dossierStyles.feeRow}>
                <Text style={[dossierStyles.feeLabel, { color: colors.textMuted }]}>
                  {t('prospectus.fees.management')}
                </Text>
                <Text style={[dossierStyles.feeValue, { color: colors.textPrimary }]}>
                  {t('trustSheets.feeManagementValue', { rate: fmtPct(fs.managementFeePct) })}
                </Text>
              </View>
            )}
            {fs?.performanceFeePct != null && (
              <View style={dossierStyles.feeRow}>
                <Text style={[dossierStyles.feeLabel, { color: colors.textMuted }]}>
                  {t('prospectus.fees.performance')}
                </Text>
                <Text style={[dossierStyles.feeValue, { color: colors.textPrimary }]}>
                  {t('trustSheets.feePerformanceValue', { rate: fmtPct(fs.performanceFeePct) })}
                </Text>
              </View>
            )}
            {fs?.platformFeePct != null && (
              <View style={dossierStyles.feeRow}>
                <Text style={[dossierStyles.feeLabel, { color: colors.textMuted }]}>
                  {t('prospectus.fees.platform')}
                </Text>
                <Text style={[dossierStyles.feeValue, { color: colors.textPrimary }]}>
                  {fmtPct(fs.platformFeePct)}
                </Text>
              </View>
            )}
            {fs?.sourcingFeeGbp != null && (
              <View style={dossierStyles.feeRow}>
                <Text style={[dossierStyles.feeLabel, { color: colors.textMuted }]}>
                  {t('prospectus.fees.sourcing')}
                </Text>
                <Text style={[dossierStyles.feeValue, { color: colors.textPrimary }]}>
                  {fmtGbp(fs.sourcingFeeGbp)}
                </Text>
              </View>
            )}
            {asset.rights?.feeRights && (
              <View style={dossierStyles.feeRow}>
                <Text style={[dossierStyles.feeLabel, { color: colors.textMuted }]}>
                  {t('trustSheets.feeRightsLabel')}
                </Text>
                <Text style={[dossierStyles.feeValue, { color: colors.textPrimary }]}>
                  {asset.rights.feeRights}
                </Text>
              </View>
            )}
          </View>
        );
      })()}

      {/* Asset prospectus link — Wave A: the legal wrapper,
          economics, fees, conflicts and key risks in one sheet. */}
      {onOpenProspectus ? (
        <Pressable
          onPress={onOpenProspectus}
          hitSlop={HitSlop.around(IconSize.xs)}
          style={({ pressed }) => [dossierStyles.diligenceLink, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
          accessibilityLabel={t('trustSheets.openProspectusA11y')}
        >
          <Text style={[dossierStyles.diligenceLinkText, { color: colors.brand }]}>
            {t('trustSheets.openProspectus')}
          </Text>
          <AppIcon concept="forward" size={IconSize.xs} color="brand" accessible={false} />
        </Pressable>
      ) : null}

      {/* Risk disclosure row — opens the risk disclosure sheet */}
      <Pressable
        onPress={onOpenRiskDisclosure}
        hitSlop={HitSlop.around(IconSize.xs)}
        style={({ pressed }) => [dossierStyles.diligenceLink, pressed && { opacity: 0.7 }]}
        accessibilityRole="button"
        accessibilityLabel={t('trustSheets.openRiskDisclosureA11y')}
      >
        <Text style={[dossierStyles.diligenceLinkText, { color: colors.brand }]}>
          {t('trustSheets.openRiskDisclosure')}
        </Text>
        <AppIcon concept="forward" size={IconSize.xs} color="brand" accessible={false} />
      </Pressable>

      {/* Full due diligence link — navigates to the due diligence screen */}
      <Pressable
        onPress={onOpenDiligence}
        hitSlop={HitSlop.around(IconSize.xs)}
        style={({ pressed }) => [dossierStyles.diligenceLink, pressed && { opacity: 0.7 }]}
        accessibilityRole="button"
        accessibilityLabel={t('trustSheets.openDueDiligenceA11y')}
      >
        <Text style={[dossierStyles.diligenceLinkText, { color: colors.brand }]}>
          {t('trustSheets.openDueDiligence')}
        </Text>
        <AppIcon concept="forward" size={IconSize.xs} color="brand" accessible={false} />
      </Pressable>
    </View>
  );
}

const dossierStyles = StyleSheet.create({
  provenanceBlock: {
    gap: Space.xs,
    paddingVertical: Space.sm,
  },
  provenanceHeader: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  provenanceText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight * 1.15,
    fontFamily: TypographyV2.body.fontFamily,
  },
  documentsStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.xs,
    paddingVertical: Space.sm,
  },
  docChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.smMd,
  },
  docChipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight,
  },
  feeBlock: {
    gap: Space.sm,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'transparent',
  },
  feeHeader: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  feeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Space.md,
  },
  feeLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    flexShrink: 0,
  },
  feeValue: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    textAlign: 'right',
    flex: 1,
  },
  diligenceLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'transparent',
  },
  diligenceLinkText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
});

const styles = StyleSheet.create({
  riskDisclosureSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sheetCloseTarget: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
  },
  riskDisclosureSheetTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    // No font-multiplier cap (audit F12): titles scale with the rest of the
    // page and wrap within the header instead of clipping or pushing the
    // close target off-screen.
    flex: 1,
    flexShrink: 1,
    paddingRight: Space.sm,
  },
  riskDisclosureSheetScroll: {
    flex: 1,
  },
  riskDisclosureSheetContent: {
    padding: Space.md,
  },
});
