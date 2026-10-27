import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

export interface TimelineEntry {
  id: string;
  label: string;
  subtitle: string;
  date?: string;
  state: 'completed' | 'active' | 'pending' | 'failure';
}

interface Props {
  entries: TimelineEntry[];
  warningText?: string;
}

export function OrderTrackingTimeline({ entries, warningText }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <View>
      {warningText ? (
        <View style={styles.warningRow}>
          <AppIcon concept="error" size="xs" color="textMuted" decorative />
          <Text style={styles.warningText}>{warningText}</Text>
        </View>
      ) : null}
      {entries.map((entry, index) => {
        const isLast = index === entries.length - 1;
        // eBay timeline grammar: completed = filled check, current = a
        // solid "now" marker (a clock icon reads as waiting/SLA, not
        // progress), pending = hollow dot, failure = close mark.
        const iconName: React.ComponentProps<typeof Ionicons>['name'] =
          entry.state === 'failure'
            ? 'close-circle'
            : entry.state === 'completed'
              ? 'checkmark-circle'
              : entry.state === 'active'
                ? 'ellipse'
                : 'ellipse-outline';
        const iconColor =
          entry.state === 'failure'
            ? colors.dangerText
            : entry.state === 'completed'
              ? colors.brand
              : entry.state === 'active'
                ? colors.brand
                : colors.border;

        // The connector reports progress passed THROUGH this step: brand
        // below completed and active steps, the failure tone below a
        // failed one, plain hairline below a step still ahead.
        const connectorStyle =
          entry.state === 'failure'
            ? { backgroundColor: colors.dangerText }
            : entry.state === 'completed' || entry.state === 'active'
              ? { backgroundColor: colors.brand }
              : null;

        return (
          <View
            key={entry.id}
            style={styles.entryRow}
            accessible
            accessibilityLabel={`${entry.label}. ${entry.subtitle}${entry.date ? ` ${entry.date}` : ''}`}
          >
            <View style={styles.leftCol}>
              <AppIcon name={iconName} size="md" color={iconColor} decorative />
              {!isLast ? (
                <View
                  style={[
                    styles.connector,
                    connectorStyle,
                  ]}
                />
              ) : null}
            </View>
            <View style={styles.contentCol}>
              <View style={styles.topRow}>
                <Text
                  style={[
                    styles.label,
                    entry.state === 'pending' && styles.labelPending,
                  ]}
                >
                  {entry.label}
                </Text>
                {entry.date ? (
                  <Text style={styles.date}>{entry.date}</Text>
                ) : null}
              </View>
              <Text
                style={[
                  styles.subtitle,
                  entry.state === 'pending' && styles.subtitlePending,
                ]}
              >
                {entry.subtitle}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  warningRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 2,
    marginBottom: Space.sm },
  warningText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  entryRow: {
    flexDirection: 'row',
    gap: Space.md },
  leftCol: {
    alignItems: 'center',
    width: Space.xl },
  // The connector is a hairline-progress rule, not a track: emphasis
  // width made it read as a decorative bar. Stroke.standard keeps it in
  // the same stroke grammar as every separator on this surface.
  connector: {
    width: Stroke.standard,
    flex: 1,
    backgroundColor: colors.border,
    marginVertical: Space.xs,
    minHeight: Space.xl + Space.sm,
    borderRadius: Radius.sm },
  contentCol: {
    flex: 1,
    paddingBottom: Space.md },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: Space.xxs },
  label: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary,
    flexShrink: 1 },
  labelPending: {
    color: colors.textMuted },
  date: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    marginLeft: Space.sm },
  subtitle: {
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    color: colors.textSecondary,
    lineHeight: TypographyV2.metaCopy.lineHeight },
  subtitlePending: {
    color: colors.textMuted } });
