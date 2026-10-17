import React from 'react';
import { StyleSheet, View, Text, ScrollView } from 'react-native';
import { FieldErrors } from 'react-hook-form';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Radius, Stroke} from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { Space } from '../../../../../theme/designTokens';

export interface FormErrorSummaryProps {
  errors: FieldErrors<any>;
  title?: string;
}

export function FormErrorSummary({ errors, title = 'Fix the following:' }: FormErrorSummaryProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const errorMessages = Object.entries(errors)
    .filter(([, err]) => err?.message)
    .map(([field, err]) => ({ field, message: err!.message as string }));

  if (errorMessages.length === 0) return null;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{title}</Text>
      {errorMessages.map(({ field, message }) => (
        <Text key={field} style={styles.errorItem}>
          {'\u2022'} {message}
        </Text>
      ))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: {
    backgroundColor: colors.dangerSubtle,
    borderRadius: Radius.lg,
    padding: Space.smMd,
    marginBottom: Space.smMd,
    borderWidth: Stroke.standard,
    borderColor: colors.dangerBorder },
  title: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.dangerText,
    marginBottom: Space.sm },
  errorItem: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.dangerText,
    marginBottom: Space.xxs } });
}
