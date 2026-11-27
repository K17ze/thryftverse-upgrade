/**
 * CoOwnConciergeCTA — RFQ / concierge path for thin markets.
 *
 * When a market is thin (no opposite side, no recent trades, or
 * wide spread), the one-tap Buy/Sell is replaced by a concierge CTA.
 * This prevents implying liquidity that doesn't exist (source §6.9,
 * §11, doc 07 §1.5).
 *
 * The CTA offers two paths:
 * 1. Request quote — for a specific size
 * 2. Join auction — if a call auction is scheduled
 *
 * See docs/coown/flagship-exchange-upgrade/09 Phase 6 §3 + 07 §1.5.
 */
import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Control, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { haptics } from '../../utils/haptics';
import { IconSize } from '../../theme/iconTokens';

export type ConciergeReason = 'no_opposite_side' | 'wide_spread' | 'no_recent_trades' | 'halted' | 'restricted';

export interface CoOwnConciergeCTAProps {
  /** Why the concierge CTA is shown instead of the normal trade flow. */
  reason: ConciergeReason;
  /** Asset title for context. */
  assetTitle?: string;
  /** Spread label (when reason is wide_spread). */
  spreadLabel?: string;
  /** Last trade age label (when reason is no_recent_trades). */
  lastTradeAgeLabel?: string;
  /** Next auction time label (when available). */
  nextAuctionLabel?: string;
  /** Indicative auction price label. */
  indicativeAuctionPriceLabel?: string;
  /** onPress for "Request quote". */
  onRequestQuote?: () => void;
  /** onPress for "Join auction". */
  onJoinAuction?: () => void;
  /** onPress for "Contact concierge". */
  onContactConcierge?: () => void;
}

/* Reason → header copy. Two key sources, deliberately:
 *   ns: 'state' → the shared state-copy catalogue. `variants.halted` and
 *         `variants.restricted` already say "Trading halted" and "Not eligible
 *         in your region", authored and translated in every shipped locale; this
 *         component carried its own private English copies of the same two
 *         states, which is how two surfaces drift apart in 13 languages.
 *   ns: 'app'   → this namespace, for the three thin-market cases the shared
 *         catalogue does not cover. Those are new English strings and honest
 *         translation debt. */
type ReasonCopy = { ns: 'state' | 'app'; key: string };

const REASON_CONFIG: Record<ConciergeReason, {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: ReasonCopy;
  body: ReasonCopy;
}> = {
  no_opposite_side: {
    title: { ns: 'app', key: 'concierge.noOppositeSideTitle' },
    body: { ns: 'app', key: 'concierge.noOppositeSideBody' },
    icon: 'search-outline',
  },
  wide_spread: {
    title: { ns: 'app', key: 'concierge.wideSpreadTitle' },
    body: { ns: 'app', key: 'concierge.wideSpreadBody' },
    icon: 'swap-horizontal-outline',
  },
  no_recent_trades: {
    title: { ns: 'app', key: 'concierge.noRecentTradesTitle' },
    body: { ns: 'app', key: 'concierge.noRecentTradesBody' },
    icon: 'time-outline',
  },
  halted: {
    title: { ns: 'state', key: 'variants.halted.headline' },
    body: { ns: 'state', key: 'variants.halted.body' },
    icon: 'pause-circle-outline',
  },
  restricted: {
    title: { ns: 'state', key: 'variants.restricted.headline' },
    body: { ns: 'state', key: 'variants.restricted.body' },
    icon: 'lock-closed-outline',
  },
};

