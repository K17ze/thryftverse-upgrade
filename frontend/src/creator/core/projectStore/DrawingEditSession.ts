import type { CreatorDocument, CreatorLayer } from './composition';
import { namespaceT } from '../../../i18n/i18n';

export type DrawingLayer = Extract<CreatorLayer, { type: 'draw' }>;

interface DrawingEditOwner {
  read: () => CreatorDocument;
  preview: (document: CreatorDocument) => void;
  persist: () => Promise<void>;
  commit: (document: CreatorDocument, label: string) => void;
}

/** Completed tool strokes are real editable draft state. Only Done adds a
 * composition-history entry; Discard restores this target, never the whole
 * document or a newer edit owned by another operation. */
export class DrawingEditSession {
  private readonly documentId: string;
  private readonly aspect: number;
  private readonly original?: DrawingLayer;
  private expected?: DrawingLayer;
  private changed = false;
  private closed = false;

  constructor(
    private readonly owner: DrawingEditOwner,
    private readonly pageId: string,
    private readonly initial: DrawingLayer,
    editingExisting: boolean,
  ) {
    const document = owner.read();
    this.documentId = document.id;
    this.aspect = document.canvas.aspectRatio;
    const target = document.pages
      .find((page) => page.id === pageId)
      ?.layers.find((layer) => layer.id === initial.id);
    if ((editingExisting && target !== initial) || (!editingExisting && target))
      throw new Error('Drawing target changed');
    this.original = editingExisting ? initial : undefined;
    this.expected = this.original;
  }

  isCurrent(): boolean {
    const document = this.owner.read();
    const pages = document.pages.filter((item) => item.id === this.pageId);
    const page = pages[0];
    const targets = page?.layers.filter((layer) => layer.id === this.initial.id) ?? [];
    return (
      !this.closed &&
      document.id === this.documentId &&
      document.canvas.aspectRatio === this.aspect &&
      pages.length === 1 &&
      targets.length === (this.expected ? 1 : 0) &&
      targets[0] === this.expected
    );
  }

  preview(layer: DrawingLayer): void {
    if (!this.isCurrent() || layer.id !== this.initial.id)
      throw new Error('Drawing target changed');
    this.write(layer);
    this.changed = true;
  }

  async checkpoint(): Promise<void> {
    if (!this.isCurrent()) throw new Error('Drawing target changed');
    if (this.changed) await this.owner.persist();
    if (!this.isCurrent()) throw new Error('Drawing target changed');
  }

  async finish(layer: DrawingLayer): Promise<void> {
    if (!this.original && layer.payload.strokes.length === 0) {
      await this.discard();
      return;
    }
    this.preview(layer);
    await this.checkpoint();
    if (!this.isCurrent()) throw new Error('Drawing target changed');
    this.owner.commit(this.owner.read(), namespaceT('creator')(this.original ? 'composer.history.editDrawing' : 'composer.history.addDrawing'));
    this.closed = true;
  }

  async discard(): Promise<void> {
    if (this.closed) return;
    // A stale session must never roll back a replacement target or project.
    if (this.changed && this.isCurrent()) {
      this.write(this.original);
      await this.owner.persist();
    }
    this.closed = true;
  }

  private write(layer: DrawingLayer | undefined): void {
    const document = this.owner.read();
    const next = {
      ...document,
      updatedAt: new Date().toISOString(),
      pages: document.pages.map((page) => {
        if (page.id !== this.pageId) return page;
        const existing = page.layers.some((item) => item.id === this.initial.id);
        const layers = layer
          ? existing
            ? page.layers.map((item) => (item.id === layer.id ? layer : item))
            : [...page.layers, layer]
          : page.layers.filter((item) => item.id !== this.initial.id);
        return { ...page, layers };
      }),
    };
    this.owner.preview(next);
    this.expected = layer;
  }
}
