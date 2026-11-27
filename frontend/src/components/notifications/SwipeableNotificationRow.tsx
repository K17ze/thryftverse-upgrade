import React, { useMemo, useCallback } from 'react';
import { View, Text, StyleSheet, Animated } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Swipeable } from 'react-native-gesture-handler';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { openProfile } from '../../navigation/openProfile';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Radius, Space, Stroke, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { SocialNotificationRow } from './SocialNotificationRow';
import { CommerceNotificationRow } from './CommerceNotificationRow';
import { AuctionNotificationRow } from './AuctionNotificationRow';
import { FinancialNotificationRow } from './FinancialNotificationRow';
import { SystemNotificationRow } from './SystemNotificationRow';
import {
  resolveCardActionLabel,
  resolveCardActions,
  resolveNotificationDisplayEvent,
  type NotificationCard } from './notificationViewModels';
import type { NotificationInlineAction } from './NotificationRowBase';
import type { NotificationRouteAction } from '../../services/notificationsApi';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export interface SwipeableNotificationRowProps {
  card: NotificationCard;
  currentUserId?: string;
  registerSwipeableRef: (id: string, ref: Swipeable | null) => void;
  onOpen: (card: NotificationCard) => void;
  onSwipeMarkRead: (card: NotificationCard) => void;
  onSwipeDismiss: (card: NotificationCard) => void;
  /**
   * Executes a route-contract inline action verb (RN-report G2) — real
   * mutations (dispatch-extension respond) or declared deep links (bid
   * sheet). When absent the row falls back to the quiet actionLabel →
   * open-route affordance.
   */
  onAction?: (card: NotificationCard, action: NotificationRouteAction) => void;
}

/**
 * One notification row wrapped in a Swipeable. Swipe RIGHT (leading/left
 * actions) reveals mark-as-read; swipe LEFT (trailing/right actions)
 * deletes — matching the platform convention where the destructive action
 * lives on the trailing side. The inner presenter is dispatched on the
 * V2 event's semanticRole (social, commerce, auction, financial, system).
 */
