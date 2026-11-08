/**
 * CoOwnAssetProspectus — the asset prospectus sheet content.
 *
 * Wave A (trust composition): the equity-market front-cover pattern —
 * issuer, legal vehicle, economics, fees, conflicts, key risks, and
 * offering documents in one flat disclosure surface. Masterworks and
 * Arrived treat this as the first-scroll trust anchor; Thryftverse
 * keeps it one tap from the Overview tab via the "Ownership rights &
 * prospectus" row and the dossier sheet.
 *
 * Anti-AI: flat canvas, hairline separators, type scale only. No cards,
 * no badges-as-decoration. Every row renders only when the contract
 * supplies the field — absence is honest, never padded.
 */
import React from 'react';
import { View, Text, StyleSheet, Pressable, Linking } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, HitSlop, PressScale, Radius, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { formatCoOwnIze } from '../../utils/currency';
import type { MarketCoOwnAsset } from '../../services/marketApi';
import { CoOwnFeeSchedule, type CoOwnFeeScheduleEntry } from './CoOwnFeeSchedule';
import { formatContractRatePercent } from './assetFeeDisclosure';
import { formatFullCount } from '../../utils/numberFormat';
import { IconSize } from '../../theme/iconTokens';

export interface CoOwnAssetProspectusProps {
  asset: MarketCoOwnAsset;
  /** Opens the full risk disclosure sheet. */
  onOpenRiskDisclosure?: () => void;
}

const VEHICLE_TYPE_LABELS: Record<string, string> = {
  spv: 'SPV',
  llc: 'LLC',
  series_llc: 'Series LLC',
  trust: 'Trust',
};

const ISSUER_TIER_LABELS: Record<string, string> = {
  email: 'Email verified',
  id: 'ID verified',
  seller: 'Verified seller',
};

