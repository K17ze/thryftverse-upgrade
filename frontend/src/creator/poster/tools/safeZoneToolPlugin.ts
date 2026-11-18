/**
 * safeZoneToolPlugin — the first tool migrated to the CreatorToolPlugin
 * contract (D1), proving the registry end-to-end without a rewrite.
 *
 * Why safe-zone: it is the simplest real tool — a leaf toggle with no
 * selection dependency, no capability gate, and an `active` state that
 * exercises the env-driven `build`. Before migration it was one inline
 * mk(...) entry inside sharedOverflow; now it is a self-describing
 * plugin whose rail contribution the registry resolves per context.
 *
 * The contribution's `contexts` list is exactly the set of poster
 * contexts whose ToolGroup spreads sharedOverflow — identical visible
 * behavior to the pre-migration wiring (poster-multi-select never had
 * the safe-zone item and still does not).
 */

import type { CreatorToolPlugin } from '../plugins/CreatorToolPlugin';
import type { BuildPosterToolRailInput } from '../posterToolRailConfig';

export const SAFE_ZONE_TOOL_ID = 'safe-zone';

/**
 * Builds the safe-zone tool plugin bound to the poster composer's host
 * bag. The host supplies `showSafeZone` (drives `active`) and
 * `setShowSafeZone` (the toggle) — the same two fields the pre-migration
 * mk(...) closure captured.
 */
export type SafeZoneToolHost = Pick<BuildPosterToolRailInput, 'showSafeZone' | 'setShowSafeZone' | 't'>;

export function createSafeZoneToolPlugin(): CreatorToolPlugin<SafeZoneToolHost> {
  return {
    id: SAFE_ZONE_TOOL_ID,
    // ISnapEditorOrdered — orders relative to other plugin contributions
    // in the same lane. The authored rail order is unaffected: the config
    // places resolved plugin items at safe-zone's original slot.
    order: 500,
    contributions: [
      {
        slot: 'railItem',
        lane: 'overflow',
        contexts: [
          'poster-photo-default',
          'poster-video-default',
          'poster-media-selected',
          'poster-text-selected',
          'poster-sticker-selected',
          'poster-product-selected',
        ],
        build: (host) => ({
          id: SAFE_ZONE_TOOL_ID,
          label: host.t('poster.toolRail.safeZone'),
          icon: 'scan-outline',
          glyph: 'safe-zone',
          active: host.showSafeZone,
          onPress: () => host.setShowSafeZone((prev) => !prev),
          accessibilityLabel: host.t('poster.toolRail.safeZone'),
          accessibilityHint: host.t('poster.toolRail.safeZoneHint'),
        }),
      },
    ],
  };
}
