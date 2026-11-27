import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import {
  AddressCollectionMode,
  CollectionMode,
  initPaymentSheet,
  PaymentSheetError,
  presentPaymentSheet } from '@stripe/stripe-react-native';
import { BottomSheet } from '../BottomSheet';
import { AnimatedPressable } from '../AnimatedPressable';
import { useStore } from '../../store/useStore';
import { useToast } from '../../context/ToastContext';
import { createStripeSetupSheet } from '../../services/commerceApi';
import {
  getUserCountryCapabilities,
  type UserCountryCapabilities } from '../../services/capabilitiesApi';
import {
  formatCountryPolicyScope,
  isPaymentMethodAllowed } from '../../utils/capabilityPolicy';
import { parseApiError } from '../../lib/apiClient';
import { createStableId } from '../../utils/createStableId';
import {
  configureStripeMobile,
  getStripeReturnUrl } from '../../platform/payments/stripeMobile';
import { LetterSpacing, Radius, Space, Typography, RowGeometry } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  visible: boolean;
  onDismiss: () => void;
  onSuccess?: () => void;
}

export function AddCardSheet({ visible, onDismiss, onSuccess }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const haptic = useHaptic();
  const currentUser = useStore((state) => state.currentUser);
  const [isOpeningProvider, setIsOpeningProvider] = useState(false);
  const [countryCapabilities, setCountryCapabilities] =
    useState<UserCountryCapabilities | null>(null);
  const setupIdempotencyKeyRef = useRef(createStableId('setup_method'));
  const { show } = useToast();
  const themed = {
    textPrimary: colors.textPrimary,
    textSecondary: colors.textSecondary,
    textMuted: colors.textMuted,
    brand: colors.brand,
    border: colors.border,
    surface: colors.surface,
    surfaceAlt: colors.surfaceAlt,
    success: colors.successText,
    textInverse: colors.textInverse };
  const styles = useMemo(() => createStyles(themed), [themed]);

  useEffect(() => {
    let cancelled = false;
    if (!visible || !currentUser?.id) return () => undefined;

    void getUserCountryCapabilities(currentUser.id)
      .then((capabilities) => {
        if (!cancelled) setCountryCapabilities(capabilities);
      })
      .catch(() => {
        if (!cancelled) setCountryCapabilities(null);
      });

    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, visible]);

  useEffect(() => {
    if (!visible) {
      setupIdempotencyKeyRef.current = createStableId('setup_method');
    }
  }, [visible]);

  const policyLabel = useMemo(
    () =>
      countryCapabilities
        ? formatCountryPolicyScope(countryCapabilities)
        : null,
    [countryCapabilities]
  );
  const cardAllowed = isPaymentMethodAllowed(countryCapabilities, 'card');

  const handleOpenStripe = async () => {
    if (isOpeningProvider) return;
    if (!currentUser?.id) {
      show(t('checkout.addCard.signInRequired'), 'error');
      return;
    }
    if (!cardAllowed) {
      show(t('checkout.addCard.policyBlocked'), 'error');
      return;
    }

    setIsOpeningProvider(true);
    haptic.light();
    try {
      const configuration = await createStripeSetupSheet(
        setupIdempotencyKeyRef.current
      );
      await configureStripeMobile(configuration.publishableKey);

      const { error: initializationError } = await initPaymentSheet({
        merchantDisplayName: configuration.merchantDisplayName,
        customerId: configuration.customerId,
        customerSessionClientSecret:
          configuration.customerSessionClientSecret,
        setupIntentClientSecret: configuration.setupIntentClientSecret,
        returnURL: getStripeReturnUrl(),
        allowsDelayedPaymentMethods: false,
        billingDetailsCollectionConfiguration: {
          address: AddressCollectionMode.AUTOMATIC,
          name: CollectionMode.AUTOMATIC } });
      if (initializationError) {
        throw new Error(initializationError.message);
      }

      const { error: presentationError } = await presentPaymentSheet();
      if (presentationError?.code === PaymentSheetError.Canceled) {
        return;
      }
      if (presentationError) {
        throw new Error(presentationError.message);
      }

      haptic.success();
      show(t('checkout.addCard.successToast'), 'success');
      setupIdempotencyKeyRef.current = createStableId('setup_method');
      onDismiss();
      onSuccess?.();
    } catch (error) {
      const parsed = parseApiError(
        error,
        t('checkout.addCard.openError')
      );
      haptic.error();
      show(parsed.message, 'error');
    } finally {
      setIsOpeningProvider(false);
    }
  };

  return (
    <BottomSheet visible={visible} onDismiss={onDismiss} snapPoint={0.58}>
      <View style={styles.header}>
        <View style={styles.providerMark} accessibilityElementsHidden>
          <AppIcon name="card" size="lg" color="brand" decorative />
        </View>
        <Text style={styles.title}>{t('checkout.addCard.title')}</Text>
        <Text style={styles.subtitle}>
          {t('checkout.addCard.subtitle')}
        </Text>
      </View>

      <View style={styles.boundary}>
        <View style={styles.boundaryRow}>
          <AppIcon
            concept="lock"
            size="md"
            color="successText"
            decorative
          />
          <View style={styles.boundaryCopy}>
            <Text style={styles.boundaryTitle}>{t('checkout.addCard.secureEntryTitle')}</Text>
            <Text style={styles.boundaryText}>
              {t('checkout.addCard.secureEntryBody')}
            </Text>
          </View>
        </View>
        <View style={styles.separator} />
        <View style={styles.boundaryRow}>
          <AppIcon
            name="eyeOff"
            size="md"
            color="textSecondary"
            decorative
          />
          <View style={styles.boundaryCopy}>
            <Text style={styles.boundaryTitle}>{t('checkout.addCard.limitedTitle')}</Text>
            <Text style={styles.boundaryText}>
              {t('checkout.addCard.limitedBody')}
            </Text>
          </View>
        </View>
      </View>

      {!cardAllowed ? (
        <View style={styles.blocked} accessibilityRole="alert">
          <Text style={styles.blockedTitle}>
            {t('checkout.addCard.blockedTitle')}
          </Text>
          <Text style={styles.blockedText}>
            {t('checkout.addCard.blockedBody')}
          </Text>
        </View>
      ) : null}

      {policyLabel ? (
        <Text style={styles.policy}>{t('checkout.addCard.policyLine', { policy: policyLabel })}</Text>
      ) : null}

      <AnimatedPressable
        style={[
          styles.primaryAction,
          (!cardAllowed || isOpeningProvider) && styles.primaryActionDisabled,
        ]}
        disabled={!cardAllowed || isOpeningProvider}
        onPress={() => void handleOpenStripe()}
        accessibilityRole="button"
        accessibilityLabel={t('checkout.addCard.actionA11y')}
        accessibilityState={{
          disabled: !cardAllowed || isOpeningProvider,
          busy: isOpeningProvider }}
      >
        {isOpeningProvider ? (
          <ActivityIndicator size="small" color={themed.textInverse} />
        ) : (
          <AppIcon
            name="open-outline"
            size="compact"
            color="textInverse"
            decorative
          />
        )}
        <Text style={styles.primaryActionText}>
          {isOpeningProvider ? t('checkout.addCard.opening') : t('checkout.addCard.action')}
        </Text>
      </AnimatedPressable>
    </BottomSheet>
  );
}

