import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useToast } from '../../context/ToastContext';
import { parseApiError } from '../../lib/apiClient';
import {
  confirmPickupHandover,
  getPickupHandover,
  type PickupHandoverState,
} from '../../services/commerceApi';
import { AppButton } from '../ui/AppButton';
import { useAppTheme } from '../../theme/ThemeContext';
import { Radius, Space, Control, LetterSpacing } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  orderId: string;
  isBuyer: boolean;
  /** Terminal/cancelled orders have no handover to do — the card stays away. */
  hidden?: boolean;
  /** Fires after a successful confirmation so the screen repaints from the server. */
  onConfirmed?: () => void;
}

/**
 * Code-verified in-person handover for local-pickup orders (eBay
 * secure-local-pickup grammar — OBSERVED via REA on eBay Android 6.279.0.1:
 * BuyerShowCodeActivity / SellerValidateCodeActivity).
 *
 *   Buyer, order paid   → the code, shown large, with what it is for.
 *   Seller, order paid  → type the code the buyer shows to complete the order.
 *   Either side         → the quiet confirmed fact once it happened.
 *
 * Fail-closed: renders ONLY for a pickup-eligible order (the backend answers
 * 409 NOT_A_PICKUP_ORDER and this self-hides) and a load failure hides the
 * card rather than showing a control that cannot work. Nothing here can mark
 * an order handed over without the server-side code matching.
 */
export function OrderPickupHandoverSection({ orderId, isBuyer, hidden, onConfirmed }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');
  const { show } = useToast();
  // undefined = loading; null = self-hidden (409 / load failure).
  const [state, setState] = useState<PickupHandoverState | null | undefined>(undefined);
  const [codeInput, setCodeInput] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await getPickupHandover(orderId);
      setState(next);
    } catch {
      // A read that never succeeded is not a pickup order to the user —
      // the card stays away instead of guessing.
      setState(null);
    }
  }, [orderId]);

  useEffect(() => {
    if (hidden) {
      setState(null);
      return;
    }
    void load();
  }, [hidden, load]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        section: {
          paddingHorizontal: Space.md,
          paddingVertical: Space.smMd,
        },
        title: {
          ...TypographyV2.itemTitle,
          color: colors.textPrimary,
        },
        detail: {
          ...TypographyV2.body,
          color: colors.textMuted,
          marginTop: Space.xs,
        },
        code: {
          ...TypographyV2.itemTitle,
          color: colors.textPrimary,
          // Uppercase code surface — the adoption wave's rule: uppercase gets
          // the measured caps curve, nothing else.
          letterSpacing: LetterSpacing.caps,
          marginTop: Space.sm,
        },
        row: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Space.sm,
          marginTop: Space.smMd,
        },
        input: {
          flex: 1,
          minHeight: Control.row,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: Radius.md,
          paddingHorizontal: Space.smMd,
          color: colors.textPrimary,
          // Uppercase code entry (autoCapitalize=characters + toUpperCase).
          letterSpacing: LetterSpacing.caps,
        },
        failure: {
          ...TypographyV2.body,
          color: colors.dangerText,
          marginTop: Space.xs,
        },
      }),
    [colors],
  );

  if (hidden || !state) return null;

  const confirmed = Boolean(state.confirmedAt);
  const awaiting = state.status === 'paid';
  // An unpaid order has not ENTERED the collection stage — the code is
  // issued once the order is paid. "Moved on" / "window closed" would
  // misstate the order's actual position (web card parity).
  const unpaid = state.status === 'created';

  const confirm = async () => {
    const code = codeInput.trim();
    if (!code || confirming) return;
    setConfirming(true);
    setFailure(null);
    try {
      await confirmPickupHandover(orderId, code);
      show(t('pickup.handoverConfirmed'), 'success');
      setCodeInput('');
      // Repaint from the server's answer, not a local guess.
      await load();
      onConfirmed?.();
    } catch (err) {
      // Unknown-outcome discipline: a dropped response is not a success.
      // The input keeps the code so the seller can retry the same string.
      const parsed = parseApiError(err, t('pickup.confirmFailed'));
      setFailure(parsed.message);
    } finally {
      setConfirming(false);
    }
  };

  return (
    <View style={styles.section}>
      <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {t('pickup.title')}
      </Text>

      {confirmed ? (
        <Text style={styles.detail} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {t('pickup.confirmedLine')}
        </Text>
      ) : isBuyer ? (
        awaiting ? (
          state.code ? (
            <View>
              <Text style={styles.detail} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {t('pickup.buyerInstructions')}
              </Text>
              <Text
                style={styles.code}
                selectable
                maxFontSizeMultiplier={MAX_FONT_SCALE.content}
                accessibilityLabel={t('pickup.codeLabel')}
              >
                {state.code}
              </Text>
            </View>
          ) : (
            <Text style={styles.detail} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {t('pickup.codePending')}
            </Text>
          )
        ) : (
          <Text style={styles.detail} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {unpaid ? t('pickup.codeIssuedAfterPayment') : t('pickup.movedOn')}
          </Text>
        )
      ) : awaiting ? (
        <View>
          <Text style={styles.detail} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('pickup.sellerInstructions')}
          </Text>
          <View style={styles.row}>
            <TextInput
              style={styles.input}
              value={codeInput}
              onChangeText={(text) => setCodeInput(text.toUpperCase())}
              placeholder={t('pickup.codePlaceholder')}
              placeholderTextColor={colors.textMuted}
              autoCapitalize="characters"
              autoCorrect={false}
              accessibilityLabel={t('pickup.codePlaceholder')}
            />
            <AppButton
              title={t('pickup.confirm')}
              variant="primary"
              size="md"
              disabled={codeInput.trim().length < 4}
              loading={confirming}
              onPress={() => void confirm()}
              accessibilityLabel={t('pickup.confirm')}
            />
          </View>
          {failure ? (
            <Text style={styles.failure} accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {failure}
            </Text>
          ) : null}
        </View>
      ) : (
        <Text style={styles.detail} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {unpaid ? t('pickup.windowOpensAfterPayment') : t('pickup.movedOn')}
        </Text>
      )}
    </View>
  );
}