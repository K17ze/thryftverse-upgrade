/**
 * lookGlobalOverflow tests — the Project group's save affordances.
 *
 * The rule these tests hold is the one the composer has always followed: an
 * action appears only when it can be performed, and while it is being
 * performed the row that appears is the one whose press does the only thing
 * still available — stop. There is no disabled row, no decorative "in
 * progress" row nobody can press, and no control that outlives the pipeline
 * that offered it.
 */
import { describe, it, expect, vi } from 'vitest';

import { buildLookGlobalOverflow } from '../lookGlobalOverflow';
import { buildRailContract } from '../../../controls/railContract';
import type { ToolDefinition } from '../../../core/toolRegistry';
// Resolves defaultValue (with {{var}} interpolation) so label assertions
// and label-based dedup still see the English copy.
const translate = ((key: string, opts?: Record<string, unknown>) => {
  const template = (opts?.defaultValue as string | undefined) ?? key;
  return template.replace(/{{(\w+)}}/g, (_m, name) => String(opts?.[name] ?? ''));
}) as never;


import type { GlobalOverflowGroup } from '../LookOverflowMenu';
import type { LookComposerStateResult } from '../useLookComposerState';

type BuildArgs = Parameters<typeof buildLookGlobalOverflow>[0];

function baseCs() {
  const setters = {
    setShowBackground: vi.fn(), setShowSafeZone: vi.fn(), showSafeZone: false,
    setShowPreview: vi.fn(), setShowSettings: vi.fn(), setShowLayers: vi.fn(),
    setShowA11yMove: vi.fn(), setShowA11yZOrder: vi.fn(), setShowA11yTransform: vi.fn(),
    setShowHelp: vi.fn(), setShowOverflow: vi.fn(),
  };
  return setters as unknown as LookComposerStateResult & typeof setters;
}

function build(overrides: Partial<BuildArgs> = {}) {
  const cs = baseCs();
  const navigation = { navigate: vi.fn() } as unknown as BuildArgs['navigation'];
  const args: BuildArgs = {
    cs,
    navigation,
    canExportDraft: false,
    handleExportDraftImage: vi.fn(async () => {}),
    canSaveVideo: false,
    videoSaveStatus: 'idle',
    videoSaveProgress: 0,
    handleSaveVideo: vi.fn(async () => {}),
    handleStopVideoSave: vi.fn(),
    contextOverflowTools: [],
    t: translate,
    ...overrides,
  };
  return { result: buildLookGlobalOverflow(args), cs, args };
}

function projectItems(groups: GlobalOverflowGroup[]) {
  return groups.find((g) => g.id === 'project')?.items ?? [];
}

