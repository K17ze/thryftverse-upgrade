import React from 'react';
import { View } from 'react-native';
import { AvatarSize, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { SkeletonGeometry } from '../../theme/skeletonGeometry';
import { SkeletonBlock } from '../flagship/skeleton/SkeletonPrimitives';

/**
 * The loading state of a message-request row.
 *
 * It draws the shape `MessageRequestsScreen` renders: a 48pt identity block at `AvatarSize.thread` (the same
 * rung the screen's `AvatarRing size={48}` and every other media-bearing row in this app take), a name line at
 * `bodyStrong`, a handle line and a preview line at `meta`, at the same `Space.xxs` the text column uses, with
 * the row's own `Space.md` / `Space.sm` padding. Line lengths are proportions from `SkeletonGeometry.width`,
 * not pixel counts.
 *
 * It used to draw 52pt of avatar for a 48pt one, bars 16pt and 14pt tall for text that renders at 21pt and
 * 16pt, and a 36pt square the populated row never contains — measured by `.flagship/ops/wave78AppSkeletonGeometry.cjs`
 * against the screen rendered in the same file. The optional marketplace-context row a request can carry is not
 * invented here: a placeholder reserves the shape the surface is known to have, not a richer one.
 */
function RequestRowPlaceholder() {
  return (
    <View style={{ paddingVertical: Space.md, paddingHorizontal: Space.sm }} accessible accessibilityLabel="Loading message requests">
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: Space.smPlus }}>
        <SkeletonBlock width={AvatarSize.thread} height={AvatarSize.thread} radius={Radius.full} />
        <View style={{ flex: 1, gap: Space.xxs }}>
          <SkeletonBlock
            width={SkeletonGeometry.width.long}
            height={TypographyV2.bodyStrong.lineHeight}
            radius={Radius.sm}
          />
          <SkeletonBlock
            width={SkeletonGeometry.width.brief}
            height={TypographyV2.meta.lineHeight}
            radius={Radius.sm}
          />
          <SkeletonBlock
            width={SkeletonGeometry.width.mid}
            height={TypographyV2.meta.lineHeight}
            radius={Radius.sm}
          />
        </View>
      </View>
    </View>
  );
}

export function ConversationListSkeleton({ count = 6 }: { count?: number }) {
  return (
    <View>
      {Array.from({ length: count }).map((_, i) => (
        <RequestRowPlaceholder key={i} />
      ))}
    </View>
  );
}