export function CoOwnConciergeCTA({
  reason,
  assetTitle,
  spreadLabel,
  lastTradeAgeLabel,
  nextAuctionLabel,
  indicativeAuctionPriceLabel,
  onRequestQuote,
  onJoinAuction,
  onContactConcierge,
}: CoOwnConciergeCTAProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const { t: stateCopy } = useAppTranslation('stateCopy');
  const config = REASON_CONFIG[reason];
  const copy = (slot: ReasonCopy) => (slot.ns === 'state' ? stateCopy(slot.key) : t(slot.key));

  const handleRequestQuote = () => {
    haptics.tap();
    onRequestQuote?.();
  };

  const handleJoinAuction = () => {
    haptics.tap();
    onJoinAuction?.();
  };

  const handleContactConcierge = () => {
    onContactConcierge?.();
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {/* Header */}
      <View style={styles.headerRow}>
        <AppIcon name={config.icon} size="standard" color="brand" decorative />
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2}>
            {copy(config.title)}
          </Text>
          {assetTitle && (
            <Text style={[styles.assetTitle, { color: colors.textMuted }]} numberOfLines={1}>
              {assetTitle}
            </Text>
          )}
        </View>
      </View>

      {/* Message */}
      <Text style={[styles.message, { color: colors.textSecondary }]}>
        {copy(config.body)}
      </Text>

      {/* Context details */}
      {(spreadLabel || lastTradeAgeLabel) && (
        <View style={[styles.contextRow, { borderColor: colors.border }]}>
          {spreadLabel && (
            <View style={styles.contextItem}>
              <Text style={[styles.contextLabel, { color: colors.textMuted }]}>{t('market.spread')}</Text>
              <Text style={[styles.contextValue, { color: colors.textSecondary }]}>{spreadLabel}</Text>
            </View>
          )}
          {lastTradeAgeLabel && (
            <View style={styles.contextItem}>
              <Text style={[styles.contextLabel, { color: colors.textMuted }]}>{t('concierge.lastTradeLabel')}</Text>
              <Text style={[styles.contextValue, { color: colors.textSecondary }]}>{lastTradeAgeLabel}</Text>
            </View>
          )}
        </View>
      )}

      {/* Auction info */}
      {nextAuctionLabel && (
        <View style={[styles.auctionCard, { backgroundColor: colors.warningSubtle, borderColor: colors.warningBorder }]}>
          <View style={styles.auctionHeader}>
            <AppIcon concept="pending" size="xs" color="warningText" decorative />
            <Text style={[styles.auctionTitle, { color: colors.warningText }]}>{t('concierge.nextAuctionTitle')}</Text>
          </View>
          <Text style={[styles.auctionTime, { color: colors.textSecondary }]}>
            {nextAuctionLabel}
          </Text>
          {indicativeAuctionPriceLabel && (
            <Text style={[styles.auctionPrice, { color: colors.textMuted }]}>
              {t('concierge.indicativeUncrossing', { price: indicativeAuctionPriceLabel })}
            </Text>
          )}
        </View>
      )}

      {/* Actions */}
      <View style={styles.actionCol}>
        {onRequestQuote && reason !== 'halted' && reason !== 'restricted' && (
          <Pressable
            onPress={handleRequestQuote}
            style={[styles.primaryBtn, { backgroundColor: colors.brand }]}
            accessibilityRole="button"
            accessibilityLabel={
              assetTitle
                ? t('concierge.requestQuoteA11y', { asset: assetTitle })
                : t('concierge.requestQuoteA11yNoAsset')
            }
          >
            <AppIcon name="chatbubbles-outline" size="sm" color="background" decorative />
            <Text style={[styles.primaryBtnText, { color: colors.background }]}>{t('concierge.requestQuoteAction')}</Text>
          </Pressable>
        )}
        {onJoinAuction && nextAuctionLabel && (
          <Pressable
            onPress={handleJoinAuction}
            style={[styles.secondaryBtn, { borderColor: colors.border }]}
            accessibilityRole="button"
            accessibilityLabel={
              assetTitle
                ? t('concierge.joinAuctionA11y', { asset: assetTitle })
                : t('concierge.joinAuctionA11yNoAsset')
            }
          >
            <AppIcon concept="people" size="sm" color="textPrimary" decorative />
            <Text style={[styles.secondaryBtnText, { color: colors.textPrimary }]}>{t('concierge.joinAuctionAction')}</Text>
          </Pressable>
        )}
        {onContactConcierge && (
          <AnimatedPressable
            onPress={handleContactConcierge}
            style={styles.conciergeRow}
            accessibilityRole="button"
            accessibilityLabel={t('concierge.contactAction')}
            scaleValue={0.98}
            hapticFeedback="light"
          >
            <AppIcon name="headset-outline" size="xs" color="textSecondary" decorative />
            <Text style={[styles.conciergeText, { color: colors.textSecondary }]}>
              {t('concierge.contactAction')}
            </Text>
            <AppIcon concept="forward" size={IconSize.xs} color="textMuted" decorative />
          </AnimatedPressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
    gap: Space.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
  },
  headerText: {
    flex: 1,
    gap: Space.xxs,
  },
  title: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  assetTitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  message: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing,
  },
  contextRow: {
    flexDirection: 'row',
    gap: Space.lg,
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  contextItem: {
    gap: Space.xxs,
  },
  contextLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
  },
  contextValue: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  auctionCard: {
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    padding: Space.sm,
    gap: Space.xs,
  },
  auctionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  auctionTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  auctionTime: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  auctionPrice: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  actionCol: {
    gap: Space.sm,
    marginTop: Space.xs,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    minHeight: Control.row,
    paddingVertical: Space.smMd,
    borderRadius: Radius.md,
  },
  primaryBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    minHeight: Control.row,
    paddingVertical: Space.smPlus,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
  },
  secondaryBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  conciergeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    paddingVertical: Space.sm,
    minHeight: Control.row,
  },
  conciergeText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
});

export default CoOwnConciergeCTA;