const createStyles = (themed: {
  textPrimary: string; textSecondary: string; textMuted: string;
  brand: string; border: string; surface: string; surfaceAlt: string;
  success: string; textInverse: string;
}) => StyleSheet.create({
  header: {
    alignItems: 'center',
    paddingHorizontal: Space.sm,
    marginBottom: Space.lg },
  providerMark: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Space.md },
  title: {
    color: themed.textPrimary,
    fontFamily: Typography.family.bold,
    fontSize: TypographyV2.screenTitle.size,
    marginBottom: Space.sm,
    textAlign: 'center' },
  subtitle: {
    color: themed.textSecondary,
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    textAlign: 'center' },
  boundary: {
    borderColor: themed.border,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: Space.md,
    overflow: 'hidden' },
  boundaryRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Space.md,
    // RowGeometry.target: this boundary row has no media block, so it declares only the target it must offer
    // and takes its height from its own copy (a title line, a meta line, Space.sm padding). The 68 was a
    // fixed number the content never asked for.
    minHeight: RowGeometry.target,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  boundaryCopy: {
    flex: 1 },
  boundaryTitle: {
    color: themed.textPrimary,
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.body.size,
    marginBottom: Space.xxs },
  boundaryText: {
    color: themed.textSecondary,
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight },
  separator: {
    backgroundColor: themed.border,
    height: StyleSheet.hairlineWidth,
    marginLeft: 54 },
  blocked: {
    backgroundColor: themed.surfaceAlt,
    borderRadius: Radius.md,
    marginBottom: Space.md,
    padding: Space.md },
  blockedTitle: {
    color: themed.textPrimary,
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.body.size,
    marginBottom: Space.xs },
  blockedText: {
    color: themed.textSecondary,
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight },
  policy: {
    color: themed.textMuted,
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    marginBottom: Space.md,
    textAlign: 'center' },
  primaryAction: {
    alignItems: 'center',
    backgroundColor: themed.brand,
    borderRadius: Radius.lg,
    flexDirection: 'row',
    gap: Space.sm,
    justifyContent: 'center',
    minHeight: 54,
    paddingHorizontal: Space.lg },
  primaryActionDisabled: {
    opacity: 0.45 },
  primaryActionText: {
    color: themed.textInverse,
    fontFamily: Typography.family.bold,
    fontSize: TypographyV2.body.size } });