describe('the Save video affordance', () => {
  it('is absent when the on-device pipeline has not accepted this frame', () => {
    const { result } = build({ canSaveVideo: false });
    const ids = projectItems(result.globalOverflowGroups).map((i) => i.id);
    expect(ids).not.toContain('look-save-video');
    expect(ids).not.toContain('look-stop-video-save');
  });

  it('offers the save when the pipeline has, and stays open to show it running', () => {
    const { result, cs, args } = build({ canSaveVideo: true });
    const item = projectItems(result.globalOverflowGroups).find((i) => i.id === 'look-save-video');
    expect(item).toBeDefined();
    expect(item!.label).toBe('Save video');
    expect(item!.keepSheetOpen).toBe(true);
    item!.onPress();
    expect(args.handleSaveVideo).toHaveBeenCalled();
    // Closing the sheet here would hide the progress this row is about to
    // report and the Stop it turns into.
    expect(cs.setShowOverflow).not.toHaveBeenCalled();
  });

  it('becomes the stop, carrying the real progress, while the save runs', () => {
    const { result, args } = build({
      canSaveVideo: true,
      videoSaveStatus: 'saving',
      videoSaveProgress: 0.423,
    });
    const ids = projectItems(result.globalOverflowGroups).map((i) => i.id);
    expect(ids).toContain('look-stop-video-save');
    expect(ids).not.toContain('look-save-video');

    const item = projectItems(result.globalOverflowGroups).find((i) => i.id === 'look-stop-video-save')!;
    expect(item.label).toBe('Stop saving video 42%');
    item.onPress();
    expect(args.handleStopVideoSave).toHaveBeenCalled();
  });

  it('does not invent a percentage before the pipeline has reported one', () => {
    const { result } = build({ canSaveVideo: true, videoSaveStatus: 'saving', videoSaveProgress: 0 });
    const item = projectItems(result.globalOverflowGroups).find((i) => i.id === 'look-stop-video-save')!;
    expect(item.label).toBe('Stop saving video');
    expect(item.label).not.toContain('%');
  });

  it.each([
    ['stopping', 'Stopping video save…'],
    ['savingToPhotos', 'Adding video to Photos…'],
  ] as const)('shows a status row when the save is %s, even if the current frame is no longer saveable', (status, label) => {
    const { result } = build({ canSaveVideo: false, videoSaveStatus: status });
    const items = projectItems(result.globalOverflowGroups);
    expect(items.find((item) => item.id === 'look-video-save-progress')).toMatchObject({ label, disabled: true });
    expect(items.some((item) => item.id === 'look-stop-video-save')).toBe(false);
  });

  it('leaves the sheet open while a save is running, so the row can be pressed', () => {
    const { result, cs } = build({ canSaveVideo: true, videoSaveStatus: 'saving', videoSaveProgress: 0.2 });
    const item = projectItems(result.globalOverflowGroups).find((i) => i.id === 'look-stop-video-save')!;
    expect(item.keepSheetOpen).toBe(true);
    item.onPress();
    expect(cs.setShowOverflow).not.toHaveBeenCalled();
  });

  it('does not keep the sheet open for rows that hand off to another surface', () => {
    const { result } = build({ canSaveVideo: true, canExportDraft: true });
    const rows = projectItems(result.globalOverflowGroups);
    for (const item of rows) {
      if (item.id === 'look-save-video' || item.id === 'look-stop-video-save') continue;
      expect(item.keepSheetOpen).toBeUndefined();
    }
  });

  it('never offers the same action under two ids', () => {
    const { result } = build({ canSaveVideo: true });
    const labels = projectItems(result.globalOverflowGroups).map((i) => i.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});

describe('the rest of the group is unchanged', () => {
  it('keeps preview, drafts and settings available', () => {
    const { result } = build();
    const ids = projectItems(result.globalOverflowGroups).map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(['look-preview', 'look-drafts', 'look-settings']));
  });

  it('still offers the image export independently of the video save', () => {
    const withImageOnly = projectItems(build({ canExportDraft: true, canSaveVideo: false }).result.globalOverflowGroups)
      .map((i) => i.id);
    expect(withImageOnly).toContain('look-export');
    expect(withImageOnly).not.toContain('look-save-video');

    const withBoth = projectItems(build({ canExportDraft: true, canSaveVideo: true }).result.globalOverflowGroups)
      .map((i) => i.id);
    expect(withBoth).toEqual(expect.arrayContaining(['look-export', 'look-save-video']));
  });

  it('keeps a context tool from repeating a global one', () => {
    const { result } = build({
      canSaveVideo: true,
      contextOverflowTools: [{
        id: 'look-save-video',
        label: 'Save video',
        icon: 'download-outline',
        onPress: vi.fn(),
        accessibilityLabel: 'Save video',
      } as never],
    });
    expect(result.overflowContextTools).toHaveLength(0);
  });

  it('dedups on id only — a shared label never drops a distinct tool', () => {
    // Two context tools resolving to the same translated label are still two
    // different actions; label equality must not silently remove one.
    const { result } = build({
      contextOverflowTools: [
        { id: 'ctx-tool-a', label: 'Same words', icon: 'star', onPress: vi.fn(), accessibilityLabel: 'A' } as never,
        { id: 'ctx-tool-b', label: 'Same words', icon: 'star', onPress: vi.fn(), accessibilityLabel: 'B' } as never,
      ],
    });
    expect(result.overflowContextTools.map((t) => t.id)).toEqual(['ctx-tool-a', 'ctx-tool-b']);
  });

  it('keeps a context tool whose label matches a global label but whose id differs', () => {
    const { result } = build({
      canSaveVideo: true,
      contextOverflowTools: [{
        id: 'ctx-save-variant',
        label: 'Save video', // same resolved copy as the global 'look-save-video' row
        icon: 'download-outline',
        onPress: vi.fn(),
        accessibilityLabel: 'Save video variant',
      } as never],
    });
    expect(result.overflowContextTools.map((t) => t.id)).toEqual(['ctx-save-variant']);
  });
});

it('omits pinned stickers and global look-layers, includes layout in overflow', () => {
  const toolFactory = (id: string, label: string): ToolDefinition => ({
    id,
    label,
    icon: 'star',
    accessibilityLabel: label,
    onPress: vi.fn(),
  });

  const text = toolFactory('text', 'Text');
  const items = toolFactory('items', 'Items');
  const lookLayers = toolFactory('look-layers', 'Look Layers');
  const layout = toolFactory('layout', 'Layout');
  const stickers = toolFactory('stickers', 'Stickers');

  const contract = buildRailContract({
    context: 'look-default',
    groups: [
      {
        context: 'look-default',
        primary: [text, items, lookLayers, layout],
        overflow: [stickers],
      },
    ],
    pinnedToolIds: new Set(['stickers']),
    primaryLimit: 4,
  });

  const { result } = build({contextOverflowTools: contract.overflow, railToolIds: contract.cells.map((cell) => cell.id)});

  expect(result.overflowContextTools.map(t => t.id)).toEqual(['layout']);
  expect(result.globalOverflowGroups.flatMap(group=>group.items)).not.toContainEqual(expect.objectContaining({ id: 'look-layers' }));
  expect(result.moreSummary).toEqual({ count: 1, firstLabel: 'Layout' });
});
