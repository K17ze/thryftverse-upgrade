import { describe, expect, it, vi } from 'vitest';
import { createEmptyDocument, CreatorLayerSchema } from './composition';
import { DrawingEditSession, type DrawingLayer } from './DrawingEditSession';
import { HistoryStack } from './history';

function fixture(existing = false) {
  const initial = CreatorLayerSchema.parse({
    id: 'ink',
    type: 'draw',
    width: 1,
    height: 1,
    payload: { strokes: [] },
  });
  if (initial.type !== 'draw') throw new Error('Expected drawing');
  let document = createEmptyDocument('look');
  if (existing) document.pages[0].layers = [initial];
  const baseline = document;
  const history = new HistoryStack(baseline);
  const persist = vi.fn<() => Promise<void>>().mockResolvedValue();
  const owner = {
    read: () => document,
    preview: (next: typeof document) => {
      document = next;
    },
    persist,
    commit: (next: typeof document, label: string) => history.push(next, label, false),
  };
  const session = new DrawingEditSession(owner, document.pages[0].id, initial, existing);
  const ink = (count: number): DrawingLayer => ({
    ...initial,
    payload: {
      ...initial.payload,
      strokes: Array.from({ length: count }, (_, index) => ({
        points: [{ x: index / 10, y: 0.5 }],
        color: '#ffffff',
        width: 8,
        tool: 'pen',
        sourceWidth: 360,
        sourceHeight: 450,
        emojiSize: 32,
        emojiSpacing: 24,
        emojiJitter: 0,
      })),
    },
  });
  return { session, owner, initial, ink, baseline, history, persist };
}

describe('drawing edits use the canonical draft and history owners', () => {
  it.each(['page', 'layer'] as const)('refuses ambiguous duplicate %s identifiers before mutating the document', kind => {
    const f = fixture(true); const document = f.owner.read();
    const ambiguous = kind === 'page' ? { ...document, pages: [...document.pages, document.pages[0]] }
      : { ...document, pages: [{ ...document.pages[0], layers: [f.initial, f.initial] }] };
    f.owner.preview(ambiguous);
    expect(f.session.isCurrent()).toBe(false);
    expect(() => f.session.preview(f.ink(1))).toThrow('target changed');
    expect(f.owner.read()).toBe(ambiguous);
  });
  it('restores only the drawing on Discard, preserving unrelated metadata and pages', async () => {
    const f = fixture(true);
    f.session.preview(f.ink(1));
    const extra = { ...createEmptyDocument('poster').pages[0], id: 'other_page' };
    f.owner.preview({
      ...f.owner.read(),
      metadata: { ...f.owner.read().metadata, caption: 'Keep this caption' },
      pages: [...f.owner.read().pages, extra],
    });
    await f.session.discard();
    expect(f.owner.read().metadata.caption).toBe('Keep this caption');
    expect(f.owner.read().pages[0].layers).toEqual([f.initial]);
    expect(f.owner.read().pages[1]).toBe(extra);
  });
  it('checkpoints completed strokes without adding history, then commits one reversible edit', async () => {
    const f = fixture();
    f.session.preview(f.ink(1));
    await f.session.checkpoint();
    f.session.preview(f.ink(2));
    await f.session.checkpoint();
    expect(f.owner.read().pages[0].layers).toHaveLength(1);
    expect(f.persist).toHaveBeenCalledTimes(2);
    expect(f.history.canUndo()).toBe(false);
    await f.session.finish(f.ink(2));
    expect(f.history.undo()?.document).toBe(f.baseline);
    expect(f.history.redo()!.document.pages[0].layers[0]).toEqual(f.ink(2));
    expect(f.session.isCurrent()).toBe(false);
  });

  it('keeps two immediately consecutive completed sessions as separate Undo steps', async () => {
    const f = fixture(true);
    await f.session.finish(f.ink(1));
    const first = f.owner.read();
    const layer = first.pages[0].layers[0];
    if (layer.type !== 'draw') throw new Error('Expected drawing');
    const next = new DrawingEditSession(f.owner, first.pages[0].id, layer, true);
    await next.finish(f.ink(2));
    expect(f.history.undo()?.document).toBe(first);
    expect(f.history.undo()?.document).toBe(f.baseline);
  });

  it('does not close or commit a failed save and can finish after storage recovers', async () => {
    const f = fixture();
    f.persist.mockRejectedValueOnce(new Error('Disk full'));
    await expect(f.session.finish(f.ink(2))).rejects.toThrow('Disk full');
    expect(f.session.isCurrent()).toBe(true);
    expect(f.history.canUndo()).toBe(false);
    await f.session.finish(f.ink(2));
    expect(f.history.canUndo()).toBe(true);
  });

  it.each([false, true])(
    'persists Discard before closing and can retry a failed restore (existing=%s)',
    async (existing) => {
      const f = fixture(existing);
      f.session.preview(f.ink(2));
      await f.session.checkpoint();
      f.persist.mockRejectedValueOnce(new Error('Write failed'));
      await expect(f.session.discard()).rejects.toThrow('Write failed');
      expect(f.session.isCurrent()).toBe(true);
      await f.session.discard();
      expect(f.owner.read().pages[0].layers).toEqual(existing ? [f.initial] : []);
      expect(f.history.canUndo()).toBe(false);
      expect(f.session.isCurrent()).toBe(false);
    },
  );

  it('does not overwrite a replacement target when a stale tool discards', async () => {
    const f = fixture(true);
    f.session.preview(f.ink(1));
    const replacement = {
      ...f.owner.read(),
      metadata: { ...f.owner.read().metadata, caption: 'External edit' },
      pages: [{ ...f.owner.read().pages[0], layers: [{ ...f.ink(2), rotation: 45 }] }],
    };
    f.owner.preview(replacement);
    expect(() => f.session.preview(f.ink(3))).toThrow('target changed');
    await f.session.discard();
    expect(f.owner.read()).toBe(replacement);
  });

  it('keeps an untouched or empty new drawing out of the project and history', async () => {
    const f = fixture();
    await f.session.finish(f.ink(0));
    expect(f.owner.read()).toBe(f.baseline);
    expect(f.persist).not.toHaveBeenCalled();
    expect(f.history.canUndo()).toBe(false);
  });
});
