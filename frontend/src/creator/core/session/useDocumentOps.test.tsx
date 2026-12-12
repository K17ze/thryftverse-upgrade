import React, { useState } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { createEmptyDocument } from '../projectStore/composition';
import { useDocumentOps } from './useDocumentOps';

it('does not clear a newer schedule edit when an earlier confirmation arrives', () => {
  const initial = createEmptyDocument('look');
  initial.metadata.scheduledFor = 'original-time';
  let document = initial;
  let edit!: React.Dispatch<React.SetStateAction<typeof initial>>;
  let clearIfOriginal!: () => void;
  function Probe() {
    const [current, setCurrent] = useState(initial);
    document = current;
    edit = setCurrent;
    const { updateMetadataLive } = useDocumentOps({ setDocumentState: setCurrent, pushHistory: vi.fn(), setIsDirty: vi.fn() });
    clearIfOriginal = () => updateMetadataLive(metadata => metadata.scheduledFor === 'original-time' ? { scheduledFor: undefined } : null);
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Probe />); });
  act(() => {
    edit(current => ({ ...current, metadata: { ...current.metadata, scheduledFor: 'new-time' } }));
    clearIfOriginal();
  });
  expect(document.metadata.scheduledFor).toBe('new-time');
  act(() => renderer.unmount());
});
