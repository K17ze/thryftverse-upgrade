import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { useAppTheme } from '../theme/ThemeContext';
import { Control, LetterSpacing, Radius, Space, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AnimatedPressable } from './AnimatedPressable';
import { AppIcon } from './common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { AppEmptyState, AppEmptyStateChips } from './primitives/AppEmptyState';
import { EN_TRANSLATIONS, t, type TranslationKey } from '../i18n';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when this view mounts outside the app shell (tests, previews).
import '../i18n/i18n';
import { useAppTranslation } from '../i18n/useAppTranslation';

interface SuggestedAction {
  label: string;
  onPress: () => void;
}

/**
 * Stable preset identifiers. A preset resolves copy from the `states.empty.*`
 * keys in the shared catalogue; until those keys land (the catalogue is owned
 * by the copy wave) the registry's English fallback renders, so no screen
 * regresses to a raw key.
 */
export type EmptyStatePresetId =
  | 'first-time'
  | 'no-results'
  | 'caught-up'
  | 'search-no-results'
  | 'filtered-no-results'
  | 'no-listings'
  | 'no-sales'
  | 'no-followers'
  | 'no-following'
  | 'no-messages'
  | 'no-notifications'
  | 'no-wishlist'
  | 'no-orders';

interface PresetDefinition {
  icon: string;
  titleKey: string;
  subtitleKey: string;
  /** English fallback kept in lockstep with the current shipped copy. */
  title: string;
  subtitle: string;
  /** `search-no-results` interpolates the active query. */
  queryTemplate?: string;
}

const EMPTY_STATE_PRESETS: Record<EmptyStatePresetId, PresetDefinition> = {
  'first-time': {
    icon: 'bag-handle-outline',
    titleKey: 'states.empty.firstTime.title',
    subtitleKey: 'states.empty.firstTime.subtitle',
    title: 'Nothing here yet',
    subtitle: 'Your saves and creations will show up here once you get started.' },
  'no-results': {
    icon: 'search-outline',
    titleKey: 'states.empty.noResults.title',
    subtitleKey: 'states.empty.noResults.subtitle',
    title: 'No matches found',
    subtitle: 'Try adjusting your filters or search for something different.' },
  'caught-up': {
    icon: 'checkmark-done-outline',
    titleKey: 'states.empty.caughtUp.title',
    subtitleKey: 'states.empty.caughtUp.subtitle',
    title: "You're all caught up",
    subtitle: 'Check back later for new activity.' },
  'search-no-results': {
    icon: 'search-outline',
    titleKey: 'states.empty.searchNoResults.title',
    subtitleKey: 'states.empty.searchNoResults.subtitle',
    title: 'No matches',
    subtitle: 'Try broader terms or clear your filters to see more items.',
    queryTemplate: 'No matches for "{query}"' },
  'filtered-no-results': {
    icon: 'filter-outline',
    titleKey: 'states.empty.filteredNoResults.title',
    subtitleKey: 'states.empty.filteredNoResults.subtitle',
    title: 'No items match your filters',
    subtitle: 'Try adjusting your filters or clearing them to see all items.' },
  'no-listings': {
    icon: 'bag-handle-outline',
    titleKey: 'states.empty.noListings.title',
    subtitleKey: 'states.empty.noListings.subtitle',
    title: 'Your shop is empty',
    subtitle: 'List your first item to start selling. It takes less than a minute.' },
  'no-sales': {
    icon: 'checkmark-done-outline',
    titleKey: 'states.empty.noSales.title',
    subtitleKey: 'states.empty.noSales.subtitle',
    title: 'No sales yet',
    subtitle: 'Your sold items will appear here once you make your first sale.' },
  'no-followers': {
    icon: 'people-outline',
    titleKey: 'states.empty.noFollowers.title',
    subtitleKey: 'states.empty.noFollowers.subtitle',
    title: 'No followers yet',
    subtitle: 'Share your profile and list great items to attract followers.' },
  'no-following': {
    icon: 'people-outline',
    titleKey: 'states.empty.noFollowing.title',
    subtitleKey: 'states.empty.noFollowing.subtitle',
    title: "You're not following anyone",
    subtitle: 'Discover sellers you love and follow them to see their latest items.' },
  'no-messages': {
    icon: 'chatbubble-outline',
    titleKey: 'states.empty.noMessages.title',
    subtitleKey: 'states.empty.noMessages.subtitle',
    title: 'No messages yet',
    subtitle: 'Start a conversation with a seller or buyer to see your messages here.' },
  'no-notifications': {
    icon: 'notifications-outline',
    titleKey: 'states.empty.noNotifications.title',
    subtitleKey: 'states.empty.noNotifications.subtitle',
    title: 'No notifications',
    subtitle: "You're all caught up. We'll notify you when there's something new." },
  'no-wishlist': {
    icon: 'heart-outline',
    titleKey: 'states.empty.noWishlist.title',
    subtitleKey: 'states.empty.noWishlist.subtitle',
    title: 'No saved items yet',
    subtitle: 'Tap the heart on any item to save it here for later.' },
  'no-orders': {
    icon: 'receipt-outline',
    titleKey: 'states.empty.noOrders.title',
    subtitleKey: 'states.empty.noOrders.subtitle',
    title: 'No orders yet',
    subtitle: 'Your purchase history will appear here once you buy your first item.' } };

