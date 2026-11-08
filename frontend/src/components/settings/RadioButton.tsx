import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { Stroke } from '../../theme/designTokens';

interface RadioButtonProps {
  selected: boolean;
  onPress?: () => void;
  size?: number;
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    radio: {
      borderWidth: Stroke.emphasis,
      borderColor: colors.textMuted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioSelected: {
      borderColor: colors.brand,
    },
    dot: {
      backgroundColor: colors.brand,
    },
  });

export function RadioButton({ selected, onPress, size = 22 }: RadioButtonProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const appearance = [
    styles.radio,
    { width: size, height: size, borderRadius: size / 2 },
    selected && styles.radioSelected,
  ];
  const dot = selected ? (
        <View
          style={[
            styles.dot,
            {
              width: size * 0.45,
              height: size * 0.45,
              borderRadius: size * 0.225,
            },
          ]}
        />
  ) : null;

  // When the containing row owns selection, this is only its visual mark.
  // A nested disabled radio creates an extra, unnamed accessibility target.
  if (!onPress) {
    return <View style={appearance} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{dot}</View>;
  }

  return (
    <AnimatedPressable
      onPress={onPress}
      style={appearance}
      hapticFeedback="light"
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
    >
      {dot}
    </AnimatedPressable>
  );
}
