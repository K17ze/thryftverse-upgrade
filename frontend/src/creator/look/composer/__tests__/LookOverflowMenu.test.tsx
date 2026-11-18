/**
 * The overflow sheet's own behaviour: what pressing a row does to the sheet.
 *
 * `lookGlobalOverflow.test.ts` covers which rows exist and what they carry.
 * This covers the other half, which is what a person actually meets: a row that
 * starts work the sheet has to show keeps the sheet open; a row that hands off
 * to another surface closes it. The Save-video row is taken from the real
 * builder so the two halves are checked against the same rows.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { LookOverflowMenu, type GlobalOverflowGroup } from '../LookOverflowMenu';
import { AccessibilityPreferencesProvider } from '../../../../context/AccessibilityPreferencesContext';
import { buildLookGlobalOverflow } from '../lookGlobalOverflow';
// Resolves defaultValue (with {{var}} interpolation) so label assertions
// and label-based dedup still see the English copy.
const translate = ((key: string, opts?: Record<string, unknown>) => {
  const template = (opts?.defaultValue as string | undefined) ?? key;
  return template.replace(/{{(\w+)}}/g, (_m, name) => String(opts?.[name] ?? ''));
}) as never;


import type { LookComposerStateResult } from '../useLookComposerState';

const colors = {
  textPrimary: '#111111', textSecondary: '#666666', textMuted: '#999999',
  brand: '#2D68FF', brandLight: 'rgba(45,104,255,0.12)',
  danger: '#FF3B30', success: '#34C759', warning: '#FF9500',
  dangerText: '#FF3B30', successText: '#34C759', warningText: '#FF9500',
  surface: '#FFFFFF', surfaceAlt: '#F5F5F5', surfaceElevated: '#EEEEEE',
  border: '#E5E5E5',
};

vi.mock('../../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors, isDark: false }),
}));

// `OverflowItem` reads haptics for its press feedback. The sheet's own
// behaviour is what this file tests, so the feedback is stubbed.
vi.mock('../../../../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), rigid: vi.fn(), soft: vi.fn(),
    success: vi.fn(), error: vi.fn(), warning: vi.fn(), selection: vi.fn(),
    patterns: {}, playPattern: vi.fn(),
  }),
}));

const setShowOverflow = vi.fn();
const handleSaveVideo = vi.fn();
const handleStopVideoSave = vi.fn();

function composerState(): LookComposerStateResult {
  return {
    showSafeZone: false,
    setShowSafeZone: vi.fn(),
    setShowBackground: vi.fn(),
    setShowPreview: vi.fn(),
    setShowSettings: vi.fn(),
    setShowLayers: vi.fn(),
    setShowA11yMove: vi.fn(),
    setShowA11yZOrder: vi.fn(),
    setShowA11yTransform: vi.fn(),
    setShowHelp: vi.fn(),
    setShowOverflow,
  } as unknown as LookComposerStateResult;
}

function renderSheet(groups: GlobalOverflowGroup[]) {
  let tree: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      // The row components read the accessibility preferences for their press
      // feedback, so the sheet is rendered inside that provider, as
      // `useInfiniteList.test.ts` does for hooks.
      React.createElement(
        AccessibilityPreferencesProvider,
        null,
        <LookOverflowMenu
          showOverflow
          topInset={0}
          screenHeight={800}
          overflowContextTools={[]}
          globalOverflowGroups={groups}
          exportQuality="feed"
          onExportQualityChange={vi.fn()}
          showExportQuality={false}
          setShowOverflow={setShowOverflow}
          colors={colors as never}
        />,
      ),
    );
  });
  return tree!;
}

/**
 * Press the row a person would read.
 *
 * A row is a wrapped, memoised component, so its type is not a reliable search
 * key here; the text the sheet paints is exactly what the interface offers, so
 * the label is the handle. From the label the walk goes up to the nearest
 * pressable ancestor — the handler a finger actually reaches.
 */
/**
 * react-test-renderer reports a host component as its own name, so React
 * Native's `<Text>` appears as "Text". The harness types model component
 * types, not host names, hence the read through `unknown` here rather than a
 * comparison the compiler can check.
 */
const isTextHost = (node: TestRenderer.ReactTestInstance) =>
  (node.type as unknown as string) === 'Text';

function pressRow(tree: TestRenderer.ReactTestRenderer, label: string) {
  // A row's label is the only handle in the rendered tree that a person can
  // actually see, so it is the handle the test uses too.
  const texts = tree.root.findAll(isTextHost);
  const labelNode = texts.find((n) => String(n.props.children) === label);
  if (!labelNode) {
    throw new Error(`no row labelled "${label}" was rendered (labels on screen: ${texts.map((n) => String(n.props.children)).join(', ')})`);
  }
  let node: TestRenderer.ReactTestInstance | null = labelNode;
  while (node && typeof node.props?.onPress !== 'function') node = node.parent;
  if (!node) throw new Error(`the row "${label}" has no pressable parent`);
  act(() => { node!.props.onPress(); });
}

function realGroups(overrides: Record<string, unknown> = {}) {
  return buildLookGlobalOverflow({
    cs: composerState(),
    navigation: { navigate: vi.fn() } as never,
    canExportDraft: false,
    handleExportDraftImage: vi.fn(),
    canSaveVideo: true,
    videoSaveStatus: 'idle',
    videoSaveProgress: 0,
    handleSaveVideo,
    handleStopVideoSave,
    contextOverflowTools: [],
    t: translate,
    ...overrides,
  }).globalOverflowGroups;
}

describe('pressing a row in the overflow sheet', () => {
  beforeEach(() => {
    setShowOverflow.mockReset();
    handleSaveVideo.mockReset();
    handleStopVideoSave.mockReset();
  });

  it('keeps the sheet open when the row starts a save, so the progress has a place to be seen', () => {
    const tree = renderSheet(realGroups());
    pressRow(tree, 'Save video');

    expect(handleSaveVideo).toHaveBeenCalled();
    expect(setShowOverflow).not.toHaveBeenCalled();
  });

  it('keeps the sheet open when the running save is stopped from it', () => {
    const tree = renderSheet(realGroups({
      videoSaveStatus: 'saving',
      videoSaveProgress: 0.423,
    }));
    pressRow(tree, 'Stop saving video 42%');

    expect(handleStopVideoSave).toHaveBeenCalled();
    expect(setShowOverflow).not.toHaveBeenCalled();
  });

  it('closes the sheet for a row that hands off to another surface', () => {
    const tree = renderSheet(realGroups());
    pressRow(tree, 'Preview');

    expect(setShowOverflow).toHaveBeenCalledWith(false);
  });

  it('closes the sheet for the image export, which needs no progress of its own', () => {
    const handleExportDraftImage = vi.fn();
    const tree = renderSheet(realGroups({ canExportDraft: true, handleExportDraftImage }));
    pressRow(tree, 'Export image');

    expect(setShowOverflow).toHaveBeenCalledWith(false);
  });
});
