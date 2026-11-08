import React from 'react';
import { FlagshipState } from '../flagship/FlagshipState';
import { useAppTheme } from '../../theme/ThemeContext';
import { createConvertStyles } from './convertStyles';

interface Props {
  errorMessage: string;
  onTryAgain: () => void;
  onCancel: () => void;
}

// ERROR STATE — failed conversion with try-again / cancel recovery.
// An area-level failure, not a control-local spinner: the canonical error
// surface owns the icon/title/recovery grammar — the same anatomy
// WalletExchangeScreen's ErrorState renders through FlagshipState.
export function ConvertErrorStep({ errorMessage, onTryAgain, onCancel }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createConvertStyles(colors), [colors]);

  return (
    <FlagshipState
      variant="error"
      style={styles.centeredStep}
      icon="closeCircle"
      title="Conversion failed"
      subtitle={errorMessage}
      actionLabel="Try again"
      onAction={onTryAgain}
      secondaryActionLabel="Cancel"
      onSecondaryAction={onCancel}
    />
  );
}
