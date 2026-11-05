import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Stroke} from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { IconSize } from '../../theme/iconTokens';

export type CoOwnStateVariant =
  | 'loading'
  | 'empty'
  | 'error'
  | 'offline'
  | 'unavailable'
  | 'stale'
  | 'halted'
  | 'restricted'
  | 'thin';

export interface CoOwnStateCanvasProps {
  variant: CoOwnStateVariant;
  title?: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  emptyGraphicVariant?: 'bag' | 'box' | 'search' | 'chat' | 'image';
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  /** For stale: the timestamp of the last reliable data. */
  staleTimestamp?: string;
  /** For halted: the reason for the halt. */
  haltReason?: string;
  /** For restricted: the reason for the restriction. */
  restrictedReason?: string;
  children?: React.ReactNode;
}

/** Graphic variants resolve to a single bare glyph — no tinted-circle
 *  chrome. The state icon stays semantic (search for discovery-empty,
 *  cube for ledger-empty) but quiet: small, muted, one optical size. */
const GRAPHIC_ICON_MAP: Record<'bag' | 'box' | 'search' | 'chat' | 'image', keyof typeof Ionicons.glyphMap> = {
  bag: 'bag-outline',
  box: 'cube-outline',
  search: 'search-outline',
  chat: 'chatbubble-outline',
  image: 'image-outline',
};

/**
 * State wording is not held here. The five states this canvas shares with the rest of the app
 * resolve to the same `stateCopy` vocabulary FlagshipState uses, so one failed load says one
 * thing across the product; the four exchange-only states - stale, halted, restricted, thin -
 * have their own keys in that namespace. Interpolated detail (the timestamp, the halt reason)
 * is a slot inside the translated sentence, not a string built here: sentence order belongs to
 * the language, not to the caller.
 *
 * Icons and graphic variants stay in code. A copy change must not move a glyph.
 */
const STATE_KEYS: Record<CoOwnStateVariant, {
  headline: string;
  body: string;
  bodyWithData?: string;
  bodyWithReason?: string;
}> = {
  loading: { headline: 'variants.loading.headline', body: 'variants.loading.body' },
  empty: { headline: 'variants.empty.headline', body: 'variants.empty.body' },
  error: { headline: 'variants.error.headline', body: 'variants.error.body' },
  offline: { headline: 'variants.offline.headline', body: 'variants.offline.body' },
  unavailable: { headline: 'variants.unavailable.headline', body: 'variants.unavailable.body' },
  stale: { headline: 'variants.stale.headline', body: 'variants.stale.body', bodyWithData: 'variants.stale.bodyWithData' },
  halted: { headline: 'variants.halted.headline', body: 'variants.halted.body', bodyWithReason: 'variants.halted.bodyWithReason' },
  restricted: { headline: 'variants.restricted.headline', body: 'variants.restricted.body' },
  thin: { headline: 'variants.thin.headline', body: 'variants.thin.body' },
};

const GRAPHICS: Record<CoOwnStateVariant, { graphic: 'bag' | 'box' | 'search' | 'chat' | 'image' }> = {
  loading: { graphic: 'bag' },
  empty: { graphic: 'bag' },
  error: { graphic: 'box' },
  offline: { graphic: 'search' },
  unavailable: { graphic: 'image' },
  stale: { graphic: 'search' },
  halted: { graphic: 'box' },
  restricted: { graphic: 'image' },
  thin: { graphic: 'search' },
};

