import React, { useMemo, useState, useCallback } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { BottomSheet } from '../BottomSheet';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { LetterSpacing, Radius, Space, Typography } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useHaptic } from '../../hooks/useHaptic';
import { formatDayLabel } from '../../utils/dateFormat';
import { formatCoOwnIze } from '../../utils/currency';
import type { WalletLedgerItem } from '../../services/walletApi';
import { getLedgerKindMeta, isSupportedLedgerCurrency } from './ledgerViewModels';
import { buildLedgerDetail } from './ledgerDetailViewModels';

interface Props {
  item: WalletLedgerItem | null;
  onClose: () => void;
}

/**
 * Ledger entry detail — Depop TransactionItemView's evidence: icon + badge,
 * header, subtitle, second subtitle and a sign-aware value whose content
 * description announces "negative" rather than hoping the reader speaks the
 * glyph. Ours announces credit/debit explicitly on both the row and here.
 */
export function WalletLedgerDetailSheet({ item, onClose }: Props) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('commerce');
  const { formatFromFiat } = useFormattedPrice();
  const haptic = useHaptic();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const detail = useMemo(() => {
    if (!item) return null;
    // 1ZE amounts go through the shared currency formatter — reader-locale
    // grouping at the ledger's 3-decimal precision — not a bare toFixed,
    // which writes dot-decimal ungrouped for every reader. The sign is kept
    // on the value itself: formatCoOwnIze writes its own minus for a negative
    // balance, and the fiat branch below must not Math.abs() one away.
    const formatAmount = (n: number, asset: string) =>
      asset === '1ZE'
        ? formatCoOwnIze(n, 3)
        : formatFromFiat(n, isSupportedLedgerCurrency(item.currency) ? item.currency : 'GBP', { displayMode: 'fiat' });
    const formatDate = (iso: string) => formatDayLabel(iso);
    return buildLedgerDetail(item, formatAmount, formatDate);
  }, [item, formatFromFiat]);

  const kindInfo = useMemo(() => (item ? getLedgerKindMeta(item.kind) : null), [item]);

  const copyValue = useCallback(async (key: string, value: string) => {
    haptic.selection();
    await Clipboard.setStringAsync(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1600);
  }, [haptic]);

  const directionWord = detail?.direction === 'credit' ? t('wallet.direction.credit') : t('wallet.direction.debit');
  // The header label replaces child announcement, so the chip's state word
  // must ride in the label itself — a state announced only by visible text
  // inside a labelled container is not announced (AGENTS.md §18).
  const statusLabel = detail ? t(`wallet.txDetail.status.${detail.status}`) : null;

  return (
    <BottomSheet visible={item !== null} onDismiss={onClose} snapPoint={0.6} scrollable={false}>
      {item && detail && kindInfo ? (
        <View style={styles.body}>
          {/* Header — icon + badge + signed value, Depop row anatomy */}
          <View
            style={styles.header}
            accessibilityLabel={statusLabel
              ? `${kindInfo.label}, ${directionWord} ${detail.signedAmountDisplay}, ${statusLabel}`
              : `${kindInfo.label}, ${directionWord} ${detail.signedAmountDisplay}`}
          >
            <View
              style={[
                styles.iconWrap,
                { backgroundColor: detail.direction === 'credit' ? colors.successSubtle : colors.surfaceAlt },
              ]}
            >
              <AppIcon
                name={kindInfo.icon}
                size={IconSize.lg}
                color={detail.direction === 'credit' ? 'successText' : 'textPrimary'}
                decorative
              />
            </View>
            <Text style={styles.headerKind}>{detail.kindLabelKey}</Text>
            <Text
              style={[styles.headerAmount, detail.direction === 'credit' && { color: colors.successText }]}
              accessibilityLabel={`${directionWord} ${detail.signedAmountDisplay}`}
            >
              {detail.signedAmountDisplay}
            </Text>
            <View style={styles.statusChip}>
              <Text style={styles.statusChipText}>{statusLabel}</Text>
            </View>
          </View>

          {/* Detail rows — ordered by the view model, never invented */}
          <View style={styles.rows}>
            {detail.rows.map((row) => (
              <View key={row.key} style={styles.row}>
                <Text style={styles.rowLabel}>{t(`wallet.txDetail.${row.labelKey}`)}</Text>
                {row.copyable ? (
                  <Pressable
                    style={styles.rowCopyWrap}
                    onPress={() => void copyValue(row.key, row.value)}
                    accessibilityRole="button"
                    accessibilityLabel={t('wallet.txDetail.copy', { value: row.value })}
                  >
                    <Text style={styles.rowValueMono} numberOfLines={1} ellipsizeMode="middle">
                      {row.value}
                    </Text>
                    <AppIcon
                      decorative
                      name={copiedKey === row.key ? 'checkmark' : 'copy-outline'}
                      size={IconSize.xs}
                      color={copiedKey === row.key ? 'successText' : 'textMuted'}
                    />
                  </Pressable>
                ) : (
                  <Text style={styles.rowValue} numberOfLines={2}>{row.value}</Text>
                )}
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </BottomSheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    body: { paddingBottom: Space.lg },
    header: { alignItems: 'center', paddingVertical: Space.lg, gap: Space.xs },
    iconWrap: {
      width: Space.xxl,
      height: Space.xxl,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: Space.xs },
    headerKind: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: Typography.family.bold,
      color: colors.textPrimary },
    headerAmount: {
      fontSize: TypographyV2.priceHero.size,
      fontFamily: TypographyV2.priceHero.fontFamily,
      fontVariant: ['tabular-nums'],
      color: colors.textPrimary },
    statusChip: {
      marginTop: Space.xs,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xxs,
      borderRadius: Radius.full,
      backgroundColor: colors.brandSubtle },
    statusChipText: {
      fontSize: TypographyV2.label.size,
      fontFamily: Typography.family.semibold,
      color: colors.brand,
      letterSpacing: LetterSpacing.caps,
      textTransform: 'uppercase' },
    rows: { paddingHorizontal: Space.md, gap: 0 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.sm,
      gap: Space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle },
    rowLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    rowValue: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.semibold,
      color: colors.textPrimary,
      textAlign: 'right' },
    rowCopyWrap: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: Space.xs },
    rowValueMono: {
      flexShrink: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.regular,
      fontVariant: ['tabular-nums'],
      color: colors.textPrimary },
  });
}
