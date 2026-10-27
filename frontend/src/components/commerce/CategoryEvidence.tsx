import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CommerceSpecRow } from './detail/CommerceSpecTable';
import type { EvidenceGroup } from '../../platform/commerce/categoryEvidence';

export interface CategoryEvidenceProps {
  groups: EvidenceGroup[];
  /** Parent section already supplies the page inset. */
  embedded?: boolean;
}

export function CategoryEvidence({ groups, embedded = false }: CategoryEvidenceProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);

  if (groups.length === 0) return null;

  return (
    <View style={[styles.container, embedded && styles.embedded]}>
      {groups.map((group, groupIndex) => {
        const isTechnical = group.items.every((i) => i.importance === 'technical');
        const isExpanded = expandedGroup === group.title;
        const hasMultipleItems = group.items.length > 1;

        if (!isTechnical) {
          return (
            <View key={group.title} style={groupIndex > 0 ? styles.groupGap : undefined}>
              {group.summary && !hasMultipleItems && (
                <Text style={styles.primarySummary}>{group.summary}</Text>
              )}
              {hasMultipleItems && (
                <View style={styles.factsList}>
                  {group.items.map((item, index) => (
                    <CommerceSpecRow
                      key={item.key}
                      label={item.label}
                      value={item.value}
                      separated={index > 0}
                    />
                  ))}
                </View>
              )}
            </View>
          );
        }

        return (
          <View key={group.title} style={styles.groupGap}>
            <Pressable
              style={({ pressed }) => [styles.expandableHeader, pressed && styles.headerPressed]}
              onPress={() => setExpandedGroup(isExpanded ? null : group.title)}
              accessibilityRole="button"
              accessibilityLabel={isExpanded ? `Collapse ${group.title}` : `Expand ${group.title}`}
              accessibilityState={{ expanded: isExpanded }}
            >
              <Text style={styles.expandableTitle}>{group.title}</Text>
              <AppIcon
                concept={isExpanded ? 'chevron-up' : 'chevron-down'}
                size="xs"
                color="textMuted"
                decorative
              />
            </Pressable>
            {isExpanded && (
              <View style={styles.factsList}>
                {group.items.map((item, index) => (
                  <CommerceSpecRow
                    key={item.key}
                    label={item.label}
                    value={item.value}
                    separated={index > 0}
                  />
                ))}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  embedded: { paddingHorizontal: 0 },
  groupGap: {
    marginTop: Space.md },
  primarySummary: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    lineHeight: TypographyV2.body.lineHeight,
    marginBottom: Space.xs },
  // Spec rows own their rhythm — eBay labels/values grammar (hairline-
  // separated label/value columns, CommerceSpecRow); no extra gap.
  factsList: {},
  expandableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.xs,
    minHeight: Control.row },
  headerPressed: {
    opacity: 0.85 },
  expandableTitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary } });
