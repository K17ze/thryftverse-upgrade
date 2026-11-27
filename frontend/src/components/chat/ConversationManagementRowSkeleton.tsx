import React from 'react';
import { View } from 'react-native';
import { Control, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { SkeletonGeometry } from '../../theme/skeletonGeometry';
import { SkeletonBlock } from '../flagship/skeleton/SkeletonPrimitives';
import { ConversationManagementRowGeometry } from './ConversationManagementRow';

/**
 * The loading state of `ConversationManagementRow` — the row Archived Conversations and Muted
 * Conversations render.
 *
 * It is placed beside that row and reads that row's own geometry: the same `ConversationManagementRowGeometry`
 * height, the same `AvatarSize.thread` block, the same gaps, the same `Control.row` action cells, and text
 * placeholders at the line heights of the two roles the row actually draws (`TypographyV2.body` and
 * `TypographyV2.meta`). Before this, these two screens rendered `SkeletonLoader`'s
 * `ConversationListSkeleton` — a 50pt circle the screen never draws, 12pt and 10pt bars for text that renders
 * at 20pt and 16pt, and no reservation for the 74pt row — so the list jumped roughly twice the placeholder's
 * height the moment the data arrived, and showed an object the populated screen does not contain.
 *
 * The line lengths come from `SkeletonGeometry.width` rather than pixel counts: the row's width is a fact
 * about the device, and a placeholder has no business naming one.
 */
function RowPlaceholder() {
  return (
    <View
      style={{
        minHeight: ConversationManagementRowGeometry.height,
        flexDirection: 'row',
        alignItems: 'center',
        marginLeft: Space.md,
      }}
      accessible
      accessibilityRole="text"
      accessibilityLabel="Loading conversations"
    >
      <View style={{ minWidth: 0, flex: 1, minHeight: ConversationManagementRowGeometry.height, flexDirection: 'row', alignItems: 'center', gap: Space.md }}>
        <SkeletonBlock
          width={ConversationManagementRowGeometry.avatar}
          height={ConversationManagementRowGeometry.avatar}
          radius={Radius.full}
          shimmer
        />
        <View style={{ minWidth: 0, flex: 1, gap: Space.xxsXs }}>
          <View style={{ minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: Space.sm }}>
            <SkeletonBlock
              width={SkeletonGeometry.width.long}
              height={TypographyV2.body.lineHeight}
              radius={Radius.sm}
              style={{ minWidth: 0, flex: 1 }}
            />
            <SkeletonBlock
              width={ConversationManagementRowGeometry.avatar}
              height={TypographyV2.meta.lineHeight}
              radius={Radius.sm}
            />
          </View>
          <SkeletonBlock
            width={SkeletonGeometry.width.mid}
            height={TypographyV2.meta.lineHeight}
            radius={Radius.sm}
          />
        </View>
      </View>
      <SkeletonBlock
        width={ConversationManagementRowGeometry.actionWidth}
        height={Control.row}
        radius={Radius.lg}
      />
      <SkeletonBlock
        width={ConversationManagementRowGeometry.actionWidth}
        height={Control.row}
        radius={Radius.lg}
      />
    </View>
  );
}

export function ConversationManagementRowSkeleton({ count = 5 }: { count?: number }) {
  return (
    <View>
      {Array.from({ length: count }).map((_, i) => (
        <RowPlaceholder key={i} />
      ))}
    </View>
  );
}
