import React from 'react';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { FlagshipHeader } from '../flagship';
import { Control } from '../../theme/designTokens';

export interface PortfolioHeaderProps {
  onBack: () => void;
  /** Opens the order-history surface — the receipt glyph in the header. */
  onOpenActivity: () => void;
}

/**
 * Shared portfolio header — identical across the populated screen and the
 * loading / error / partial / empty scaffold states.
 */
export function PortfolioHeader({ onBack, onOpenActivity }: PortfolioHeaderProps) {
  const { colors } = useAppTheme();
  return (
    <FlagshipHeader
      title="Portfolio"
      onBack={onBack}
      rightAction={
        <AnimatedPressable
          onPress={onOpenActivity}
          scaleValue={0.985}
          style={{ minWidth: 44, minHeight: Control.hit, alignItems: 'center', justifyContent: 'center' }}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel="Activity"
          accessibilityHint="View order history"
        >
          <AppIcon concept="receipt" size="standard" color="textPrimary" decorative />
        </AnimatedPressable>
      }
    />
  );
}