/** 'pre_market' → 'Pre-market'; 'allocated' → 'Allocated'. */
function humanizeStatus(status: string): string {
  const words = status.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Label/value row — same grammar as the dossier info rows. */
function Row({
  label,
  value,
  colors,
}: {
  label: string;
  value: string;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {label}
      </Text>
      <Text style={[styles.rowValue, { color: colors.textPrimary }]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {value}
      </Text>
    </View>
  );
}

function SectionTitle({
  title,
  colors,
  first,
}: {
  title: string;
  colors: ReturnType<typeof useAppTheme>['colors'];
  first?: boolean;
}) {
  return (
    <Text
      style={[styles.sectionTitle, { color: colors.textPrimary, borderTopColor: colors.borderSubtle }, first && styles.sectionTitleFirst]}
      accessibilityRole="header"
      maxFontSizeMultiplier={MAX_FONT_SCALE.content}
    >
      {title}
    </Text>
  );
}

export function CoOwnAssetProspectus({ asset, onOpenRiskDisclosure }: CoOwnAssetProspectusProps) {
  const { colors } = useAppTheme();

  // ── Issuer block ──
  const issuerName = asset.issuer
    ? asset.issuer.displayName ?? (asset.issuer.username ? `@${asset.issuer.username}` : null)
    : null;
  const issuerVerificationLabel = asset.issuerVerification
    ? asset.issuerVerification.kycVerified
      ? 'ID verified'
      : ISSUER_TIER_LABELS[asset.issuerVerification.tier] ?? null
    : null;
  const hasIssuerBlock = Boolean(
    issuerName || issuerVerificationLabel || asset.issuerJurisdiction || asset.listingTier,
  );

  // ── Vehicle block ──
  const vehicleTypeLabel = asset.legalVehicleType && asset.legalVehicleType !== 'none'
    ? VEHICLE_TYPE_LABELS[asset.legalVehicleType] ?? asset.legalVehicleType
    : null;
  const vehicleValue = asset.legalVehicleType === 'none'
    ? 'None declared'
    : [asset.legalVehicleName, vehicleTypeLabel, asset.legalVehicleJurisdiction]
        .filter(Boolean)
        .join(' · ') || null;
  const hasVehicleBlock = Boolean(vehicleValue || asset.offeringStatus || asset.marketStatus);

  // ── Economics block ──
  const hasEconomicsBlock =
    asset.totalUnits != null ||
    asset.availableUnits != null ||
    asset.unitPriceGbp != null ||
    asset.tradingFeeRate != null;

  // ── Fees — map the structured contract onto CoOwnFeeSchedule entries.
  // No sourcing/markup fee is fabricated when the contract lacks one;
  // the conflicts row below covers platform remuneration honestly. ──
  // feeSchedule.*_fee_pct arrive as percentage numbers (1.5 = 1.5%), the
  // unit CoOwnFeeScheduleEntry.ratePct documents — no conversion here.
  const feeEntries: CoOwnFeeScheduleEntry[] = [];
  const fs = asset.feeSchedule;
  if (fs?.managementFeePct != null) {
    feeEntries.push({ label: 'Management fee', ratePct: fs.managementFeePct, isRecurring: true, description: 'Per year' });
  }
  if (fs?.performanceFeePct != null) {
    feeEntries.push({ label: 'Performance fee', ratePct: fs.performanceFeePct, description: 'Charged on profit' });
  }
  if (fs?.platformFeePct != null) {
    feeEntries.push({ label: 'Platform fee', ratePct: fs.platformFeePct });
  }
  if (fs?.sourcingFeeGbp != null) {
    feeEntries.push({ label: 'Sourcing fee', fixedGbp: fs.sourcingFeeGbp });
  }

  // ── Key risks — first three non-empty structured disclosures ──
  const rd = asset.riskDisclosures;
  const keyRisks: { title: string; body: string }[] = [];
  if (rd?.marketRisk) keyRisks.push({ title: 'Market risk', body: rd.marketRisk });
  if (rd?.liquidityRisk) keyRisks.push({ title: 'Liquidity risk', body: rd.liquidityRisk });
  if (rd?.custodyRisk) keyRisks.push({ title: 'Custody risk', body: rd.custodyRisk });
  const topRisks = keyRisks.slice(0, 3);
  const hasRiskSection = topRisks.length > 0 || onOpenRiskDisclosure != null;

  // ── Documents — same chip grammar as the dossier sheet ──
  const documents: { label: string; url: string; accessibilityLabel: string }[] = [];
  if (asset.escrowTermsUrl) documents.push({ label: 'Escrow terms', url: asset.escrowTermsUrl, accessibilityLabel: 'Open escrow terms' });
  if (asset.safeguardingEvidenceUrl) documents.push({ label: 'Safeguarding evidence', url: asset.safeguardingEvidenceUrl, accessibilityLabel: 'Open safeguarding evidence' });
  if (asset.safeguardingTermsUrl) documents.push({ label: 'Safeguarding terms', url: asset.safeguardingTermsUrl, accessibilityLabel: 'Open safeguarding terms' });
  if (asset.buyerProtectionTermsUrl) documents.push({ label: 'Buyer protection', url: asset.buyerProtectionTermsUrl, accessibilityLabel: 'Open buyer protection terms' });

  return (
    <View style={styles.root}>
      {hasIssuerBlock && (
        <View style={styles.section}>
          <SectionTitle title="Issuer" colors={colors} first />
          {issuerName ? <Row label="Issuer" value={issuerName} colors={colors} /> : null}
          {issuerVerificationLabel ? (
            <Row label="Verification" value={issuerVerificationLabel} colors={colors} />
          ) : null}
          {asset.issuerJurisdiction ? (
            <Row label="Jurisdiction" value={asset.issuerJurisdiction} colors={colors} />
          ) : null}
          {asset.listingTier ? (
            <Row label="Listing tier" value={humanizeStatus(asset.listingTier)} colors={colors} />
          ) : null}
        </View>
      )}

      {hasVehicleBlock && (
        <View style={styles.section}>
          <SectionTitle title="Legal vehicle" colors={colors} first={!hasIssuerBlock} />
          {vehicleValue ? <Row label="Vehicle" value={vehicleValue} colors={colors} /> : null}
          {asset.offeringStatus ? (
            <Row label="Offering" value={humanizeStatus(asset.offeringStatus)} colors={colors} />
          ) : null}
          {asset.marketStatus ? (
            <Row label="Market" value={humanizeStatus(asset.marketStatus)} colors={colors} />
          ) : null}
        </View>
      )}

      {hasEconomicsBlock && (
        <View style={styles.section}>
          <SectionTitle title="Economics" colors={colors} first={!hasIssuerBlock && !hasVehicleBlock} />
          {asset.totalUnits != null && (
            <Row label="Total units" value={formatFullCount(asset.totalUnits)} colors={colors} />
          )}
          {asset.availableUnits != null && (
            <Row label="Available" value={formatFullCount(asset.availableUnits)} colors={colors} />
          )}
          {asset.unitPriceGbp != null && (
            <Row label="Unit price" value={formatCoOwnIze(asset.unitPriceGbp)} colors={colors} />
          )}
          {asset.tradingFeeRate != null && (
            <Row label="Trading fee" value={`${formatContractRatePercent(asset.tradingFeeRate)} per execution`} colors={colors} />
          )}
        </View>
      )}

      <View style={styles.section}>
        <SectionTitle
          title="Fees"
          colors={colors}
          first={!hasIssuerBlock && !hasVehicleBlock && !hasEconomicsBlock}
        />
        <CoOwnFeeSchedule fees={feeEntries} isEmpty={feeEntries.length === 0} />
      </View>

      {/* Conflicts — static honest disclosure. No contract field
          exists for platform remuneration, so this is stated once in
          plain language rather than implied by a fabricated fee row. */}
      <View style={[styles.conflictsBlock, { borderTopColor: colors.borderSubtle }]}>
        <Text style={[styles.conflictsText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          Thryftverse and its affiliates may receive fees from this vehicle. The issuer controls asset decisions per the rights agreement.
        </Text>
      </View>

      {hasRiskSection && (
        <View style={styles.section}>
          <SectionTitle title="Key risks" colors={colors} />
          {topRisks.map((risk) => (
            <View key={risk.title} style={styles.riskRow}>
              <Text style={[styles.riskTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {risk.title}
              </Text>
              <Text style={[styles.riskBody, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {risk.body}
              </Text>
            </View>
          ))}
          {onOpenRiskDisclosure ? (
            <Pressable
              onPress={onOpenRiskDisclosure}
              hitSlop={HitSlop.around(IconSize.xs)}
              style={({ pressed }) => [styles.linkRow, pressed && { opacity: 0.7, transform: [{ scale: PressScale.gentle }] }]}
              accessibilityRole="button"
              accessibilityLabel="Open full risk disclosure"
            >
              <Text style={[styles.linkText, { color: colors.brand }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                Full risk disclosure
              </Text>
              <AppIcon
                concept="forward"
                size="xs"
                color="brand"
                decorative
              />
            </Pressable>
          ) : null}
        </View>
      )}

      {documents.length > 0 && (
        <View style={styles.section}>
          <SectionTitle title="Documents" colors={colors} />
          <View style={styles.documentsStrip}>
            {documents.map((doc) => (
              <Pressable
                key={doc.url}
                onPress={() => void Linking.openURL(doc.url)}
                hitSlop={HitSlop.around(IconSize.micro)}
                style={({ pressed }) => [styles.docChip, pressed && { opacity: 0.7 }]}
                accessibilityRole="link"
                accessibilityLabel={doc.accessibilityLabel}
              >
                <AppIcon
                  name="document"
                  size="micro"
                  color="brand"
                  decorative
                />
                <Text style={[styles.docChipText, { color: colors.brand }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {doc.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Space.xs,
  },
  section: {
    gap: Space.sm,
  },
  sectionTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sectionTitleFirst: {
    paddingTop: 0,
    borderTopWidth: 0,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Space.md,
    paddingVertical: Space.xxs,
  },
  rowLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    flexShrink: 0,
  },
  rowValue: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    textAlign: 'right',
    flex: 1,
  },
  conflictsBlock: {
    paddingTop: Space.sm,
    marginTop: Space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  conflictsText: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing,
  },
  riskRow: {
    gap: Space.xxs,
  },
  riskTitle: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  riskBody: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    minHeight: Control.row,
  },
  linkText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
  documentsStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.xs,
  },
  // Compact visible chip; the Pressable's hitSlop (~12pt top/bottom)
  // carries the 44pt touch target — separate hit area from visible shape.
  docChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.xsSm,
    paddingHorizontal: Space.smPlus,
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  docChipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight,
  },
});

export default CoOwnAssetProspectus;
