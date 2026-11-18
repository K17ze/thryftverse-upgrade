import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler } from 'react-native';
import type { DrawingDocument, Stroke } from '../../core/projectStore/composition/drawingTypes';

interface Options {
  visible: boolean;
  ready: boolean;
  busy: boolean;
  width: number;
  height: number;
  original?: DrawingDocument;
  getSnapshot: () => Promise<{ active: boolean; strokes: Stroke[] }>;
  onClose: () => void;
  onCommit: (document: DrawingDocument) => void;
  confirmDiscard: () => void;
}

/** Exit decisions use settled gesture state, never the preceding React frame. */
export function useDrawingWorkspaceActions({
  visible,
  ready,
  busy,
  width,
  height,
  original,
  getSnapshot,
  onClose,
  onCommit,
  confirmDiscard,
}: Options) {
  const [snapshotPending, setSnapshotPending] = useState(false);
  const [snapshotError, setSnapshotError] = useState<'active' | 'unavailable' | null>(null);
  const pending = useRef(false);
  const mounted = useRef(true);
  const lastAction = useRef<'close' | 'done'>('done');
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const request = useCallback(
    (action: 'close' | 'done') => {
      if (busy || pending.current || (action === 'done' && !ready)) return;
      pending.current = true;
      lastAction.current = action;
      setSnapshotPending(true);
      setSnapshotError(null);
      void getSnapshot()
        .then((snapshot) => {
          if (!mounted.current) return;
          if (snapshot.active) {
            setSnapshotError('active');
            return;
          }
          if (action === 'done') {
            onCommit({ strokes: snapshot.strokes, width, height });
            return;
          }
          const changed =
            snapshot.strokes.length !== (original?.strokes.length ?? 0) ||
            snapshot.strokes.some((stroke, index) => stroke !== original?.strokes[index]);
          if (changed) confirmDiscard();
          else onClose();
        })
        .catch(() => {
          if (mounted.current) setSnapshotError('unavailable');
        })
        .finally(() => {
          pending.current = false;
          if (mounted.current) setSnapshotPending(false);
        });
    },
    [busy, ready, getSnapshot, width, height, original, onCommit, onClose, confirmDiscard],
  );
  const requestClose = useCallback(() => request('close'), [request]);
  const handleDone = useCallback(() => request('done'), [request]);
  const retrySnapshot = useCallback(() => request(lastAction.current), [request]);
  useEffect(() => {
    if (!visible) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      requestClose();
      return true;
    });
    return () => subscription.remove();
  }, [visible, requestClose]);
  return { requestClose, handleDone, snapshotPending, snapshotError, retrySnapshot };
}
