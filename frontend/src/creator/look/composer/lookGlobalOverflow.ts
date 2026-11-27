/**
 * lookGlobalOverflow — global overflow groups + context-tool dedup for
 * the Look composer.
 *
 * Extracted from LookComposerScreen — pure relocation, no changes.
 * Canvas / Project / Accessibility / Help — grouped like the Poster
 * composer's overflow sheet. Rendered after the context tools and one
 * hairline divider.
 */

import type { NativeStackNavigationProp, RootStackParamList } from '../../../navigation/types';
import type { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { ToolDefinition } from '../../core/toolRegistry';
import type { GlobalOverflowGroup } from './LookOverflowMenu';
import type { LookComposerStateResult } from './useLookComposerState';

/** The translator this builder accepts — injected by the controller so the
 *  module stays pure. Same shape `useAppTranslation('creator')` returns. */
type LookOverflowTranslate = ReturnType<typeof useAppTranslation>['t'];

export function buildLookGlobalOverflow({
  cs,
  navigation,
  canExportDraft,
  handleExportDraftImage,
  canSaveVideo,
  videoSaveStatus,
  videoSaveProgress,
  handleSaveVideo,
  handleStopVideoSave,
  contextOverflowTools,
  railToolIds,
  t,
}: {
  cs: LookComposerStateResult;
  navigation: NativeStackNavigationProp<RootStackParamList, 'CreatorStudio'>;
  canExportDraft: boolean;
  handleExportDraftImage: () => Promise<void>;
  canSaveVideo: boolean;
  videoSaveStatus: 'idle' | 'saving';
  videoSaveProgress: number;
  handleSaveVideo: () => Promise<void>;
  handleStopVideoSave: () => void;
  contextOverflowTools: ToolDefinition[];
  railToolIds?: readonly string[];
  t: LookOverflowTranslate;
}): {
  globalOverflowGroups: GlobalOverflowGroup[];
  overflowContextTools: ToolDefinition[];
  moreSummary: { count: number; firstLabel?: string };
} {
  const {
    showSafeZone,
    setShowSafeZone,
    setShowBackground,
    setShowPreview,
    setShowSettings,
    setShowLayers,
    setShowA11yMove,
    setShowA11yZOrder,
    setShowA11yTransform,
    setShowHelp,
    setShowOverflow,
  } = cs;

  // ── Global overflow groups ───────────────────────────────────────────
  const authoredGlobalGroups: GlobalOverflowGroup[] = [
    {
      id: 'canvas',
      items: [
        { id: 'look-background', icon: 'color-palette-outline', glyph: 'palette', label: t('look.overflow.background', { defaultValue: 'Background' }), onPress: () => { setShowBackground(true); setShowOverflow(false); } },
        { id: 'look-safe-area', icon: showSafeZone ? 'scan-circle-outline' : 'scan-outline', glyph: 'safe-zone', selected: showSafeZone, label: showSafeZone ? t('look.overflow.safeAreaOn', { defaultValue: 'Safe Area On' }) : t('look.overflow.safeArea', { defaultValue: 'Safe Area' }), onPress: () => { setShowSafeZone(!showSafeZone); setShowOverflow(false); } },
      ],
    },
    {
      id: 'project',
      items: [
        { id: 'look-preview', icon: 'eye-outline', label: t('look.overflow.preview', { defaultValue: 'Preview' }), onPress: () => { setShowPreview(true); setShowOverflow(false); } },
        ...(canExportDraft
          ? [{ id: 'look-export', icon: 'download-outline' as const, label: t('look.overflow.exportImage', { defaultValue: 'Export image' }), onPress: () => { setShowOverflow(false); void handleExportDraftImage(); } }]
          : []),
        // Saving the edited clip. The item is only offered when the on-device
        // pipeline already accepted this frame, and while the save runs the
        // item becomes the Stop — one row, one truthful action, with the real
        // progress in its name. A second "in progress" row nobody can press
        // would be decoration.
        //
        // Both forms keep the sheet open. A save outlives the sheet if the
        // sheet closes, and then nothing on the screen reports it or offers to
        // stop it; keeping the sheet open is what makes the progress visible
        // and the stop reachable. Dismissing it does not cancel the save —
        // the save is cancelled by leaving the composer.
        ...(canSaveVideo
          ? videoSaveStatus === 'saving'
            ? [{
                id: 'look-stop-video-save',
                icon: 'stop-circle-outline' as const,
                label: videoSaveProgress > 0
                  ? t('look.overflow.stopSaveVideoProgress', { percent: Math.round(videoSaveProgress * 100), defaultValue: 'Stop saving video {{percent}}%' })
                  : t('look.overflow.stopSaveVideo', { defaultValue: 'Stop saving video' }),
                keepSheetOpen: true,
                onPress: () => { handleStopVideoSave(); },
              }]
            : [{
                id: 'look-save-video',
                icon: 'download-outline' as const,
                label: t('look.overflow.saveVideo', { defaultValue: 'Save video' }),
                keepSheetOpen: true,
                onPress: () => { void handleSaveVideo(); },
              }]
          : []),
        { id: 'look-drafts', icon: 'document-outline', label: t('look.overflow.drafts', { defaultValue: 'Drafts' }), onPress: () => { navigation.navigate('CreatorDraftList'); setShowOverflow(false); } },
        { id: 'look-settings', icon: 'settings-outline', label: t('look.overflow.settings', { defaultValue: 'Settings' }), onPress: () => { setShowSettings(true); setShowOverflow(false); } },
      ],
    },
    {
      id: 'accessibility',
      items: [
        { id: 'look-layers', icon: 'layers-outline', glyph: 'layers', label: t('look.overflow.layers', { defaultValue: 'Layers' }), onPress: () => { setShowLayers(true); setShowOverflow(false); } },
        { id: 'look-a11y-move', icon: 'accessibility-outline', label: t('look.overflow.move', { defaultValue: 'Move' }), onPress: () => { setShowA11yMove(true); setShowOverflow(false); } },
        { id: 'look-a11y-arrange', icon: 'swap-vertical-outline', glyph: 'arrange', label: t('look.overflow.arrange', { defaultValue: 'Arrange' }), onPress: () => { setShowA11yZOrder(true); setShowOverflow(false); } },
        { id: 'look-a11y-transform', icon: 'resize-outline', label: t('look.overflow.resizeRotate', { defaultValue: 'Resize & rotate' }), onPress: () => { setShowA11yTransform(true); setShowOverflow(false); } },
      ],
    },
    {
      id: 'help',
      items: [
        { id: 'look-help', icon: 'help-circle-outline', label: t('look.overflow.help', { defaultValue: 'Help' }), onPress: () => { setShowHelp(true); setShowOverflow(false); } },
      ],
    },
  ];

  // Filter out tools already visible in the rail (no merging labels, no deleting capabilities)
  const railIdSet = new Set(railToolIds ?? []);
  const globalOverflowGroups: GlobalOverflowGroup[] = authoredGlobalGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !railIdSet.has(item.id)),
    }))
    .filter((group) => group.items.length > 0);

  // Dedup safety net — a context tool never repeats a global tool. The key
  // is the tool `id` ONLY: labels are `t()` output, so two distinct tools
  // that resolve to the same string (a shared translation, or a future
  // locale collision) must both survive — dropping one by label would
  // silently remove a real action.
  const globalToolIds = new Set<string>();
  for (const group of globalOverflowGroups) {
    for (const item of group.items) {
      globalToolIds.add(item.id);
    }
  }
  const seenContextToolIds = new Set<string>();
  const overflowContextTools = contextOverflowTools.filter((tool) => {
    if (globalToolIds.has(tool.id)) return false;
    if (seenContextToolIds.has(tool.id)) return false;
    seenContextToolIds.add(tool.id);
    return true;
  });

  // Build moreSummary from context overflow list actually shown.
  // LookOverflowMenu shows deletes last, so prefer first non-delete then first.
  const count = overflowContextTools.length;
  let firstLabel: string | undefined;
  if (count > 0) {
    const nonDelete = overflowContextTools.find((tool) => !tool.id.endsWith('-delete'));
    firstLabel = (nonDelete ?? overflowContextTools[0])?.label;
  }

  return { globalOverflowGroups, overflowContextTools, moreSummary: { count, firstLabel } };
}
