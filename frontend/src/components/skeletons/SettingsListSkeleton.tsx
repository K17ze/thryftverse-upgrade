import React from 'react';
import { View } from 'react-native';
import { SkeletonLoader } from '../SkeletonLoader';
import { Radius } from '../../theme/designTokens';
import { SETTINGS_ROW_LAYOUT } from '../settings/SettingsRow';

/**
 * The loading stand-in for a settings row, drawn from the row's own declared
 * geometry rather than a hand-written copy of it.
 *
 * Until 2026-11-19 this file restated the row and the copy did not match what
 * `SettingsRow` draws. Measured against the row's own stylesheet: a 44pt round blob
 * in place of a 28×28 slot holding a 24pt glyph, bars at the type roles' font
 * sizes (15 and 12) instead of the line boxes those roles occupy (21 and 18), a
 * 12pt gap where the row uses 8pt, no declared row floor, and an 18pt circle where
 * the row shows a right-aligned value. A skeleton row measured 68pt against a live
 * row of 52pt (title only) or 64pt (title plus subtitle), and every title began
 * 20pt further right until the data arrived — a visible sideways jump on four
 * screens (SettingsScreen, PaymentsScreen, BlockedUsersScreen,
 * RestrictedAccountsScreen) at the moment the screen commits.
 *
 * The row geometry now lives in `SETTINGS_ROW_LAYOUT`, which the row's own styles
 * read, so the placeholder and the row cannot drift apart. The bars are the line
 * boxes; the leading placeholder is the glyph's own box inside the slot the row
 * reserves, at a small radius rather than a circle, because the row's leading visual
 * is a glyph and a round blob reads as an avatar that never arrives.
 */
function SettingsRowSkeleton() {
  const layout = SETTINGS_ROW_LAYOUT;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        alignItems: 'center',
        flexDirection: 'row',
        gap: layout.gap,
        minHeight: layout.minHeight,
        paddingHorizontal: layout.paddingHorizontal,
        paddingVertical: layout.paddingVertical,
      }}
    >
      <View
        style={{
          alignItems: 'center',
          height: layout.iconSlot,
          justifyContent: 'center',
          width: layout.iconSlot,
        }}
      >
        <SkeletonLoader
          borderRadius={Radius.sm}
          height={layout.glyphSize}
          width={layout.glyphSize}
        />
      </View>
      <View style={{ flex: 1, gap: layout.textGap, minWidth: 0 }}>
        <SkeletonLoader
          borderRadius={Radius.sm}
          height={layout.titleRole.lineHeight}
          width="55%"
        />
        <SkeletonLoader
          borderRadius={Radius.sm}
          height={layout.subtitleRole.lineHeight}
          width="75%"
        />
      </View>
      {/* The row's right column holds a value line, not a control. */}
      <SkeletonLoader
        borderRadius={Radius.sm}
        height={layout.valueRole.lineHeight}
        width={64}
      />
    </View>
  );
}

export function SettingsListSkeleton({ count = 5 }: { count?: number }) {
  // One declaration for the whole placeholder list, the way `MasonrySkeleton` declares
  // its loading container: the rows themselves are decorative stand-ins and are hidden
  // from the screen reader, so a reader hears "Loading settings" once, not once per row.
  return (
    <View
      accessible
      accessibilityLabel="Loading settings"
      accessibilityRole="progressbar"
    >
      {Array.from({ length: count }).map((_, i) => (
        <SettingsRowSkeleton key={i} />
      ))}
    </View>
  );
}