/**
 * Resolve one copy key, falling back to the shipped English string when the
 * catalogue has not caught up. Checking the catalogue first keeps this
 * forward-compatible: adding `states.empty.*` in a later wave activates the
 * translation with no edit here.
 */
function translatedOrFallback(key: string, fallback: string, params?: Record<string, string>): string {
  if (!(key in EN_TRANSLATIONS)) return fallback.replace(/\{([^}]+)\}/g, (match, token: string) => params?.[token] ?? match);
  const translated = t(key as TranslationKey, params);
  return translated && translated !== key ? translated : fallback.replace(/\{([^}]+)\}/g, (match, token: string) => params?.[token] ?? match);
}

export interface EmptyStatePreset {
  icon: string;
  title: string;
  subtitle: string;
}

/** Resolve a preset at render time, in the language the app is running in. */
export function resolveEmptyStatePreset(
  preset: EmptyStatePresetId,
  options?: { query?: string },
): EmptyStatePreset {
  const definition = EMPTY_STATE_PRESETS[preset];
  const params = options?.query !== undefined ? { query: options.query } : undefined;
  return {
    icon: definition.icon,
    title: definition.queryTemplate && options?.query !== undefined
      ? translatedOrFallback(definition.titleKey, definition.queryTemplate, params)
      : translatedOrFallback(definition.titleKey, definition.title),
    subtitle: translatedOrFallback(definition.subtitleKey, definition.subtitle),
  };
}

/** Module-level presets are English snapshots; kept for source compatibility. */
function staticPreset(preset: EmptyStatePresetId): EmptyStatePreset {
  const definition = EMPTY_STATE_PRESETS[preset];
  return {
    icon: definition.icon,
    title: definition.title,
    subtitle: definition.subtitle,
  };
}

export const EMPTY_PRESET_FIRST_TIME: EmptyStatePreset = staticPreset('first-time');
export const EMPTY_PRESET_NO_RESULTS: EmptyStatePreset = staticPreset('no-results');
export const EMPTY_PRESET_CAUGHT_UP: EmptyStatePreset = staticPreset('caught-up');
export const EMPTY_PRESET_SEARCH_NO_RESULTS = (query: string): EmptyStatePreset => ({
  ...staticPreset('search-no-results'),
  title: `No matches for "${query}"` });
export const EMPTY_PRESET_FILTERED_NO_RESULTS: EmptyStatePreset = staticPreset('filtered-no-results');
export const EMPTY_PRESET_NO_LISTINGS: EmptyStatePreset = staticPreset('no-listings');
export const EMPTY_PRESET_NO_SALES: EmptyStatePreset = staticPreset('no-sales');
export const EMPTY_PRESET_NO_FOLLOWERS: EmptyStatePreset = staticPreset('no-followers');
export const EMPTY_PRESET_NO_FOLLOWING: EmptyStatePreset = staticPreset('no-following');
export const EMPTY_PRESET_NO_MESSAGES: EmptyStatePreset = staticPreset('no-messages');
export const EMPTY_PRESET_NO_NOTIFICATIONS: EmptyStatePreset = staticPreset('no-notifications');
export const EMPTY_PRESET_NO_WISHLIST: EmptyStatePreset = staticPreset('no-wishlist');
export const EMPTY_PRESET_NO_ORDERS: EmptyStatePreset = staticPreset('no-orders');

