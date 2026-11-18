import React, { useCallback, useMemo } from 'react';
import {
  AnimatedPressable } from '../components/AnimatedPressable';
import {
  View,
  Text,
  StyleSheet,
  Linking,
  Share
} from 'react-native';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppIcon } from '../components/common/AppIcon';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useStore } from '../store/useStore';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { Space, Radius, LetterSpacing, Stroke, Control, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { fetchReferralCode, fetchReferralHistory, fetchReferralStats } from '../services/referralsApi';
import { readerLocale } from '../utils/readerLocale';
import { IconSize } from '../theme/iconTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'InviteFriends'>;

type AppTFunction = ReturnType<typeof useAppTranslation>['t'];

const STATUS_KEYS: Record<string, string> = {
  invited: 'status.invited',
  joined: 'status.joined',
  completed: 'status.completed',
  rewarded: 'status.rewarded',
};

const TIER_KEYS: Record<string, string> = {
  gold: 'tier.gold',
  silver: 'tier.silver',
};

function keyedLabel(map: Record<string, string>, value: string, t: AppTFunction): string {
  const key = map[value];
  return key ? t(key) : value;
}

interface ReferralHistoryItem {
  id: string;
  inviteeName: string | null;
  inviteeHandle: string | null;
  invitedAt: string;
  joinedAt: string | null;
  status: 'invited' | 'joined' | 'completed' | 'rewarded';
  rewardAmount: number | null;
}

export default function InviteFriendsScreen({ navigation }: Props) {
  const currentUser = useStore((s) => s.currentUser);
  const { show } = useToast();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('referrals');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();

  const ACCENT = colors.brand;
  const CARD = colors.surface;
  const CARD_ALT = colors.surfaceAlt;
  const BORDER = colors.border;
  const MUTED = colors.textMuted;
  const TEXT = colors.textPrimary;
  const SUCCESS = colors.successText;

  // Server-owned referral code — a client-derived code cannot attribute
  // signups, so there is no honest fallback value. When the fetch fails the
  // code section shows an unavailable state instead of a fake code.
  const [referralCode, setReferralCode] = React.useState<string | null>(null);
  const [codeUnavailable, setCodeUnavailable] = React.useState(false);

  React.useEffect(() => {
    if (!currentUser?.id) return;
    let mounted = true;
    setCodeUnavailable(false);
    fetchReferralCode(currentUser.id)
      .then((data) => {
        if (mounted) setReferralCode(data.code);
      })
      .catch(() => {
        if (mounted) setCodeUnavailable(true);
      });
    return () => { mounted = false; };
  }, [currentUser?.id]);

  const inviteLink = referralCode ? `https://thryftverse.com/invite/${referralCode}` : null;

  // Fetch referral stats from backend. Per AGENTS.md §6 (truthful UI), a
  // backend failure must NOT silently show fabricated zeros — the screen
  // surfaces a "Stats unavailable" state instead (research §5, defect at
  // InviteFriendsScreen.tsx:63-76).
  const [referralStats, setReferralStats] = React.useState({
    invited: 0,
    joined: 0,
    rewarded: 0,
    creditsBalance: 0 });
  const [statsUnavailable, setStatsUnavailable] = React.useState(false);

  const [referralHistory, setReferralHistory] = React.useState<ReferralHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = React.useState(false);
  const [historyUnavailable, setHistoryUnavailable] = React.useState(false);

  React.useEffect(() => {
    if (!currentUser?.id) return;
    let mounted = true;
    setStatsUnavailable(false);
    fetchReferralStats(currentUser.id)
      .then((data) => {
        if (!mounted) return;
        setReferralStats({
          invited: data.invited ?? 0,
          joined: data.joined ?? 0,
          rewarded: data.rewarded ?? 0,
          creditsBalance: data.creditsBalance ?? 0 });
      })
      .catch(() => {
        if (mounted) setStatsUnavailable(true);
      });
    return () => { mounted = false; };
  }, [currentUser?.id]);

  React.useEffect(() => {
    if (!currentUser?.id) return;
    let mounted = true;
    setHistoryLoading(true);
    setHistoryUnavailable(false);
    fetchReferralHistory(currentUser.id)
      .then((data) => {
        if (!mounted) return;
        setHistoryLoading(false);
        if (!Array.isArray(data.items)) {
          setHistoryUnavailable(true);
          return;
        }
        // Shares are not server-observable, so every row is an attributed
        // join: joinedAt doubles as the display date, rewardAmount is null
        // until a reward ledger exists.
        setReferralHistory(data.items.slice(0, 20).map((item) => ({
          id: item.id,
          inviteeName: null,
          inviteeHandle: item.username,
          invitedAt: item.joinedAt,
          joinedAt: item.joinedAt,
          status: 'joined',
          rewardAmount: null,
        })));
      })
      .catch(() => {
        if (mounted) {
          setHistoryLoading(false);
          setHistoryUnavailable(true);
        }
      });
    return () => { mounted = false; };
  }, [currentUser?.id]);

  // Loyalty tier derived from referral activity.
  // Per AGENTS.md §11, we do NOT fabricate a "Bronze Member" tier for users
  // with zero referrals — the tier is only shown when actually earned.
  const loyaltyTier = useMemo<{ tierKey: string; nextTierKey: string | null; icon: React.ComponentProps<typeof Ionicons>['name']; color: string; nextThreshold: number | null; progress: number } | null>(() => {
    const { rewarded } = referralStats;
    if (rewarded >= 10) return { tierKey: 'gold', nextTierKey: null, icon: 'trophy', color: ACCENT, nextThreshold: null, progress: 100 };
    if (rewarded >= 3) return { tierKey: 'silver', nextTierKey: 'gold', icon: 'medal', color: MUTED, nextThreshold: 10, progress: (rewarded / 10) * 100 };
    return null;
  }, [referralStats.rewarded, ACCENT, MUTED, BORDER]);

  const hasReferrals =
    referralStats.invited > 0 ||
    referralStats.joined > 0 ||
    referralStats.rewarded > 0 ||
    referralStats.creditsBalance > 0;

  const shareMessage = referralCode && inviteLink
    ? t('shareMessage', { code: referralCode, link: inviteLink })
    : null;

  const handleShare = async () => {
    if (!shareMessage) return;
    try {
      await Share.share({
        message: shareMessage,
        title: t('shareTitle') });
    } catch {}
  };

  // Channel-specific shares must do what their label claims: WhatsApp gets
  // its real deep link, Email a mailto draft. Instagram is dropped — it has
  // no text-share scheme, so an icon that silently opened the system sheet
  // would be a dead affordance. Each falls back to the system share sheet
  // when the app is not installed.
  const handleWhatsAppShare = async () => {
    if (!shareMessage) return;
    try {
      const url = `whatsapp://send?text=${encodeURIComponent(shareMessage)}`;
      if (await Linking.canOpenURL(url)) {
        await Linking.openURL(url);
        return;
      }
    } catch {}
    await handleShare();
  };

  const handleEmailShare = async () => {
    if (!shareMessage) return;
    try {
      const url = `mailto:?subject=${encodeURIComponent(t('emailSubject'))}&body=${encodeURIComponent(shareMessage)}`;
      await Linking.openURL(url);
      return;
    } catch {}
    await handleShare();
  };

  const handleCopyLink = React.useCallback(async () => {
    if (!inviteLink) return;
    await Clipboard.setStringAsync(inviteLink);
    show(t('toasts.linkCopied'), 'success');
  }, [inviteLink, show, t]);

  const handleCopyCode = React.useCallback(async () => {
    if (!referralCode) return;
    await Clipboard.setStringAsync(referralCode);
    show(t('toasts.codeCopied'), 'success');
  }, [referralCode, show, t]);

  const renderReferralItem = useCallback<ListRenderItem<ReferralHistoryItem>>(
    ({ item, index }) => {
      const name = item.inviteeName || item.inviteeHandle || t('anonymous');
      const dateLabel = new Date(item.invitedAt).toLocaleDateString(readerLocale(), {
        day: '2-digit',
        month: 'short' });
      const badgeStyle =
        item.status === 'invited' ? styles.badgeMuted :
        item.status === 'joined' ? styles.badgeBrand :
        styles.badgeSuccess;
      const badgeText =
        item.status === 'invited' ? styles.badgeMutedText :
        item.status === 'joined' ? styles.badgeBrandText :
        styles.badgeSuccessText;
      const label = keyedLabel(STATUS_KEYS, item.status, t);
      return (
        <View style={[styles.historyRow, index < referralHistory.length - 1 && styles.historyRowBordered]}>
          <View style={styles.historyInfo}>
            <Text style={styles.historyName} numberOfLines={1}>{name}</Text>
            <Text style={styles.historyDate}>{dateLabel}</Text>
          </View>
          <View style={[styles.badge, badgeStyle]}>
            <Text style={[styles.badgeText, badgeText]}>{label}</Text>
          </View>
        </View>
      );
    },
    [styles, referralHistory.length, t]
  );

  const referralKeyExtractor = useCallback(
    (item: ReferralHistoryItem) => item.id,
    []
  );

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('title')} onBack={() => navigation.goBack()} />}
      contentStyle={styles.content}
    >
      {/* Hero — flat, no card */}
      <View style={styles.heroWrap}>
        <Text style={styles.heroTitle}>{t('heroTitle')}</Text>
        <Text style={styles.heroSubtitle}>
          {t('heroSubtitle')}
        </Text>
      </View>

      {/* Referral Code */}
      <View style={styles.flatSection}>
        <Text style={styles.sectionLabel}>{t('codeLabel')}</Text>
        {codeUnavailable ? (
          <View style={styles.statsUnavailableRow}>
            <AppIcon name="cloud-offline-outline" size="md" color={MUTED} decorative />
            <Text style={styles.statsUnavailableText}>
              {t('codeUnavailable')}
            </Text>
          </View>
        ) : (
          <View style={styles.codeRow}>
            <Text style={styles.codeText}>{referralCode ?? '—'}</Text>
            {referralCode ? (
              <AnimatedPressable style={styles.copyBtn} onPress={() => void handleCopyCode()} accessibilityLabel={t('copyCodeA11y')} accessibilityRole="button">
                <AppIcon name="copy-outline" size="compact" color={ACCENT} decorative />
                <Text style={styles.copyText}>{t('copy')}</Text>
              </AnimatedPressable>
            ) : null}
          </View>
        )}
      </View>

      {/* Share Link */}
      {inviteLink ? (
        <View style={styles.flatSection}>
          <Text style={styles.sectionLabel}>{t('linkLabel')}</Text>
          <View style={styles.linkRow}>
            <Text style={styles.linkText} numberOfLines={1}>
              {inviteLink}
            </Text>
            <AnimatedPressable style={styles.copyBtn} onPress={() => void handleCopyLink()} accessibilityLabel={t('copyLinkA11y')} accessibilityRole="button">
              <AppIcon name="copy-outline" size="compact" color={ACCENT} decorative />
              <Text style={styles.copyText}>{t('copy')}</Text>
            </AnimatedPressable>
          </View>
        </View>
      ) : null}

      {/* Share Options — only useful once a real code exists. Every
          affordance does what its label claims (deep link / mailto /
          clipboard / system sheet). */}
      {referralCode ? (
      <View>
        <View style={styles.shareRow}>
          {([
            { icon: 'logo-whatsapp', label: t('share.whatsapp'), color: '#25D366', onPress: handleWhatsAppShare, a11y: t('share.whatsappA11y') },
            { icon: 'mail-outline', label: t('share.email'), color: ACCENT, onPress: handleEmailShare, a11y: t('share.emailA11y') },
            { icon: 'link-outline', label: t('share.copyLink'), color: MUTED, onPress: () => void handleCopyLink(), a11y: t('share.copyLinkA11y') },
            { icon: 'share-social-outline', label: t('share.more'), color: MUTED, onPress: handleShare, a11y: t('share.moreA11y') },
          ] as Array<{ icon: React.ComponentProps<typeof Ionicons>['name']; label: string; color: string; onPress: () => void; a11y: string }>).map(s => (
            <AnimatedPressable key={s.label} style={styles.shareIconBtn} onPress={s.onPress} accessibilityLabel={s.a11y} accessibilityRole="button" hitSlop={HitSlop.around(IconSize.lg)}>
              <AppIcon name={s.icon} size="lg" color={s.color} decorative />
              <Text style={styles.shareIconLabel}>{s.label}</Text>
            </AnimatedPressable>
          ))}
        </View>
      </View>
      ) : null}

      {/* Rewards Summary */}
      <View style={styles.flatSection}>
        <View style={styles.rewardsHeader}>
          <AppIcon name="ribbon-outline" size="compact" color={ACCENT} decorative />
          <Text style={styles.rewardsTitle}>{t('rewardsTitle')}</Text>
        </View>
        {statsUnavailable ? (
          <View style={styles.statsUnavailableRow}>
            <AppIcon name="cloud-offline-outline" size="md" color={MUTED} decorative />
            <Text style={styles.statsUnavailableText}>
              {t('statsUnavailable')}
            </Text>
          </View>
        ) : !hasReferrals ? (
          <View style={styles.statsUnavailableRow}>
            <AppIcon concept="people" size="md" color={MUTED} decorative />
            <Text style={styles.statsUnavailableText}>
              {t('noReferrals')}
            </Text>
          </View>
        ) : (
          <View style={styles.statsRow}>
            <View style={styles.statCell}>
              <Text style={styles.statValue}>{referralStats.invited}</Text>
              <Text style={styles.statLabel}>{t('statInvited')}</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statCell}>
              <Text style={styles.statValue}>{referralStats.joined}</Text>
              <Text style={styles.statLabel}>{t('statJoined')}</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statCell}>
              <Text style={[styles.statValue, { color: SUCCESS }]}>{referralStats.rewarded}</Text>
              <Text style={styles.statLabel}>{t('statRewarded')}</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statCell}>
              <Text style={[styles.statValue, { color: ACCENT }]}>{formatFromFiat(referralStats.creditsBalance, 'GBP')}</Text>
              <Text style={styles.statLabel}>{t('statCredits')}</Text>
            </View>
          </View>
        )}
        <Text style={styles.rewardsFootnote}>
          {t('rewardsFootnote')}
        </Text>
      </View>

      {/* Referral History */}
      {historyUnavailable ? (
        <View style={styles.flatSection}>
          <View style={styles.rewardsHeader}>
            <AppIcon concept="pending" size="compact" color={ACCENT} decorative />
            <Text style={styles.rewardsTitle}>{t('historyTitle')}</Text>
          </View>
          <View style={styles.statsUnavailableRow}>
            <AppIcon name="cloud-offline-outline" size="md" color={MUTED} decorative />
            <Text style={styles.statsUnavailableText}>
              {t('historyUnavailable')}
            </Text>
          </View>
        </View>
      ) : referralHistory.length > 0 ? (
        <View style={styles.flatSection}>
          <View style={styles.rewardsHeader}>
            <AppIcon concept="pending" size="compact" color={ACCENT} decorative />
            <Text style={styles.rewardsTitle}>{t('historyTitle')}</Text>
          </View>
          <FlashList
            data={referralHistory}
            scrollEnabled={false}
            keyExtractor={referralKeyExtractor}
            renderItem={renderReferralItem}
            drawDistance={250}
          />
        </View>
      ) : null}

      {/* Loyalty Tier — tier is derived from referral activity only.
          Per AGENTS.md §11, the tier badge is only shown when actually earned.
          We do NOT fabricate a "Bronze Member" tier for zero referrals, and we
          do NOT fabricate perks (reduced fees, priority support, exclusive
          drops) that the backend does not actually provide. */}
      {loyaltyTier && (
        <View style={styles.flatSection}>
          <View style={styles.loyaltyHeader}>
            <AppIcon name={loyaltyTier.icon} size="lg" color={loyaltyTier.color} decorative />
            <View style={styles.loyaltyInfo}>
              <Text style={styles.loyaltyTierName}>{t('tier.member', { tier: keyedLabel(TIER_KEYS, loyaltyTier.tierKey, t) })}</Text>
              <Text style={styles.loyaltySubtext}>
                {loyaltyTier.nextThreshold && loyaltyTier.nextTierKey
                  ? t('tier.next', { count: loyaltyTier.nextThreshold - referralStats.rewarded, tier: keyedLabel(TIER_KEYS, loyaltyTier.nextTierKey, t) })
                  : t('tier.highest')}
              </Text>
            </View>
          </View>
          <View style={styles.loyaltyProgressTrack}>
            <View style={[styles.loyaltyProgressFill, { width: `${Math.min(loyaltyTier.progress, 100)}%`, backgroundColor: loyaltyTier.color }]} />
          </View>
          <Text style={styles.loyaltyFootnote}>
            {t('tier.footnote')}
          </Text>
        </View>
      )}

      {/* How it works */}
      <View style={styles.flatSection}>
        <Text style={styles.sectionLabel}>{t('howItWorks')}</Text>
        {([
          { icon: 'share-outline', text: t('steps.share') },
          { icon: 'person-add-outline', text: t('steps.signup') },
          { icon: 'bag-handle-outline', text: t('steps.list') },
          { icon: 'gift-outline', text: t('steps.earn') },
        ] as Array<{ icon: React.ComponentProps<typeof Ionicons>['name']; text: string }>).map((step, i) => (
          <View key={i} style={[styles.stepRow, i < 3 && styles.stepRowBordered]}>
            <AppIcon name={step.icon} size="md" color={ACCENT} decorative />
            <Text style={styles.stepText}>{step.text}</Text>
          </View>
        ))}
      </View>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    content: { padding: Space.lg },
    flatSection: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      paddingTop: Space.lg,
      marginBottom: Space.lg },
    heroWrap: {
      marginBottom: Space.xl },
    heroTitle: {
      fontSize: TypographyV2.screenTitle.size,
      lineHeight: TypographyV2.screenTitle.lineHeight,
      letterSpacing: TypographyV2.screenTitle.letterSpacing,
      fontFamily: TypographyV2.screenTitle.fontFamily,
      color: colors.textPrimary,
      marginBottom: Space.sm },
    heroSubtitle: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      letterSpacing: TypographyV2.body.letterSpacing,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textMuted,
      textAlign: 'center' },
    sectionLabel: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: LetterSpacing.caps,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      textTransform: 'uppercase',
      marginBottom: Space.sm,
      marginLeft: Space.xs },
    section: { marginBottom: Space.lg },
    codeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.sm },
    codeText: {
      fontSize: TypographyV2.screenTitle.size,
      lineHeight: TypographyV2.screenTitle.lineHeight,
      letterSpacing: Space.xxs,
      fontFamily: TypographyV2.screenTitle.fontFamily,
      color: colors.textPrimary },
    linkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: Space.sm },
    linkText: {
      flex: 1,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      letterSpacing: TypographyV2.body.letterSpacing,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textMuted },
    copyBtn: { flexDirection: 'row', alignItems: 'center', gap: Space.xs },
    copyText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.brand },
    shareRow: {
      flexDirection: 'row',
      justifyContent: 'space-around',
      marginBottom: Space.xl },
    shareIconBtn: { alignItems: 'center', gap: Space.xsSm },
    shareIconLabel: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    rewardsHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      marginBottom: Space.md },
    rewardsTitle: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary },
    statsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: Space.md },
    statCell: {
      flex: 1,
      alignItems: 'center',
      gap: Space.xxs },
    statValue: {
      fontSize: TypographyV2.screenTitle.size,
      lineHeight: TypographyV2.screenTitle.lineHeight,
      fontFamily: TypographyV2.screenTitle.fontFamily,
      color: colors.textPrimary },
    statLabel: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    statDivider: {
      width: Stroke.standard,
      height: Space.xl + Space.xs,
      backgroundColor: colors.border },
    rewardsFootnote: {
      fontSize: TypographyV2.metaCopy.size,
      lineHeight: TypographyV2.metaCopy.lineHeight,
      fontFamily: TypographyV2.metaCopy.fontFamily,
      color: colors.textMuted },
    loyaltyHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      marginBottom: Space.md },
    loyaltyIconWrap: {
      width: Space.xl + Space.xl - 4,
      height: Space.xl + Space.xl - 4,
      borderRadius: Radius.xxl,
      borderWidth: Stroke.emphasis,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceAlt },
    loyaltyInfo: {
      flex: 1,
      gap: Space.xxs },
    loyaltyTierName: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      color: colors.textPrimary },
    loyaltySubtext: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    loyaltyProgressTrack: {
      height: Space.xsSm,
      borderRadius: Radius.sm,
      backgroundColor: colors.border,
      marginBottom: Space.md,
      overflow: 'hidden' },
    loyaltyProgressFill: {
      height: '100%',
      borderRadius: Radius.sm },
    loyaltyFootnote: {
      fontSize: TypographyV2.metaCopy.size,
      lineHeight: TypographyV2.metaCopy.lineHeight,
      fontFamily: TypographyV2.metaCopy.fontFamily,
      color: colors.textMuted },
    statsUnavailableRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.md },
    statsUnavailableText: {
      flex: 1,
      fontSize: TypographyV2.metaCopy.size,
      lineHeight: TypographyV2.metaCopy.lineHeight,
      fontFamily: TypographyV2.metaCopy.fontFamily,
      color: colors.textMuted },
    stepRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.sm },
    stepRowBordered: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    stepIconWrap: {
      width: Control.chromeCompact,
      height: Space.xl + Space.xs,
      borderRadius: Radius.xl,
      backgroundColor: colors.brandSubtle,
      alignItems: 'center',
      justifyContent: 'center' },
    stepText: {
      flex: 1,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary },
    historyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.md },
    historyRowBordered: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    historyInfo: {
      flex: 1,
      gap: Space.xxs,
      marginRight: Space.sm },
    historyName: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary },
    historyDate: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    badge: {
      paddingVertical: Space.xxs,
      paddingHorizontal: Space.sm,
      borderRadius: Radius.sm },
    badgeText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
      fontFamily: TypographyV2.meta.fontFamily },
    badgeMuted: {
      // Neutral muted fill — surfaceAlt is the semantic subtle-surface
      // token (same mapping resolveStatusSubtleColor uses for 'muted').
      backgroundColor: colors.surfaceAlt },
    badgeMutedText: {
      color: colors.textMuted },
    badgeBrand: {
      backgroundColor: colors.brandSubtle },
    badgeBrandText: {
      color: colors.brand },
    badgeSuccess: {
      backgroundColor: colors.successSubtle },
    badgeSuccessText: {
      color: colors.successText } });
}