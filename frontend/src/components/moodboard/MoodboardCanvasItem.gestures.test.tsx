import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AspectRatio } from '../../theme/designTokens';

const mocks = vi.hoisted(() => ({
  gestures: [] as Array<{ kind: string; callbacks: Record<string, (...args: any[]) => void> }>,
  composedGesture: null as null | { kind: string },
  cachedImageUris: [] as string[],
}));

vi.mock('react-native-gesture-handler', () => {
  const create = (kind: string) => {
    const callbacks: Record<string, (...args: any[]) => void> = {};
    const gesture = {
      kind,
      callbacks,
      onStart(callback: (...args: any[]) => void) { callbacks.onStart = callback; return gesture; },
      onUpdate(callback: (...args: any[]) => void) { callbacks.onUpdate = callback; return gesture; },
      onEnd(callback: (...args: any[]) => void) { callbacks.onEnd = callback; return gesture; },
      minDistance() { return gesture; },
      minDuration() { return gesture; },
    };
    mocks.gestures.push(gesture);
    return gesture;
  };
  const combine = (kind: string) => (...gestures: unknown[]) => ({ kind, gestures });
  return {
    Gesture: {
      Pan: () => create('pan'),
      Pinch: () => create('pinch'),
      Rotation: () => create('rotation'),
      Tap: () => create('tap'),
      LongPress: () => create('longPress'),
      Race: combine('race'),
      Simultaneous: combine('simultaneous'),
    },
    GestureDetector: ({ children, gesture }: React.PropsWithChildren<{ gesture: { kind: string } }>) => {
      mocks.composedGesture = gesture;
      return <>{children}</>;
    },
  };
});
vi.mock('../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }),
}));
vi.mock('../../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn() }) }));
vi.mock('../../hooks/useFormattedPrice', () => ({ useFormattedPrice: () => ({ formatFromFiat: () => '£10' }) }));
// The recorded uri lets a test assert WHICH image a tile asked for — the
// attribution avatar, or no media at all on an unavailable tile.
vi.mock('../CachedImage', () => ({
  CachedImage: ({ uri }: { uri?: string }) => {
    if (typeof uri === 'string') mocks.cachedImageUris.push(uri);
    return null;
  },
}));
vi.mock('../common/AppIcon', () => ({ AppIcon: () => null }));
// This file asserts on the words a person reads, so it reads them out of the
// English bundle the app loads — not out of the component source.
vi.mock('../../i18n/useAppTranslation', async () => {
  const { appTranslationWithEnglish } = await import('../../__tests__/helpers/englishCopy');
  return appTranslationWithEnglish();
});

import { CanvasItem } from './MoodboardCanvasItem';
import type { MoodboardItem } from '../../services/moodboardApi';

beforeEach(() => {
  mocks.gestures.length = 0;
  mocks.composedGesture = null;
  mocks.cachedImageUris.length = 0;
});

describe('CanvasItem simultaneous transform callbacks', () => {
  it('commits the corrected shared center after pinch updates during a pan', () => {
    const onPositionCommit = vi.fn();
    const item: MoodboardItem = {
      id: 'item-1',
      sourceType: 'listing',
      listingId: 'listing-1',
      sourceLookId: null,
      mediaAssetId: null,
      imageUri: 'https://example.test/item.jpg',
      videoUri: '',
      mediaType: 'image',
      title: 'Test item',
      caption: '',
      price: 10,
      aspectRatio: AspectRatio.square,
      position: { x: 0.5, y: 0.5, scale: 1, rotation: 0 },
      addedAt: '2026-01-01T00:00:00.000Z',
      isDemo: false,
      revision: 1,
    };

    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <CanvasItem
          item={item}
          canvasWidth={300}
          canvasHeight={300}
          isSelected
          multiSelectMode={false}
          reducedMotion
          onSelect={vi.fn()}
          onPositionCommit={onPositionCommit}
          onLongPress={vi.fn()}
        />,
      );
    });

    const pan = mocks.gestures.find((gesture) => gesture.kind === 'pan');
    const pinch = mocks.gestures.find((gesture) => gesture.kind === 'pinch');
    expect(pan?.callbacks.onStart).toBeDefined();
    expect(pinch?.callbacks.onStart).toBeDefined();

    act(() => {
      pan!.callbacks.onStart();
      pan!.callbacks.onUpdate({ translationX: 100, translationY: 100 });
      pinch!.callbacks.onStart();
      pinch!.callbacks.onUpdate({ scale: 2 });
      pan!.callbacks.onEnd();
    });

    expect(onPositionCommit).toHaveBeenCalledWith('item-1', {
      x: 0.6,
      y: 0.6,
      scale: 2,
      rotation: 0,
    });
    act(() => tree.unmount());
  });

  it('a public viewer can tap a canvas item but cannot start a transform gesture', () => {
    const onPositionCommit = vi.fn();
    const onSelect = vi.fn();
    const item: MoodboardItem = {
      id: 'public-item', sourceType: 'listing', listingId: 'listing-public',
      sourceLookId: null, mediaAssetId: null, imageUri: 'https://example.test/public.jpg',
      videoUri: '', mediaType: 'image', title: 'Public item', caption: '', price: 10,
      aspectRatio: AspectRatio.square,
      position: { x: 0.5, y: 0.5, scale: 1, rotation: 0 },
      addedAt: '2026-01-01T00:00:00.000Z', isDemo: false, revision: 1,
    };

    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <CanvasItem
          item={item} canvasWidth={300} canvasHeight={300}
          isSelected={false} multiSelectMode={false} editable={false}
          reducedMotion onSelect={onSelect} onPositionCommit={onPositionCommit}
          onLongPress={vi.fn()}
        />,
      );
    });

    expect(mocks.composedGesture?.kind).toBe('tap');
    act(() => mocks.gestures.find((gesture) => gesture.kind === 'tap')?.callbacks.onEnd({ x: 10, y: 10 }));
    expect(onSelect).toHaveBeenCalledWith('public-item');
    expect(onPositionCommit).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });
});