interface Props {
  /** Preset id; explicit icon/title/subtitle props still win. */
  preset?: EmptyStatePresetId;
  /** Query interpolated into the `search-no-results` preset title. */
  presetQuery?: string;
  icon?: string;
  title?: string;
  subtitle?: string;
  /** Contextual hint shown below the subtitle as a subtle tip */
  hint?: string;
  ctaLabel?: string;
  onCtaPress?: () => void;
  secondaryCtaLabel?: string;
  onSecondaryCtaPress?: () => void;
  suggestedActions?: SuggestedAction[];
  iconColor?: string;
  graphic?: React.ReactNode;
  /** Compact states preserve first-viewport context inside feeds and tabs. */
  density?: 'default' | 'compact';
}

/**
 * EmptyState — compatibility adapter over `primitives/AppEmptyState`.
 *
 * The legacy call sites keep their props unchanged; the presentation, theme
 * colours and `accessibilityRole="summary"` now come from the shared
 * primitive. Copy is served by the preset registry above so it can move to
 * `states.empty.*` keys without another call-site wave (P0-2).
 */
export function EmptyState({
  preset,
  presetQuery,
  icon,
  title,
  subtitle,
  hint,
  ctaLabel,
  onCtaPress,
  secondaryCtaLabel,
  onSecondaryCtaPress,
  suggestedActions,
  iconColor,
  graphic,
  density = 'default' }: Props) {
  const { colors } = useAppTheme();
  const { t: commonT } = useAppTranslation('common');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const compact = density === 'compact';
  const resolvedPreset = preset ? resolveEmptyStatePreset(preset, { query: presetQuery }) : undefined;
  const resolvedIcon = icon ?? resolvedPreset?.icon;
  const resolvedIconColor = iconColor ?? colors.textSecondary;
  const resolvedTitle = title ?? resolvedPreset?.title ?? '';
  const resolvedSubtitle = subtitle ?? resolvedPreset?.subtitle;

  const iconNode = graphic ?? (resolvedIcon ? (
    <AppIcon
      name={resolvedIcon}
      size={compact ? IconSize.lg : IconSize.hero}
      color={resolvedIconColor}
      opticalCenter
      accessible={false}
    />
  ) : undefined);

  const action = (ctaLabel && onCtaPress) || (secondaryCtaLabel && onSecondaryCtaPress) ? (
    <>
      {ctaLabel && onCtaPress ? (
        <AnimatedPressable
          style={[styles.cta, compact && styles.ctaCompact]}
          onPress={onCtaPress}
          hapticFeedback="selection"
          accessibilityRole="button"
          accessibilityLabel={ctaLabel}
          accessibilityHint={commonT('accessibility.actionHint', { label: ctaLabel })}
        >
          <Text style={styles.ctaText}>{ctaLabel}</Text>
        </AnimatedPressable>
      ) : null}
      {secondaryCtaLabel && onSecondaryCtaPress ? (
        <AnimatedPressable
          style={styles.ctaSecondary}
          onPress={onSecondaryCtaPress}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={secondaryCtaLabel}
          accessibilityHint={commonT('accessibility.actionHint', { label: secondaryCtaLabel })}
        >
          <Text style={styles.ctaSecondaryText}>{secondaryCtaLabel}</Text>
        </AnimatedPressable>
      ) : null}
    </>
  ) : undefined;

  return (
    <AppEmptyState
      icon={iconNode}
      title={resolvedTitle}
      description={resolvedSubtitle}
      hint={hint}
      action={action}
      actions={suggestedActions && suggestedActions.length > 0
        ? <AppEmptyStateChips actions={suggestedActions} />
        : undefined}
      variant={compact ? 'compact' : 'default'}
    />
  );
}

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  cta: {
    backgroundColor: colors.textPrimary,
    paddingHorizontal: Space.xl,
    paddingVertical: Space.md - 2,
    borderRadius: Radius.xxl,
    alignItems: 'center',
    justifyContent: 'center' },
  ctaCompact: {
    minHeight: Control.row,
    paddingVertical: Space.sm + 3,
    borderRadius: Radius.xl },
  ctaText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.background },
  ctaSecondary: {
    marginTop: Space.smPlus,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.smMd,
    borderRadius: Radius.xxl,
    borderWidth: Stroke.standard,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center' },
  ctaSecondaryText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary } });
