import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { LetterSpacing, Radius, Space, Stroke } from '../../theme/designTokens'
import { TypographyV2 } from '../../theme/typography.v2';
import { IconSize } from '../../theme/iconTokens';

export interface CoOwnEducationTopic {
  icon: React.ComponentProps<typeof AppIcon>['name'];
  title: string;
  body: string;
}

export interface CoOwnEducationCardProps {
  title?: string;
  topics?: CoOwnEducationTopic[];
  onLearnMore?: () => void;
  learnMoreLabel?: string;
}

const DEFAULT_TOPICS: CoOwnEducationTopic[] = [
  {
    icon: 'pie-chart-outline',
    title: 'What is a unit?',
    body: 'A unit represents a share of ownership in a physical item. You own a fraction of the item, not the item itself.',
  },
  {
    icon: 'cart-outline',
    title: 'How buying works',
    // Contract truth: every issued asset settles in 1ZE (settlementMode:
    // 'ONEZE' is the only mode the create endpoint accepts); the backend
    // fee is a fixed 1% (CO_OWN_TRADE_FEE_RATE).
    body: 'Buy available units at the listed price. Settlement is in 1ZE. A 1% fee applies.',
  },
  {
    icon: 'trade',
    title: 'How selling works',
    body: 'List your units for sale at market or a limit price. Buyers must match your offer for the trade to fill.',
  },
  {
    icon: 'warning-outline',
    title: 'Liquidity & risk',
    body: 'Selling depends on buyer demand. Values are not guaranteed. A buyout offer lets a bidder acquire remaining units from current holders.',
  },
];

export function CoOwnEducationCard({
  title = 'How Co-Own works',
  topics = DEFAULT_TOPICS,
  onLearnMore,
  learnMoreLabel = 'Learn more',
}: CoOwnEducationCardProps) {
  const { colors } = useAppTheme();

  return (
    <View style={[styles.root, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>

      <View style={styles.topicsList}>
        {topics.map((topic, i) => (
          <View
            key={i}
            style={[styles.topicRow, i < topics.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}
          >
            <View style={[styles.topicIcon, { backgroundColor: colors.surfaceAlt }]}>
              <AppIcon name={topic.icon} size="compact" color="textPrimary" decorative />
            </View>
            <View style={styles.topicContent}>
              <Text style={[styles.topicTitle, { color: colors.textPrimary }]}>{topic.title}</Text>
              <Text style={[styles.topicText, { color: colors.textSecondary }]}>{topic.body}</Text>
            </View>
          </View>
        ))}
      </View>

      {onLearnMore ? (
        <Pressable
          onPress={onLearnMore}
          style={({ pressed }) => [
            styles.learnMoreBtn,
            { borderColor: colors.border },
            pressed && styles.learnMorePressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel={learnMoreLabel}
        >
          <Text style={[styles.learnMoreText, { color: colors.textPrimary }]}>{learnMoreLabel}</Text>
          <AppIcon concept="forward" variant="filled" size={IconSize.sm} color="textPrimary" decorative />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
    gap: Space.sm,
  },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
  },
  topicsList: {
    gap: 0,
  },
  topicRow: {
    flexDirection: 'row',
    gap: Space.md,
    paddingVertical: Space.sm,
  },
  topicIcon: {
    width: 36,
    height: 36,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topicContent: {
    flex: 1,
    gap: Space.xxsXs,
  },
  topicTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  topicText: {
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    lineHeight: TypographyV2.metaCopy.lineHeight,
  },
  learnMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    marginTop: Space.xs,
  },
  learnMorePressed: {
    opacity: 0.6,
  },
  learnMoreText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
});