// ---------------------------------------------------------------------------
// Curation grammar — the looks-backlog item 4 contracts on the tile:
//   - viewer-mode tap opens the item's source (look / listing);
//   - edit-mode tap stays selection even with tap-through wired;
//   - tiles with no source, and unavailable tiles, keep selection;
//   - a look item renders its source creator's attribution only when that
//     creator is not the board's curator;
//   - an unavailable tile renders the honest unavailable state and never
//     asks for media.
// ---------------------------------------------------------------------------

const CURATOR = 'curator-board';
const SOURCE_CREATOR = 'creator-look';

function curationItem(overrides: Partial<MoodboardItem> = {}): MoodboardItem {
  return {
    id: 'look-item',
    sourceType: 'look',
    listingId: '',
    sourceLookId: 'look-src',
    mediaAssetId: null,
    imageUri: 'https://example.test/look.jpg',
    videoUri: '',
    mediaType: 'image',
    title: 'Curated look',
    caption: '',
    price: 0,
    aspectRatio: AspectRatio.square,
    position: { x: 0.5, y: 0.5, scale: 1, rotation: 0 },
    addedAt: '2026-01-01T00:00:00.000Z',
    sourceCreator: { id: SOURCE_CREATOR, name: 'Aya', avatar: 'https://example.test/aya.png' },
    sourceUnavailable: false,
    isDemo: false,
    revision: 1,
    ...overrides,
  };
}

function renderCurationItem(props: Partial<React.ComponentProps<typeof CanvasItem>>) {
  const onSelect = vi.fn();
  const onOpenSource = vi.fn();
  const onPositionCommit = vi.fn();
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <CanvasItem
        item={curationItem()}
        canvasWidth={300}
        canvasHeight={300}
        isSelected={false}
        multiSelectMode={false}
        reducedMotion
        onSelect={onSelect}
        onPositionCommit={onPositionCommit}
        onLongPress={vi.fn()}
        onOpenSource={onOpenSource}
        curatorId={CURATOR}
        {...props}
      />,
    );
  });
  const tap = () =>
    act(() =>
      mocks.gestures.find((gesture) => gesture.kind === 'tap')?.callbacks.onEnd({ x: 10, y: 10 }),
    );
  return { tree, onSelect, onOpenSource, onPositionCommit, tap };
}

const renderedTexts = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root
    .findAllByType(Text)
    .map((node) => String(node.props.children ?? ''))
    .join('|');