function SwipeableNotificationRowBase({
  card,
  currentUserId,
  registerSwipeableRef,
  onOpen,
  onSwipeMarkRead,
  onSwipeDismiss,
  onAction,
}: SwipeableNotificationRowProps) {
  const navigation = useNavigation<NavT>();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const reducedMotion = useReducedMotion();
  const swipeableRef = React.useRef<Swipeable | null>(null);

  const renderMarkReadAction = useCallback(
    (progress: Animated.AnimatedInterpolation<number>) => {
      if (card.read) return <View style={{ width: 0, height: Space.xxl + Space.xl }} />;
      // Subtle scale-up of the action icon as the swipe reveals it (0.8 → 1.0).
      // Collapsed to no scale when reduced motion is enabled.
      const iconScale = reducedMotion
        ? 1
        : progress.interpolate({
            inputRange: [0, 1],
            outputRange: [0.8, 1.0],
            extrapolate: 'clamp' });
      return (
        <View style={styles.swipeActionContainer}>
          <View style={styles.swipeReadAction}>
            <Animated.View style={{ transform: [{ scale: iconScale }] }}>
              <AppIcon name="checkmark-circle-outline" size={Control.icon} color="successText" decorative />
            </Animated.View>
            <Text style={styles.swipeReadText}>{t('swipe.read')}</Text>
          </View>
        </View>
      );
    },
    [card.read, colors.successText, reducedMotion, styles, t]
  );

  const renderDeleteAction = useCallback(
    (progress: Animated.AnimatedInterpolation<number>) => {
      // Subtle scale-up of the action icon as the swipe reveals it (0.8 → 1.0).
      // Collapsed to no scale when reduced motion is enabled.
      const iconScale = reducedMotion
        ? 1
        : progress.interpolate({
            inputRange: [0, 1],
            outputRange: [0.8, 1.0],
            extrapolate: 'clamp' });
      return (
        <View style={styles.swipeActionContainer}>
          <View style={styles.swipeDeleteAction}>
            <Animated.View style={{ transform: [{ scale: iconScale }] }}>
              <AppIcon name="trash-outline" size="md" color="dangerText" decorative />
            </Animated.View>
            <Text style={styles.swipeDeleteText}>{t('swipe.clear')}</Text>
          </View>
        </View>
      );
    },
    [colors.dangerText, reducedMotion, styles, t]
  );

  // Non-gesture equivalents of the swipe actions for assistive tech —
  // forwarded to the row presenter so mark-read/delete are reachable
  // without the swipe gesture.
  const a11yActions = useMemo(
    () => [
      ...(card.read ? [] : [{ name: 'markRead', label: t('a11y.markAsRead') }]),
      { name: 'dismiss', label: t('common:buttons.delete') },
    ],
    [card.read, t]
  );
  const handleA11yAction = useCallback(
    (event: { nativeEvent: { actionName: string } }) => {
      if (event.nativeEvent.actionName === 'markRead') {
        void onSwipeMarkRead(card);
      } else if (event.nativeEvent.actionName === 'dismiss') {
        onSwipeDismiss(card);
      }
    },
    [card, onSwipeMarkRead, onSwipeDismiss]
  );

  const renderNotificationRow = useCallback(
    (item: NotificationCard) => {
      const v2Event = item.v2Event;
      const onPress = () => onOpen(item);
      // Quiet action affordance ("Dispatch now", "Review offer", "Respond") —
      // only present when the event requires action and resolves a route.
      // The press delegates to open: mark read, then follow the route.
      const actionLabel = resolveCardActionLabel(item);
      // Route-contract inline verbs — only for backend-supported actions;
      // empty means the quiet actionLabel affordance stays. The const alias
      // keeps the narrowing alive inside the per-action closures below.
      const actionHandler = onAction;
      const cardActions = actionHandler ? resolveCardActions(item) : [];
      const inlineActions: NotificationInlineAction[] | undefined =
        actionHandler && cardActions.length > 0
          ? cardActions.map((action) => ({
              id: action.id,
              label: action.labelKey ? String(t(action.labelKey)) : (action.label ?? action.id),
              destructive: action.destructive,
              onPress: () => actionHandler(item, action),
            }))
          : undefined;
      const shared = {
        isUnread: !item.read,
        accessibilityActions: a11yActions,
        onAccessibilityAction: handleA11yAction,
        inlineActions,
      };

      // Aggregated cards surface their composed sentence ("Alex and 2
      // others dropped the price on X") through `card.text` — social rows
      // already render aggregation via `aggregatedActors`; the other role
      // presenters read `event.title`/`event.body`, so the resolver hands
      // them the aggregated title. Without it, grouping existed but its
      // copy never reached the user.
      const displayEvent = resolveNotificationDisplayEvent(item);

      switch (v2Event.semanticRole) {
        case 'social':
          return (
            <SocialNotificationRow
              {...shared}
              event={v2Event}
              time={item.time}
              aggregatedCount={item.aggregatedCount}
              aggregatedActors={item.aggregatedActors}
              onPress={onPress}
              actionLabel={actionLabel}
              onActionPress={actionLabel ? onPress : undefined}
              onActorPress={
                item.actorUserId
                  ? () => openProfile(navigation, item.actorUserId!, currentUserId)
                  : undefined
              }
            />
          );
        case 'commerce':
          return (
            <CommerceNotificationRow
              {...shared}
              event={displayEvent}
              time={item.time}
              aggregatedCount={item.aggregatedCount}
              onPress={onPress}
              actionLabel={actionLabel}
              onActionPress={actionLabel ? onPress : undefined}
            />
          );
        case 'auction':
          return (
            <AuctionNotificationRow
              {...shared}
              event={displayEvent}
              time={item.time}
              aggregatedCount={item.aggregatedCount}
              onPress={onPress}
              onAction={onPress}
            />
          );
        case 'financial':
          return (
            <FinancialNotificationRow
              {...shared}
              event={displayEvent}
              time={item.time}
              aggregatedCount={item.aggregatedCount}
              onPress={onPress}
              actionLabel={actionLabel}
              onActionPress={actionLabel ? onPress : undefined}
            />
          );
        case 'system':
        default:
          return (
            <SystemNotificationRow
              {...shared}
              event={displayEvent}
              time={item.time}
              aggregatedCount={item.aggregatedCount}
              onPress={onPress}
              onAction={onPress}
              actionLabel={actionLabel}
              onActionPress={actionLabel ? onPress : undefined}
            />
          );
      }
    },
    [onOpen, onAction, navigation, currentUserId, a11yActions, handleA11yAction, t]
  );

  return (
    <Swipeable
      ref={(ref) => {
        swipeableRef.current = ref;
        registerSwipeableRef(card.id, ref);
      }}
      // Leading (reveal on rightward swipe) = mark-read; trailing
      // (reveal on leftward swipe) = delete. RNGH names these by where
      // the actions render, not the swipe direction.
      renderLeftActions={renderMarkReadAction}
      renderRightActions={renderDeleteAction}
      onSwipeableLeftOpen={() => {
        void onSwipeMarkRead(card);
        swipeableRef.current?.close();
      }}
      onSwipeableRightOpen={() => {
        onSwipeDismiss(card);
        swipeableRef.current?.close();
      }}
      rightThreshold={80}
      leftThreshold={80}
      overshootRight={false}
      overshootLeft={false}
    >
      {renderNotificationRow(card)}
    </Swipeable>
  );
}

export const SwipeableNotificationRow = React.memo(SwipeableNotificationRowBase);

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  swipeActionContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    width: Space.xxl + Space.xl,
    marginBottom: Space.smPlus },
  swipeReadAction: {
    flex: 1,
    width: Space.xxl + Space.xl,
    borderRadius: Radius.xxl,
    backgroundColor: colors.successSubtle,
    borderWidth: Stroke.standard,
    borderColor: colors.successBorder,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs },
  swipeReadText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.successText },
  swipeDeleteAction: {
    alignItems: 'center',
    justifyContent: 'center',
    width: Space.xxl + Space.xxl + Space.xs,
    height: '100%',
    gap: Space.xs },
  swipeDeleteText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.dangerText },
  });
}
