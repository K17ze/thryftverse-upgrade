/**
 * CoOwnAssetDossier — the Galleria-quality provenance/condition/storage/
 * insurance/appraisal panel.
 *
 * Four sections, each with a header and rows. Appraisal shows value + date
 * + method + valuer + range + next update. A stale appraisal (>180d) gets
 * a "Stale appraisal" badge — more trustworthy than silently rolling forward.
 *
 * See docs/coown/flagship-exchange-upgrade/04 §A7 + 03 §2.10.
 */
import React from 'react';
import { View, Text, StyleSheet, Pressable, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { formatCoOwnGbp } from '../../utils/currency';
import { CoOwnNumericText } from '../ui/CoOwnNumericText';
import { formatFullCount } from '../../utils/numberFormat';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface CoOwnDossierProvenanceEvent {
  event: string;
  date: string;
  note?: string;
}

export interface CoOwnDossierCondition {
  grade: string;
  reportUri?: string;
  inspectedAt?: string;
}

export interface CoOwnDossierStorage {
  location: string;
  custodian: string;
  insured: boolean;
  policyRef?: string;
}

export interface CoOwnDossierAppraisal {
  value: number;
  currency: '1ZE' | 'GBP';
  valuedAt: string;
  method?: string;
  valuer?: string;
  rangeLow?: number;
  rangeHigh?: number;
  nextScheduled?: string;
}

/** Wave A trust split — who holds and insures the physical asset.
 *  Distinct from money protection: custody of the asset, not of funds. */
export interface CoOwnDossierAssetProtection {
  custodian?: string | null;
  location?: string | null;
  insured?: boolean;
  insurer?: string | null;
  policyRef?: string | null;
  coverageGbp?: number | null;
}

/** Wave A trust split — how buyer funds are held and protected.
 *  Distinct from asset protection: escrow/safeguarding of money, not
 *  custody of the physical asset. */
export interface CoOwnDossierMoneyProtection {
  safeguarded?: boolean;
  safeguardingPartner?: string | null;
  escrowPartner?: string | null;
  buyerProtection?: boolean;
}

export interface CoOwnAssetDossierProps {
  provenance?: CoOwnDossierProvenanceEvent[];
  condition?: CoOwnDossierCondition;
  storage?: CoOwnDossierStorage;
  appraisal?: CoOwnDossierAppraisal;
  /** Wave A: asset-side protection (custodian, insurance, coverage). */
  assetProtection?: CoOwnDossierAssetProtection;
  /** Wave A: money-side protection (safeguarding, escrow, buyer
   *  protection). Kept visually separate from asset protection so the
   *  buyer can tell "who holds the asset" from "who holds the money". */
  moneyProtection?: CoOwnDossierMoneyProtection;
}

/** Check if an appraisal date is stale (>180 days). */
function isStaleAppraisal(valuedAt: string): boolean {
  const date = new Date(valuedAt);
  const now = new Date();
  const diffDays = (now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24);
  return diffDays > 180;
}

/** A section header with icon. */
function SectionHeader({
  icon,
  title,
  colors,
  badge,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  colors: ReturnType<typeof useAppTheme>['colors'];
  badge?: string;
}) {
  return (
    <View style={styles.sectionHeader}>
      <AppIcon name={icon} size={IconSize.sm} color="textMuted" decorative />
      <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{title}</Text>
      {badge && (
        <View style={[styles.badge, { backgroundColor: colors.warningSubtle }]}>
          <Text style={[styles.badgeText, { color: colors.warningText }]} numberOfLines={1}>
            {badge}
          </Text>
        </View>
      )}
    </View>
  );
}

/** A label-value row. */
function InfoRow({
  label,
  value,
  colors,
  onPress,
  valueColor,
}: {
  label: string;
  value: string;
  colors: ReturnType<typeof useAppTheme>['colors'];
  onPress?: () => void;
  valueColor?: string;
}) {
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        style={styles.infoRow}
        hitSlop={HitSlop.around(11)}
        accessibilityRole="link"
        accessibilityLabel={`${label}: ${value}`}
      >
        <Text style={[styles.infoLabel, { color: colors.textMuted }]}>{label}</Text>
        <View style={styles.infoValueRow}>
          <Text style={[styles.infoValue, { color: valueColor ?? colors.textPrimary }]} numberOfLines={1}>
            {value}
          </Text>
          <AppIcon name="open-outline" size="micro" color="textMuted" decorative />
        </View>
      </Pressable>
    );
  }

  return (
    <View style={styles.infoRow}>
      <Text style={[styles.infoLabel, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.infoValue, { color: valueColor ?? colors.textPrimary }]} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

export function CoOwnAssetDossier({
  provenance,
  condition,
  storage,
  appraisal,
  assetProtection,
  moneyProtection,
}: CoOwnAssetDossierProps) {
  const { t } = useAppTranslation('coOwn');
  const { colors } = useAppTheme();
  const hasAssetProtection = Boolean(
    assetProtection && (
      assetProtection.custodian ||
      assetProtection.location ||
      assetProtection.insured != null ||
      assetProtection.insurer ||
      assetProtection.policyRef ||
      assetProtection.coverageGbp != null
    ),
  );
  const hasMoneyProtection = Boolean(
    moneyProtection && (
      moneyProtection.safeguarded != null ||
      moneyProtection.safeguardingPartner ||
      moneyProtection.escrowPartner ||
      moneyProtection.buyerProtection != null
    ),
  );
  const hasAny = provenance?.length || condition || storage || appraisal
    || hasAssetProtection || hasMoneyProtection;
  if (!hasAny) return null;

  // Flat composition — no rounded card. The parent CommerceDetailSection
  // provides the section context; this renders as quiet sub-sections with
  // hairline dividers. Spec 02: "no card-on-card composition."
  return (
    <View style={styles.root}>
      {/* ── Provenance ── */}
      {provenance && provenance.length > 0 && (
        <View style={styles.section}>
          <SectionHeader icon="time-outline" title={t('dossier.sections.provenance')} colors={colors} />
          <View style={styles.provenanceTimeline}>
            {provenance.map((event, i) => (
              <View key={i} style={styles.provenanceItem}>
                <View style={[styles.provenanceDot, { backgroundColor: colors.borderSubtle }]} />
                <View style={styles.provenanceContent}>
                  <Text style={[styles.provenanceEvent, { color: colors.textPrimary }]}>
                    {event.event}
                  </Text>
                  <Text style={[styles.provenanceDate, { color: colors.textMuted }]}>
                    {event.date}
                  </Text>
                  {event.note && (
                    <Text style={[styles.provenanceNote, { color: colors.textSecondary }]} numberOfLines={2}>
                      {event.note}
                    </Text>
                  )}
                </View>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* ── Condition ── */}
      {condition && (
        <View style={styles.section}>
          <SectionHeader icon="checkmark-circle-outline" title={t('dossier.sections.condition')} colors={colors} />
          <InfoRow
            label={t('dossier.fields.grade')}
            value={condition.grade}
            colors={colors}
            onPress={condition.reportUri ? () => Linking.openURL(condition.reportUri!) : undefined}
          />
          {condition.inspectedAt && (
            <InfoRow label={t('dossier.fields.inspected')} value={condition.inspectedAt} colors={colors} />
          )}
        </View>
      )}

      {/* ── Storage ── */}
      {storage && (
        <View style={styles.section}>
          <SectionHeader icon="lock-closed-outline" title={t('dossier.sections.storage')} colors={colors} />
          <InfoRow label={t('dossier.fields.location')} value={storage.location} colors={colors} />
          <InfoRow label={t('dossier.fields.custodian')} value={storage.custodian} colors={colors} />
          <InfoRow
            label={t('dossier.fields.insured')}
            value={storage.insured ? t('dossier.values.yes') : t('dossier.values.notInsured')}
            colors={colors}
            valueColor={storage.insured ? colors.successText : colors.dangerText}
          />
          {storage.policyRef && (
            <InfoRow label={t('dossier.fields.policyRef')} value={storage.policyRef} colors={colors} />
          )}
        </View>
      )}

      {/* ── Appraisal ── */}
      {appraisal && (
        <View style={styles.section}>
          <SectionHeader
            icon="analytics-outline"
            title={t('dossier.sections.appraisal')}
            colors={colors}
            badge={isStaleAppraisal(appraisal.valuedAt) ? t('dossier.appraisal.staleBadge') : undefined}
          />
          <View style={styles.appraisalValueRow}>
            {/* The appraisal column is appraisal_value_gbp — GBP major units — and every other
                surface for this column renders it through formatCoOwnGbp ('£8,500.00'). The
                CoOwnNumericText currency-code unit used to draw '8,500.00 GBP' here while the
                rest of the app drew '£8,500.00': one column speaking two notations. One column,
                one notation. formatCoOwnGbp also fails closed — a missing or non-finite value
                renders '—', never a unit bolted onto a fabricated figure. */}
            {appraisal.currency === 'GBP' ? (
              <Text style={[styles.appraisalValue, { color: colors.textPrimary }]}>
                {formatCoOwnGbp(appraisal.value)}
              </Text>
            ) : (
              <CoOwnNumericText
                value={appraisal.value}
                unit={appraisal.currency}
                size="priceList"
                align="left"
              />
            )}
            <Text style={[styles.appraisalDate, { color: colors.textMuted }]}>
              {appraisal.valuedAt}
            </Text>
          </View>
          {appraisal.method ? <InfoRow label={t('dossier.fields.method')} value={appraisal.method} colors={colors} /> : null}
          {appraisal.valuer && (
            <InfoRow label={t('dossier.fields.valuer')} value={appraisal.valuer} colors={colors} />
          )}
          {(appraisal.rangeLow != null && appraisal.rangeHigh != null) && (
            <View style={styles.infoRow}>
              <Text style={[styles.infoLabel, { color: colors.textMuted }]}>{t('dossier.fields.range')}</Text>
              <Text style={[styles.infoValue, { color: colors.textSecondary, fontVariant: ['tabular-nums'] as ['tabular-nums'] }]}>
                {/* Same column, same notation rule as the value above: a GBP range is written
                    with the £ symbol, not with the currency code as a bare suffix. */}
                {appraisal.currency === 'GBP'
                  ? `£${formatFullCount(appraisal.rangeLow)} – £${formatFullCount(appraisal.rangeHigh)}`
                  : `${formatFullCount(appraisal.rangeLow)} – ${formatFullCount(appraisal.rangeHigh)} ${appraisal.currency}`}
              </Text>
            </View>
          )}
          {appraisal.nextScheduled && (
            <InfoRow label={t('dossier.fields.nextAppraisal')} value={appraisal.nextScheduled} colors={colors} />
          )}
        </View>
      )}

      {/* ── Asset protection — who holds/insures the physical asset ──
          Wave A: split from money protection so the buyer can tell
          "who holds the asset" from "who holds the money". Rows render
          only when the contract supplies data. */}
      {hasAssetProtection && assetProtection && (
        <View style={styles.section}>
          <SectionHeader icon="lock-closed-outline" title={t('dossier.sections.assetProtection')} colors={colors} />
          {assetProtection.custodian ? (
            <InfoRow label={t('dossier.fields.custodian')} value={assetProtection.custodian} colors={colors} />
          ) : null}
          {assetProtection.location ? (
            <InfoRow label={t('dossier.fields.location')} value={assetProtection.location} colors={colors} />
          ) : null}
          {assetProtection.insured != null && (
            <InfoRow
              label={t('dossier.fields.insured')}
              value={assetProtection.insured ? t('dossier.values.insured') : t('dossier.values.notInsured')}
              colors={colors}
              valueColor={assetProtection.insured ? colors.successText : colors.dangerText}
            />
          )}
          {assetProtection.insurer ? (
            <InfoRow label={t('dossier.fields.insurer')} value={assetProtection.insurer} colors={colors} />
          ) : null}
          {assetProtection.policyRef ? (
            <InfoRow label={t('dossier.fields.policyRef')} value={assetProtection.policyRef} colors={colors} />
          ) : null}
          {assetProtection.coverageGbp != null && (
            <InfoRow label={t('dossier.fields.coverage')} value={formatCoOwnGbp(assetProtection.coverageGbp)} colors={colors} />
          )}
        </View>
      )}

      {/* ── Money protection — how buyer funds are safeguarded ──
          Rendered last: the dossier sheet appends the escrow/
          safeguarding/buyer-protection document chips directly after
          this component so they group under this heading. */}
      {hasMoneyProtection && moneyProtection && (
        <View style={styles.section}>
          <SectionHeader icon="wallet-outline" title={t('dossier.sections.moneyProtection')} colors={colors} />
          {moneyProtection.safeguarded != null && (
            <InfoRow
              label={t('dossier.fields.safeguarded')}
              value={moneyProtection.safeguarded ? t('dossier.values.safeguarded') : t('dossier.values.notSafeguarded')}
              colors={colors}
              valueColor={moneyProtection.safeguarded ? colors.successText : colors.dangerText}
            />
          )}
          {moneyProtection.safeguardingPartner ? (
            <InfoRow label={t('dossier.fields.safeguardingPartner')} value={moneyProtection.safeguardingPartner} colors={colors} />
          ) : null}
          {moneyProtection.escrowPartner ? (
            <InfoRow label={t('dossier.fields.escrowPartner')} value={moneyProtection.escrowPartner} colors={colors} />
          ) : null}
          {moneyProtection.buyerProtection != null && (
            <InfoRow
              label={t('dossier.fields.buyerProtection')}
              value={moneyProtection.buyerProtection ? t('dossier.values.included') : t('dossier.values.notIncluded')}
              colors={colors}
            />
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Space.md,
  },
  section: {
    gap: Space.sm,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'transparent',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  sectionTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    flex: 1,
  },
  badge: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.full,
  },
  badgeText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Space.md,
  },
  infoLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    flexShrink: 0,
  },
  infoValue: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    textAlign: 'right',
    flex: 1,
  },
  infoValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    flex: 1,
    justifyContent: 'flex-end',
  },
  // Provenance timeline
  provenanceTimeline: {
    gap: Space.sm,
  },
  provenanceItem: {
    flexDirection: 'row',
    gap: Space.sm,
  },
  provenanceDot: {
    width: 6,
    height: 6,
    borderRadius: Radius.sm,
    marginTop: Space.xsSm,
  },
  provenanceContent: {
    flex: 1,
    gap: Space.xxs,
  },
  provenanceEvent: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  provenanceDate: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  provenanceNote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xxs,
  },
  // Appraisal
  appraisalValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Space.sm,
  },
  // The GBP appraisal value — same price-list metrics CoOwnNumericText's
  // size="priceList" preset applies (TypographyV2.priceList, tabular figures),
  // because the £ string replaces that component on the GBP branch.
  appraisalValue: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  appraisalDate: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
});

export default CoOwnAssetDossier;
