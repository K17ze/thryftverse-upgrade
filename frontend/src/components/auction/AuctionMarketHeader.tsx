import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { ActionSheet } from '../sheets/ActionSheet';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { Control, IconGrammar, LetterSpacing, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

export type AuctionHeaderActionKey = 'search' | 'filter' | 'create' | 'seller' | 'activity';

export interface AuctionHeaderAction {
  key: AuctionHeaderActionKey;
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  badgeCount?: number;
  priority?: 'primary' | 'secondary';
}

interface Props {
  title: string;
  context?: string;
  showBack?: boolean;
  onBack?: () => void;
  actions: AuctionHeaderAction[];
  /** Compact context for narrow widths */
  compactContext?: string;
}

const VERY_SMALL_THRESHOLD = 320;

export function AuctionMarketHeader({
  title,
  context,
  compactContext,
  showBack,
  onBack,
  actions,
}: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isVerySmall = width < VERY_SMALL_THRESHOLD;
  const [overflowOpen, setOverflowOpen] = useState(false);

  const createAction = actions.find((a) => a.key === 'create');
  const searchAction = actions.find((a) => a.key === 'search');
  const filterAction = actions.find((a) => a.key === 'filter');
  const activityAction = actions.find((a) => a.key === 'activity');

  // Show activity in header only when it has a badge needing attention
  const showActivityBadge = activityAction && (activityAction.badgeCount ?? 0) > 0;
  // Filter is a first-class auction action, not a one-row overflow menu. Keep
  // only genuinely secondary destinations in the bounded overflow popover.
  const overflowActions = actions.filter(
    (a) => a.key !== 'search'
      && a.key !== 'create'
      && a.key !== 'filter'
      && !(a.key === 'activity' && showActivityBadge)
  );

  // Responsive context
  const displayContext = isVerySmall && compactContext ? compactContext : context;

  return (
    <View style={[styles.header, { paddingTop: insets.top + Space.xs }]}>
      <View style={styles.row}>
        {showBack && onBack ? (
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            style={styles.iconBtn}
          >
            <AppIcon name="chevron-back" size={IconGrammar.standard} color="textPrimary" decorative />
          </Pressable>
        ) : null}

        <View style={styles.titleWrap}>
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          {displayContext ? (
            <Text style={styles.context} numberOfLines={1}>{displayContext}</Text>
          ) : null}
        </View>

        <View style={styles.actions}>
          {/* Primary action: Search */}
          {searchAction && (
            <Pressable
              onPress={searchAction.onPress}
              accessibilityRole="button"
              accessibilityLabel={searchAction.label}
              style={styles.iconBtn}
            >
              <AppIcon name={searchAction.icon} size={IconGrammar.standard} color="textPrimary" decorative />
            </Pressable>
          )}

          {filterAction && (
            <Pressable
              onPress={filterAction.onPress}
              accessibilityRole="button"
              accessibilityLabel={filterAction.label}
              style={styles.iconBtn}
            >
              <AppIcon name={filterAction.icon} size={IconGrammar.standard} color="textPrimary" decorative />
            </Pressable>
          )}

          {/* Activity badge — only shown when attention is needed */}
          {showActivityBadge && activityAction && (
            <Pressable
              onPress={activityAction.onPress}
              accessibilityRole="button"
              accessibilityLabel={activityAction.label}
              style={styles.iconBtn}
            >
              <AppIcon name={activityAction.icon} size={IconGrammar.standard} color="textPrimary" decorative />
              <View style={styles.badge}>
                <Text style={styles.badgeText}>
                  {activityAction.badgeCount! > 9 ? '9+' : activityAction.badgeCount}
                </Text>
              </View>
            </Pressable>
          )}

          {/* Overflow menu for secondary actions */}
          {overflowActions.length > 0 && (
            <Pressable
              onPress={() => setOverflowOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="More auction options"
              style={styles.iconBtn}
            >
              <AppIcon name="ellipsis-horizontal" size={IconGrammar.standard} color="textPrimary" decorative />
            </Pressable>
          )}

          {/* Primary action: Create */}
          {createAction && (
            <Pressable
              onPress={createAction.onPress}
              accessibilityRole="button"
              accessibilityLabel={createAction.label}
              style={styles.createBtn}
            >
              <AppIcon name={createAction.icon} size={IconGrammar.standard} color="brand" decorative />
            </Pressable>
          )}
        </View>
      </View>

      {/* Secondary destinations. The shared action sheet owns the scrim, the grab
          handle, the back press and the dismissal; this menu describes its rows
          and nothing else. */}
      <ActionSheet visible={overflowOpen} onDismiss={() => setOverflowOpen(false)}>
            {overflowActions.map((action) => (
              <Pressable
                key={action.key}
                onPress={() => { setOverflowOpen(false); action.onPress(); }}
                style={styles.overflowRow}
                accessibilityRole="button"
                accessibilityLabel={action.label}
              >
                <AppIcon name={action.icon} size={IconSize.md} color="textPrimary" decorative />
                <Text style={styles.overflowLabel}>{action.label}</Text>
                {action.badgeCount != null && action.badgeCount > 0 && (
                  <View style={styles.overflowBadge}>
                    <Text style={styles.badgeText}>
                      {action.badgeCount > 9 ? '9+' : action.badgeCount}
                    </Text>
                  </View>
                )}
              </Pressable>
            ))}
      </ActionSheet>
    </View>
  );
}

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  header: {
    paddingBottom: Space.sm,
    paddingHorizontal: Space.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    minHeight: Control.row,
  },
  // Standardized 44x44 hit targets — per AGENTS.md: separate hit area
  // from visible shape. No circular chrome on utility controls.
  iconBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  // Create button — transparent hit target, brand-colored icon.
  // No surfaceAlt circle; the brand color is the visual signal.
  createBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: Space.xs,
  },
  titleWrap: {
    flex: 1,
  },
  title: {
    fontFamily: TypographyV2.screenTitle.fontFamily,
    fontSize: TypographyV2.screenTitle.size,
    color: colors.textPrimary,
  },
  // Context elevated — 14pt medium with tighter tracking for editorial feel
  context: {
    fontFamily: TypographyV2.body.fontFamily,
    fontSize: TypographyV2.body.size,
    color: colors.textSecondary,
    marginTop: Space.xxs,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 0,
  },
  // Refined badge — smaller, hairline border, subtle shadow
  badge: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 14,
    height: 14,
    borderRadius: Radius.full,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xxsXs,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.background,
  },
  badgeText: {
    fontFamily: TypographyV2.meta.fontFamily,
    fontSize: TypographyV2.meta.size,
    color: colors.textInverse,
    fontVariant: ['tabular-nums'],
  },
  // Menu rows carry the 48pt control row the reference apps name
  // (mtrl_min_touch_target_size) and stay on the spacing grid. The surface,
  // radius and padding around them belong to the sheet host, not to this menu.
  overflowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    minHeight: Control.row,
  },
  overflowLabel: {
    flex: 1,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontSize: TypographyV2.bodyStrong.size,
    color: colors.textPrimary,
  },
  overflowBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: Radius.full,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xs,
    borderWidth: Stroke.standard,
    borderColor: colors.surface,
  },
});
