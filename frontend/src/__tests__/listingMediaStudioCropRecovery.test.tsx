import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { copyAsync, cropSheetVisible, cropCallbacks, cropCloseCallbacks } = vi.hoisted(() => ({
  copyAsync: vi.fn(),
  cropSheetVisible: vi.fn(),
  cropCallbacks: vi.fn(),
  cropCloseCallbacks: vi.fn(),
}));

vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  copyAsync,
}));
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), error: vi.fn(), success: vi.fn() }),
}));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/SortablePhotoStrip', () => ({
  SortablePhotoStrip: ({ renderItem }: { renderItem: (index: number) => React.ReactNode }) =>
    <>{renderItem(0)}</>,
}));
vi.mock('../components/media/FocalImage', () => ({ FocalImage: () => null }));
vi.mock('../components/listing/UploadProgressRing', () => ({ UploadProgressRing: () => null }));
vi.mock('../components/compat/Video', () => ({ Video: () => null, ResizeMode: { COVER: 'cover' } }));
vi.mock('../platform/media/videoPoster', () => ({ useVideoPoster: () => null }));
vi.mock('../creator/surfaces/CreatorCropSheet', () => ({
  CreatorCropSheet: ({ visible, onCropComplete, onClose }: { visible: boolean; onCropComplete: (result: { uri: string; width: number; height: number; focalPoint: { x: number; y: number } }) => void; onClose: () => void }) => {
    cropSheetVisible(visible);
    cropCallbacks(onCropComplete);
    cropCloseCallbacks(onClose);
    return null;
  },
}));
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../i18n', () => ({ t: (key: string) => key }));

import { ListingMediaStudio } from '../components/listing/ListingMediaStudio';

