import React from 'react';
import { Text } from 'react-native';
import { FlagshipState } from '../flagship/FlagshipState';
import { useAppTheme } from '../../theme/ThemeContext';
import { createConvertStyles } from './convertStyles';

interface Props {
  errorMessage: string;
  /** Support correlation id of the request that failed — rendered as a
   *  restrained reference line only when present (fail-closed: null hides
   *  it; a reference is evidence, never decoration). */
  correlationId?: string | null;
  /** True when the failure is the KYC-required compliance denial: the
   *  primary action becomes "Verify identity" (the denial's honest fix)
   *  instead of a retry that cannot change the outcome. */
  requiresIdentityVerification?: boolean;
  onTryAgain: () => void;
  onCancel: () => void;
  /** The verification-flow navigation — required when
   *  requiresIdentityVerification is set. */
  onVerifyIdentity?: () => void;
}

// ERROR STATE — failed conversion with try-again / cancel recovery.
// An area-level failure, not a control-local spinner: the canonical error
// surface owns the icon/title/recovery grammar — the same anatomy
// WalletExchangeScreen's ErrorState renders through FlagshipState.
//
// The KYC-required denial swaps the primary action: retrying a compliance
// gate is futile, so the honest action set here is verify-or-cancel. The
// title stays honest ("Conversion failed" — it did fail); the denial's
// reason travels in the subtitle the backend authored.
export function ConvertErrorStep({
  errorMessage,
  correlationId,
  requiresIdentityVerification = false,
  onTryAgain,
  onCancel,
  onVerifyIdentity,
}: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createConvertStyles(colors), [colors]);

  const primaryLabel = requiresIdentityVerification ? 'Verify identity' : 'Try again';
  const primaryAction = requiresIdentityVerification ? onVerifyIdentity : onTryAgain;

  return (
    <FlagshipState
      variant="error"
      style={styles.centeredStep}
      icon="closeCircle"
      title="Conversion failed"
      subtitle={errorMessage}
      actionLabel={primaryLabel}
      onAction={primaryAction ?? onTryAgain}
      secondaryActionLabel="Cancel"
      onSecondaryAction={onCancel}
    >
      {correlationId ? (
        <Text style={styles.referenceLine} selectable>
          Reference {correlationId}
        </Text>
      ) : null}
    </FlagshipState>
  );
}