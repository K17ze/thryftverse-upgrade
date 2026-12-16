import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import {
  resolveEmailRowKeys,
  resolveIdentityRowKeys,
  type EmailVerificationSendState,
  type KycStatusValue,
} from '../../domain/verification';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';

const MIN_TOUCH_TARGET = 44;

export interface VerificationStatusSectionProps {
  emailVerified: boolean;
  kycVerified: boolean;
  kycStatus?: KycStatusValue | null;
  onStartKyc?: () => void;
  /** Sends the email-verification link — the email row's action while
   *  the address is unverified. Omitted: the row stays a status read. */
  onSendVerificationEmail?: () => void;
  /** Lifecycle of that action — drives the row's honest copy (only the
   *  'sent' state may claim an inbox). */
  verificationSendState?: EmailVerificationSendState;
  /** Resolved failure copy for the send action (rate-limit / offline /
   *  delivery). Rendered in the danger tone over the subtitle slot. */
  verificationSendError?: string;
  /** The pending row's action: opens the full status machine (what is
   *  being checked, the review estimate, the timeline). Without it the
   *  pending row stays a status read — a pending user who started
   *  verification and left must be able to RETURN to an honest wait
   *  state, not a dead "under review" label. */
  onViewPendingStatus?: () => void;
}

interface VerificationRowProps {
  title: string;
  subtitle: string;
  value: string;
  verified: boolean;
  pending?: boolean;
  onPress?: () => void;
  /** Accessible name for the pressable row — defaults to the title. */
  pressLabel?: string;
  /** Renders the subtitle in the danger tone (action failures). */
  subtitleDanger?: boolean;
}

function VerifiedBanner({ verified }: { verified: boolean }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('verification');
  return (
    <View
      style={[
        styles.banner,
        {
          backgroundColor: verified ? colors.brandSubtle : colors.surface,
          borderColor: verified ? colors.brand : colors.border,
        },
      ]}
      accessibilityLiveRegion="polite"
      accessibilityLabel={t(
        verified ? 'banner.verifiedTitle' : 'banner.unverifiedTitle'
      )}
    >
      <AppIcon
        decorative
        name={verified ? 'verified' : 'protection'}
        size="md"
        color={verified ? colors.brand : colors.textMuted}
      />
      <View style={styles.bannerText}>
        <Text
          style={[
            styles.bannerTitle,
            { color: verified ? colors.textPrimary : colors.textSecondary },
          ]}
        >
          {t(verified ? 'banner.verifiedTitle' : 'banner.unverifiedTitle')}
        </Text>
        <Text style={[styles.bannerDesc, { color: colors.textMuted }]}>
          {t(
            verified
              ? 'banner.verifiedDescription'
              : 'banner.unverifiedDescription'
          )}
        </Text>
      </View>
    </View>
  );
}

function VerificationRow({
  title,
  subtitle,
  value,
  verified,
  pending,
  onPress,
  pressLabel,
  subtitleDanger,
}: VerificationRowProps) {
  const { colors } = useAppTheme();

  const content = (
    <View
      style={[
        styles.row,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
      ]}
    >
      <View style={styles.rowLeft}>
        <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>
          {title}
        </Text>
        <Text
          style={[
            styles.rowSubtitle,
            { color: subtitleDanger ? colors.dangerText : colors.textMuted },
          ]}
        >
          {subtitle}
        </Text>
      </View>
      <View
        style={[
          styles.valueBadge,
          {
            backgroundColor: verified
              ? colors.brandSubtle
              : pending
                ? colors.brandSubtle
                : colors.surfaceAlt,
          },
        ]}
      >
        {verified && <AppIcon concept="check" size="micro" color={colors.brand} decorative />}
        {/* 'pending' is an IconConcept (→ 'clock' → time-outline), not a
            SemanticIconName — passing it as `name` rendered a glyph the font
            does not ship. */}
        {pending && <AppIcon concept="pending" size="micro" color={colors.brand} decorative />}
        <Text
          style={[
            styles.valueText,
            {
              color: verified
                ? colors.brand
                : pending
                  ? colors.brand
                  : colors.textSecondary,
            },
          ]}
        >
          {value}
        </Text>
      </View>
    </View>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          { opacity: pressed ? 0.7 : 1, minHeight: MIN_TOUCH_TARGET },
        ]}
        accessibilityRole="button"
        accessibilityLabel={pressLabel ?? title}
      >
        {content}
      </Pressable>
    );
  }

  return content;
}

