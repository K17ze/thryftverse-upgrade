import React from 'react';
import { ViewStyle } from 'react-native';
import { FlagshipHeader, type FlagshipHeaderVariant } from '../flagship/FlagshipHeader';

/**
 * ScreenHeader is an adapter over the app's one screen-chrome owner, `FlagshipHeader`.
 *
 * Until 2026-11-21 this file was a second implementation of the same role: its own 56pt bar with
 * 12pt horizontal and 6pt vertical padding, while every flagship screen drew `FlagshipHeader`'s 56pt
 * bar at 16pt / 8pt. Same role, same name in the reader's eye, two grammars — the "inconsistent
 * primitives" defect. The eleven call sites (My Orders, My Returns, Offers, Order Receipt ×5, Saved
 * Searches, Order detail chrome, Settings page, AI PoweredListing, Asset due diligence) now draw the
 * same bar as the rest of the app.
 *
 * The variant names stay as they were because that is the vocabulary these call sites use; they map
 * onto the owner's variants. `minimal` mapped to the owner's `pushed` bar: in the previous
 * implementation `minimal`, `modal`-as-used-here and `standard` produced identical output — the name
 * described nothing. `backButtonColor` is gone: no call site ever passed it, and the owner paints the
 * back glyph `textPrimary`, which is what every one of them wanted.
 *
 * Geometry is not restated here on purpose. The bar is `Control.topBar` (56pt) with `Space.md` /
 * `Space.xs` padding, and `Control.topBar`'s own comment carries the reference basis (a 56dp
 * `bundle_items_header_height`), which this round confirmed against the reference packages' compiled
 * chrome: snapchat writes its bar heights as literal 56dp ×4, depop authors one widget
 * `com.depop.depop_toolbar.DepopToolbar` declared by 42 of its layouts, ebay declares
 * `MaterialToolbar` ×41 and `AppBarLayout` ×30, and where chrome files contain literals at all they
 * are 24dp glyphs and 12–16sp labels (.flagship/ops/wave69ReferenceNavigationChrome.cjs →
 * .flagship/metrics/reference-navigation-chrome-wave69.json). One chrome widget, referenced everywhere,
 * is what the references ship; this file is now part of that one widget instead of a second one.
 */
export type ScreenHeaderVariant = 'standard' | 'large' | 'minimal' | 'modal';

interface ScreenHeaderProps {
  title: string;
  onBack?: () => void;
  rightAction?: React.ReactNode;
  variant?: ScreenHeaderVariant;
  style?: ViewStyle;
  showBackButton?: boolean;
  backIcon?: string;
  subtitle?: string;
}

const OWNER_VARIANT: Record<ScreenHeaderVariant, FlagshipHeaderVariant> = {
  standard: 'pushed',
  large: 'large',
  minimal: 'pushed',
  modal: 'modal',
};

export function ScreenHeader({
  title,
  onBack,
  rightAction,
  variant = 'standard',
  style,
  showBackButton = true,
  backIcon,
  subtitle }: ScreenHeaderProps) {
  return (
    <FlagshipHeader
      title={title}
      subtitle={subtitle}
      onBack={onBack}
      rightAction={rightAction}
      variant={OWNER_VARIANT[variant]}
      style={style}
      showBackButton={showBackButton}
      backIcon={backIcon}
    />
  );
}