describe('ListingMediaStudio crop source recovery', () => {
  beforeEach(() => { copyAsync.mockReset(); cropSheetVisible.mockReset(); cropCallbacks.mockReset(); cropCloseCallbacks.mockReset(); });

  it('announces a staging failure and clears it when retrying opens the crop sheet', async () => {
    copyAsync.mockImplementationOnce(() => Promise.reject(new Error('asset is unavailable')));
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <ListingMediaStudio
          items={[{
            id: 'photo-1',
            uri: 'ph://library-asset',
            kind: 'image',
            source: 'local',
            status: 'draft',
          }]}
          queueItems={[]}
          maxCount={8}
          onTransformItem={vi.fn()}
        />,
      );
    });

    await act(async () => {
      renderer.root.findByProps({ accessibilityLabel: 'studio.editCoverA11y' }).props.onPress();
      await Promise.resolve();
    });

    const recoveryAlert = () => renderer.root.findAllByProps({ accessibilityRole: 'alert' })
      .find((node) => node.children.join('').includes('Couldn’t open this photo for editing'));
    expect(recoveryAlert()).toBeTruthy();

    copyAsync.mockResolvedValueOnce(undefined);
    await act(async () => {
      renderer.root.findByProps({ accessibilityLabel: 'studio.editCoverA11y' }).props.onPress();
      await Promise.resolve();
    });

    expect(recoveryAlert()).toBeUndefined();
    expect(cropSheetVisible).toHaveBeenCalledWith(true);
    expect(copyAsync).toHaveBeenCalledTimes(2);
    act(() => renderer.unmount());
  });

  it('does not open an obsolete crop after the photo is replaced while staging', async () => {
    let finish!: () => void;
    copyAsync.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
    const renderStudio = (uri: string) => <ListingMediaStudio
      items={[{ id: 'photo-1', uri, kind: 'image', source: 'local', status: 'draft' }]}
      queueItems={[]} maxCount={8} onTransformItem={vi.fn()} />;
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(renderStudio('ph://old')); });
    act(() => { renderer.root.findByProps({ accessibilityLabel: 'studio.editCoverA11y' }).props.onPress(); });
    act(() => { renderer.update(renderStudio('ph://replacement')); });
    await act(async () => { finish(); await Promise.resolve(); });
    expect(cropSheetVisible).not.toHaveBeenCalledWith(true);
    act(() => renderer.unmount());
  });

  it('does not apply an old crop after the photo is replaced while the sheet is open', async () => {
    const transform = vi.fn();
    const renderStudio = (uri: string) => <ListingMediaStudio
      items={[{ id: 'photo-1', uri, kind: 'image', source: 'local', status: 'draft' }]}
      queueItems={[]} maxCount={8} onTransformItem={transform} />;
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(renderStudio('file:///old.jpg')); });
    await act(async () => { renderer.root.findByProps({ accessibilityLabel: 'studio.editCoverA11y' }).props.onPress(); await Promise.resolve(); });
    const complete = cropCallbacks.mock.calls.at(-1)?.[0] as (result: { uri: string; width: number; height: number; focalPoint: { x: number; y: number } }) => void;
    expect(complete).toBeTypeOf('function');
    act(() => { renderer.update(renderStudio('file:///new.jpg')); });
    act(() => { complete({ uri: 'file:///old-crop.jpg', width: 100, height: 100, focalPoint: { x: 0.5, y: 0.5 } }); });
    expect(transform).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('ignores stale completion and close callbacks after close and reopen', async () => {
    const transform = vi.fn();
    const renderStudio = () => <ListingMediaStudio
      items={[{ id: 'photo-1', uri: 'file:///same.jpg', kind: 'image', source: 'local', status: 'draft' }]}
      queueItems={[]} maxCount={8} onTransformItem={transform} />;
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(renderStudio()); });
    const open = async () => {
      await act(async () => {
        renderer.root.findByProps({ accessibilityLabel: 'studio.editCoverA11y' }).props.onPress();
        await Promise.resolve();
      });
    };

    await open();
    const oldComplete = cropCallbacks.mock.calls.at(-1)?.[0] as (result: { uri: string; width: number; height: number; focalPoint: { x: number; y: number } }) => void;
    const close = cropCloseCallbacks.mock.calls.at(-1)?.[0] as () => void;
    act(() => close());
    await open();

    // A late duplicate close from the old async sheet must not invalidate the
    // newly opened session for the same item and URI.
    act(() => close());
    act(() => oldComplete({ uri: 'file:///stale-crop.jpg', width: 100, height: 100, focalPoint: { x: 0.5, y: 0.5 } }));
    expect(transform).not.toHaveBeenCalled();
    const currentComplete = cropCallbacks.mock.calls.at(-1)?.[0] as (result: { uri: string; width: number; height: number; focalPoint: { x: number; y: number } }) => void;
    act(() => currentComplete({ uri: 'file:///current-crop.jpg', width: 100, height: 100, focalPoint: { x: 0.5, y: 0.5 } }));
    expect(transform).toHaveBeenCalledTimes(1);
    expect(transform).toHaveBeenCalledWith('photo-1', expect.objectContaining({ uri: 'file:///current-crop.jpg' }));
    act(() => renderer.unmount());
  });

  it('ignores a crop completion delivered after the studio unmounts', async () => {
    const transform = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<ListingMediaStudio
        items={[{ id: 'photo-1', uri: 'file:///photo.jpg', kind: 'image', source: 'local', status: 'draft' }]}
        queueItems={[]} maxCount={8} onTransformItem={transform} />);
    });
    await act(async () => {
      renderer.root.findByProps({ accessibilityLabel: 'studio.editCoverA11y' }).props.onPress();
      await Promise.resolve();
    });
    const complete = cropCallbacks.mock.calls.at(-1)?.[0] as (result: { uri: string; width: number; height: number; focalPoint: { x: number; y: number } }) => void;
    act(() => renderer.unmount());

    act(() => complete({ uri: 'file:///late-crop.jpg', width: 100, height: 100, focalPoint: { x: 0.5, y: 0.5 } }));
    expect(transform).not.toHaveBeenCalled();
  });
});