export function VerificationStatusSection({
  emailVerified,
  kycVerified,
  kycStatus,
  onStartKyc,
  onSendVerificationEmail,
  verificationSendState = 'idle',
  verificationSendError,
  onViewPendingStatus,
}: VerificationStatusSectionProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('verification');

  // Server-confirmed status wins over the derived verified flag so a
  // rejected/expired backend response is rendered as resubmittable —
  // never as a dead "Start" affordance.
  const effectiveStatus = kycStatus ?? (kycVerified ? 'verified' : null);
  const identityActionable =
    effectiveStatus === 'not_started' ||
    effectiveStatus === null ||
    effectiveStatus === 'rejected' ||
    effectiveStatus === 'expired';
  const showIdentityButton = onStartKyc !== undefined && identityActionable;
  const emailKeys = resolveEmailRowKeys(emailVerified, verificationSendState);
  const identityKeys = resolveIdentityRowKeys(effectiveStatus);

  // The email row's action: while unverified the row IS the send control
  // (the same whole-row grammar the identity row uses for Start). While
  // a send is in flight the row is a status read — no double-tap.
  const emailSendable = !emailVerified && onSendVerificationEmail !== undefined;
  const emailRowBusy = verificationSendState === 'sending';
  const showErrorSubtitle = emailSendable && verificationSendState === 'error' && !!verificationSendError;

  // The pending row's action: the full status machine. A pending identity
  // is not actionable (starting a second session while one is in flight is
  // wrong), but it is navigable — the wait state with the review estimate
  // and timeline is the honest surface a returning user lands on.
  const identityPendingViewable =
    effectiveStatus === 'pending' && onViewPendingStatus !== undefined;

  return (
    <View style={styles.container}>
      <VerifiedBanner verified={kycVerified} />

      <VerificationRow
        title={t('steps.emailTitle')}
        subtitle={showErrorSubtitle ? (verificationSendError as string) : t(emailKeys.subtitleKey)}
        value={t(emailKeys.valueKey)}
        verified={emailVerified}
        pending={verificationSendState === 'sending' || verificationSendState === 'sent'}
        onPress={emailSendable && !emailRowBusy ? onSendVerificationEmail : undefined}
        pressLabel={emailSendable ? t('steps.emailSendA11y') : undefined}
        subtitleDanger={showErrorSubtitle}
      />

      <VerificationRow
        title={t('steps.identityTitle')}
        subtitle={t(identityKeys.subtitleKey)}
        value={t(identityKeys.valueKey)}
        verified={effectiveStatus === 'verified'}
        pending={effectiveStatus === 'pending'}
        onPress={showIdentityButton ? onStartKyc : identityPendingViewable ? onViewPendingStatus : undefined}
        pressLabel={identityPendingViewable ? t('steps.identityPendingViewA11y') : undefined}
      />

      <View
        style={[styles.divider, { backgroundColor: colors.borderSubtle }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: Space.lg,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    marginBottom: Space.md,
  },
  bannerText: {
    flex: 1,
  },
  bannerTitle: {
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
  },
  bannerDesc: {
    fontFamily: TypographyV2.caption.fontFamily,
    fontSize: TypographyV2.caption.size,
    lineHeight: TypographyV2.caption.lineHeight,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    marginBottom: Space.sm,
    minHeight: MIN_TOUCH_TARGET,
  },
  rowLeft: {
    flex: 1,
    marginRight: Space.sm,
  },
  rowTitle: {
    fontFamily: TypographyV2.body.fontFamily,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
  },
  rowSubtitle: {
    fontFamily: TypographyV2.caption.fontFamily,
    fontSize: TypographyV2.caption.size,
    lineHeight: TypographyV2.caption.lineHeight,
    marginTop: Space.xxs,
  },
  valueBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.sm,
  },
  valueText: {
    fontFamily: TypographyV2.caption.fontFamily,
    fontSize: TypographyV2.caption.size,
    lineHeight: TypographyV2.caption.lineHeight,
  },
  divider: {
    height: 1,
    marginTop: Space.md,
  },
});