export function CoOwnStateCanvas({
  variant,
  title,
  subtitle,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  emptyGraphicVariant,
  icon,
  staleTimestamp,
  haltReason,
  restrictedReason,
  children,
}: CoOwnStateCanvasProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('stateCopy');
  const keys = STATE_KEYS[variant];
  const graphics = GRAPHICS[variant];

  const resolvedTitle = title ?? t(keys.headline);

  // Exchange states carry their own detail: how old the data is, why trading stopped, what the
  // region restriction is. Each is a named slot inside the translated sentence, so the words
  // around it stay in the user's language and in that language's order.
  let resolvedSubtitle = subtitle ?? t(keys.body);
  if (!subtitle) {
    if (variant === 'stale' && staleTimestamp && keys.bodyWithData) {
      resolvedSubtitle = t(keys.bodyWithData, { timestamp: staleTimestamp });
    } else if (variant === 'halted' && haltReason && keys.bodyWithReason) {
      resolvedSubtitle = t(keys.bodyWithReason, { reason: haltReason });
    } else if (variant === 'restricted' && restrictedReason) {
      resolvedSubtitle = restrictedReason;
    }
  }

  if (variant === 'loading') {
    return (
      <View style={styles.center}>
        <View style={styles.skeletonGraphic} />
        <View style={styles.skeletonTitle} />
        <View style={styles.skeletonSubtitle} />
        <Text style={[styles.loadingText, { color: colors.textMuted }]}>
          {resolvedTitle}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.center}>
      <AppIcon
        name={icon ?? GRAPHIC_ICON_MAP[emptyGraphicVariant ?? graphics.graphic]}
        size={IconSize.hero}
        color="textMuted"
        style={styles.stateIcon}
        decorative
      />
      <Text style={[styles.title, { color: colors.textPrimary }]}>
        {resolvedTitle}
      </Text>
      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
        {resolvedSubtitle}
      </Text>
      {children}
      <View style={styles.actionRow}>
        {actionLabel && onAction && (
          <AnimatedPressable
            onPress={onAction}
            scaleValue={0.97}
            hapticFeedback="light"
            style={[styles.primaryBtn, { backgroundColor: colors.brand }]}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
          >
            <Text style={[styles.primaryBtnText, { color: colors.background }]}>{actionLabel}</Text>
          </AnimatedPressable>
        )}
        {secondaryActionLabel && onSecondaryAction && (
          <AnimatedPressable
            onPress={onSecondaryAction}
            scaleValue={0.97}
            hapticFeedback="light"
            style={[styles.secondaryBtn, { borderColor: colors.border }]}
            accessibilityRole="button"
            accessibilityLabel={secondaryActionLabel}
          >
            <Text style={[styles.secondaryBtnText, { color: colors.textPrimary }]}>{secondaryActionLabel}</Text>
          </AnimatedPressable>
        )}
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Space.xxl,
    paddingHorizontal: Space.lg,
  },
  stateIcon: {
    marginBottom: Space.md,
  },
  loadingText: {
    marginTop: Space.md,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  // Skeleton placeholders (match final layout geometry)
  skeletonGraphic: {
    width: 80,
    height: 80,
    borderRadius: Radius.full,
    backgroundColor: colors.surfaceAlt,
  },
  skeletonTitle: {
    width: 140,
    height: 18,
    borderRadius: Radius.sm,
    marginTop: Space.md,
    backgroundColor: colors.surfaceAlt,
  },
  skeletonSubtitle: {
    width: 200,
    height: 14,
    borderRadius: Radius.sm,
    marginTop: Space.xs,
    backgroundColor: colors.surfaceAlt,
  },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    textAlign: 'center',
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    marginBottom: Space.xs,
  },
  subtitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    textAlign: 'center',
    letterSpacing: TypographyV2.body.letterSpacing,
    lineHeight: TypographyV2.body.lineHeight,
    marginBottom: Space.lg,
  },
  actionRow: {
    flexDirection: 'row',
    gap: Space.sm,
    alignItems: 'center',
  },
  primaryBtn: {
    paddingHorizontal: Space.lg,
    paddingVertical: Space.smMd,
    borderRadius: Radius.lg,
  },
  primaryBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  secondaryBtn: {
    paddingHorizontal: Space.lg,
    paddingVertical: Space.smMd,
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard,
  },
  secondaryBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
});
