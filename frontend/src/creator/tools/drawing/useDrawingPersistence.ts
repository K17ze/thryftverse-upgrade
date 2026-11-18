import { useCallback, useEffect, useRef, useState } from 'react';
import type { DrawingEditSession, DrawingLayer } from '../../core/projectStore/DrawingEditSession';
import type { DrawingDocument } from '../../core/projectStore/composition/drawingTypes';
import { compositionDrawingStrokes } from './drawingDocumentAdapter';

export type DrawingSaveStatus = 'idle' | 'saving' | 'saved' | 'failed';
type SaveAction = 'checkpoint' | 'finish' | 'discard';

export function useDrawingPersistence(
  session: DrawingEditSession,
  layer: DrawingLayer,
  onClose: () => void,
) {
  const [status, setStatus] = useState<DrawingSaveStatus>('idle');
  const [busy, setBusy] = useState(false);
  const [failedAction, setFailedAction] = useState<SaveAction>('checkpoint');
  const mounted = useRef(true);
  const closing = useRef(false);
  const revision = useRef(0);
  const retryOperation = useRef<{ action: SaveAction; operation: () => Promise<void> } | null>(
    null,
  );
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(
    (action: SaveAction, operation: () => Promise<void>) => {
      const token = ++revision.current;
      closing.current = action !== 'checkpoint';
      retryOperation.current = { action, operation };
      setStatus('saving');
      setBusy(closing.current);
      void Promise.resolve()
        .then(operation)
        .then(() => {
          if (token !== revision.current) return;
          closing.current = false;
          if (mounted.current) {
            setStatus('saved');
            setBusy(false);
          }
          if (action !== 'checkpoint' && mounted.current) onClose();
        })
        .catch(() => {
          if (token !== revision.current) return;
          closing.current = false;
          if (mounted.current) {
            setFailedAction(action);
            setStatus('failed');
            setBusy(false);
          }
        });
    },
    [onClose],
  );

  const drawingLayer = useCallback(
    (drawing: DrawingDocument): DrawingLayer => ({
      ...layer,
      payload: { ...layer.payload, strokes: compositionDrawingStrokes(drawing) },
    }),
    [layer],
  );
  const checkpoint = useCallback(
    (drawing: DrawingDocument) => {
      if (closing.current) return;
      run('checkpoint', async () => {
        session.preview(drawingLayer(drawing));
        await session.checkpoint();
      });
    },
    [run, session, drawingLayer],
  );
  const finish = useCallback(
    (drawing: DrawingDocument) => {
      if (closing.current) return;
      run('finish', () => session.finish(drawingLayer(drawing)));
    },
    [run, session, drawingLayer],
  );
  const discard = useCallback(() => {
    if (!closing.current) run('discard', () => session.discard());
  }, [run, session]);
  const retry = useCallback(() => {
    const pending = retryOperation.current;
    if (pending && !closing.current) run(pending.action, pending.operation);
  }, [run]);
  return { status, busy, failedAction, checkpoint, finish, discard, retry };
}

export type DrawingPersistence = ReturnType<typeof useDrawingPersistence>;