describe('CanvasItem curation grammar', () => {
  it('a viewer tapping a look tile opens the source instead of selecting', () => {
    const { onSelect, onOpenSource, tap, tree } = renderCurationItem({ editable: false });
    tap();
    expect(onOpenSource).toHaveBeenCalledTimes(1);
    expect(onOpenSource.mock.calls[0][0].id).toBe('look-item');
    expect(onSelect).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('a viewer tapping a listing tile opens the product source', () => {
    const { onOpenSource, onSelect, tap, tree } = renderCurationItem({
      editable: false,
      item: curationItem({
        sourceType: 'listing',
        listingId: 'listing-9',
        sourceLookId: null,
        sourceCreator: null,
      }),
    });
    tap();
    expect(onOpenSource).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('edit mode keeps tap as selection even with tap-through wired', () => {
    const { onSelect, onOpenSource, tap, tree } = renderCurationItem({ editable: true });
    tap();
    expect(onSelect).toHaveBeenCalledWith('look-item');
    expect(onOpenSource).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('a viewer tapping a tile with no source keeps selection', () => {
    const { onSelect, onOpenSource, tap, tree } = renderCurationItem({
      editable: false,
      item: curationItem({
        sourceType: 'media',
        sourceLookId: null,
        sourceCreator: null,
      }),
    });
    tap();
    expect(onSelect).toHaveBeenCalledWith('look-item');
    expect(onOpenSource).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('an unavailable look tile never opens, renders no media, and says so', () => {
    const { onSelect, onOpenSource, tap, tree } = renderCurationItem({
      editable: false,
      item: curationItem({
        sourceUnavailable: true,
        imageUri: '',
        videoUri: '',
        sourceCreator: null,
      }),
    });
    tap();
    expect(onOpenSource).not.toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith('look-item');
    // The honest unavailable state: no media requested, the label rendered.
    expect(mocks.cachedImageUris).toHaveLength(0);
    expect(renderedTexts(tree)).toContain('Unavailable');
    act(() => tree.unmount());
  });

  it('renders the source creator attribution when it differs from the curator', () => {
    const { tree } = renderCurationItem({ editable: false });
    // The visual chip carries the avatar; the announcement carries the name.
    expect(mocks.cachedImageUris).toContain('https://example.test/aya.png');
    expect(renderedTexts(tree)).toContain('Aya');
    act(() => tree.unmount());
  });

  it('hides attribution for the curator\'s own look', () => {
    const { tree } = renderCurationItem({
      editable: false,
      item: curationItem({
        sourceCreator: { id: CURATOR, name: 'Aya', avatar: 'https://example.test/aya.png' },
      }),
    });
    expect(mocks.cachedImageUris).not.toContain('https://example.test/aya.png');
    expect(renderedTexts(tree)).not.toContain('Aya');
    act(() => tree.unmount());
  });

  it('announces the attribution and the open gesture to screen readers', () => {
    const { tree } = renderCurationItem({ editable: false });
    // The visual chip is decorative (accessible={false}) — the announcement
    // carries the attribution and the wired gesture instead.
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('by Aya');
    expect(json).toContain('Tap to open the source.');
    act(() => tree.unmount());
  });
});

// ---------------------------------------------------------------------------
// Wave 69 — the announcement grammar. Every state and gesture fragment of the
// tile's label and hint resolves from the moodboard catalogue (canvas.
// selectedState / tapToSelectState / videoItem / kindItem / dragHint /
// toggleSelection / playVideo / pauseVideo + hints), so the announcement
// follows the app's language and changes with the tile's state instead of
// freezing English literals into the component.
// ---------------------------------------------------------------------------

const announcementOf = (tree: TestRenderer.ReactTestRenderer) => JSON.stringify(tree.toJSON());

describe('CanvasItem announcement grammar', () => {
  it('announces the CURRENT selection state, not a static string', () => {
    const unselected = renderCurationItem({});
    const unselectedJson = announcementOf(unselected.tree);
    expect(unselectedJson).toContain('Canvas item: Curated look, by Aya');
    expect(unselectedJson).toContain('Tap to select.');
    act(() => unselected.tree.unmount());

    const selected = renderCurationItem({ isSelected: true });
    const selectedJson = announcementOf(selected.tree);
    expect(selectedJson).toContain('Selected.');
    expect(selectedJson).not.toContain('Tap to select.');
    act(() => selected.tree.unmount());
  });

  it('multi-select announces the state, the mode, and the toggle hint', () => {
    const { tree } = renderCurationItem({ multiSelectMode: true });
    const json = announcementOf(tree);
    expect(json).toContain('Tap to select. Multi-select mode.');
    expect(json).toContain('Tap to toggle selection.');
    act(() => tree.unmount());
  });

  it('the selected edit-mode tile carries the transform grammar from the catalogue', () => {
    const { tree } = renderCurationItem({ isSelected: true });
    expect(announcementOf(tree)).toContain(
      'Drag to move, pinch to resize, rotate with two fingers. Long-press for layer order.',
    );
    act(() => tree.unmount());
  });

  it('a video tile announces its kind and the selected one offers the playback control', () => {
    const { tree } = renderCurationItem({
      isSelected: true,
      item: curationItem({ mediaType: 'video', videoUri: 'https://example.test/clip.m3u8' }),
    });
    const json = announcementOf(tree);
    expect(json).toContain('Canvas video item:');
    // The corner control's own label and hint — canvas.playVideo / playVideoHint.
    expect(json).toContain('Play video');
    expect(json).toContain('Plays the video muted on a loop');
    act(() => tree.unmount());
  });

  it('every announcement fragment is wired from the catalogue — no frozen literals', () => {
    const source = readFileSync(new URL('./MoodboardCanvasItem.tsx', import.meta.url), 'utf8');
    const wiredKeys = [
      'videoItem', 'kindItem', 'selectedState', 'tapToSelectState',
      'tapToSelectAndPlayState', 'multiSelectModeState', 'toggleSelection', 'dragHint',
      'playVideo', 'playVideoHint', 'pauseVideo', 'pauseVideoHint',
      'openA11y', 'openHint', 'unavailableA11y', 'unavailableHint', 'itemUnavailable',
    ];
    for (const key of wiredKeys) {
      expect(source, `canvas.${key} must resolve from the catalogue`).toContain(`t('canvas.${key}')`);
    }
    const frozenLiterals = [
      "'Selected.'", "'Tap to select.'", "'Tap to select and play.'", 'Multi-select mode.',
      "'Tap to toggle selection.'", "'Pause video'", "'Play video'",
      "'Pauses playback", "'Plays the video muted", "'Drag to move, pinch to resize",
    ];
    for (const literal of frozenLiterals) {
      expect(source, `frozen announcement literal ${literal} must be gone`).not.toContain(literal);
    }
  });
});
