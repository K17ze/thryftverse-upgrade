import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../../theme/ThemeContext';
import { createStableId } from '../../../utils/createStableId';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { baseLayer } from '../../core/projectStore/composition/baseLayer';
import { DrawingWorkspace } from './DrawingWorkspace';
import type { DrawingDocument } from './DrawingTypes';
import { compositionDrawingStrokes, workspaceDrawing } from './drawingDocumentAdapter';
import { drawingAuthoringSize, type DrawLayer } from './drawingViewport';
import type { DrawingScene } from './DrawingCompositionStage';

interface DrawingWorkspaceAdapterProps {
  onClose: () => void;
  onAddLayer: (layer: CreatorLayer) => void;
  editingLayer?: CreatorLayer | null;
  scene?: DrawingScene;
}

export function DrawingWorkspaceAdapter(props: DrawingWorkspaceAdapterProps) {
  const { colors } = useAppTheme();
  const { t } = useTranslation('creator');
  if (!props.scene)
    return (
      <View
        style={[
          StyleSheet.absoluteFill,
          styles.unavailable,
          { backgroundColor: colors.background },
        ]}
      >
        <Text accessibilityRole="alert" style={{ color: colors.textPrimary }}>
          {t('drawing.canvasUnavailable')}
        </Text>
        <Pressable
          onPress={props.onClose}
          style={styles.close}
          accessibilityRole="button"
          accessibilityLabel={t('drawing.close')}
          accessibilityHint={t('drawing.closeHint')}
        >
          <Text style={{ color: colors.brand }}>{t('drawing.close')}</Text>
        </Pressable>
      </View>
    );
  return <DrawingEditorSession {...props} scene={props.scene} />;
}

function DrawingEditorSession({
  scene: incomingScene,
  editingLayer,
  onClose,
  onAddLayer,
}: DrawingWorkspaceAdapterProps & { scene: DrawingScene }) {
  // Capture the page/playhead at entry. A precision drawing session must not
  // follow a playing timeline or silently switch to a different page.
  const [scene] = useState(() => ({
    ...incomingScene,
    currentTimeMs:
      incomingScene.currentTimeMs ?? incomingScene.playbackClock?.getSnapshot().currentTimeMs,
  }));
  const [editingExisting] = useState(editingLayer?.type === 'draw');
  const [layer] = useState<DrawLayer>(() =>
    editingLayer?.type === 'draw'
      ? editingLayer
      : {
          ...baseLayer(
            createStableId('draw'),
            Math.max(0, ...scene.page.layers.map((item) => item.zIndex)) + 1,
          ),
          type: 'draw',
          width: 1,
          height: 1,
          payload: { strokes: [], opacity: 1 },
        },
  );
  useEffect(() => {
    scene.playbackClock?.pause();
    if (scene.currentTimeMs !== undefined) scene.playbackClock?.seek(scene.currentTimeMs);
  }, [scene.playbackClock, scene.currentTimeMs]);
  const size = drawingAuthoringSize(layer, scene.document.canvas.aspectRatio);
  const initialDrawing = useMemo(
    () => workspaceDrawing(layer.payload, size.width, size.height),
    [layer.payload, size.width, size.height],
  );
  const sessionCurrent =
    incomingScene.document.id === scene.document.id &&
    incomingScene.page.id === scene.page.id &&
    incomingScene.document.canvas.aspectRatio === scene.document.canvas.aspectRatio &&
    (editingExisting
      ? editingLayer?.id === layer.id && incomingScene.page.layers.some((item) => item === layer)
      : editingLayer?.type !== 'draw');
  const handleCommit = useCallback(
    (drawing: DrawingDocument) => {
      if (!sessionCurrent) return;
      onAddLayer({
        ...layer,
        payload: { ...layer.payload, strokes: compositionDrawingStrokes(drawing) },
      });
      onClose();
    },
    [layer, onAddLayer, onClose, sessionCurrent],
  );
  return (
    <DrawingWorkspace
      visible
      onClose={onClose}
      onCommit={handleCommit}
      scene={scene}
      layer={layer}
      canvasWidth={size.width}
      canvasHeight={size.height}
      initialDrawing={initialDrawing}
      commitEnabled={sessionCurrent}
    />
  );
}

const styles = StyleSheet.create({
  unavailable: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  close: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
});
