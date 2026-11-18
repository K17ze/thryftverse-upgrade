import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../../theme/ThemeContext';
import { createStableId } from '../../../utils/createStableId';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { baseLayer } from '../../core/projectStore/composition/baseLayer';
import { DrawingWorkspace } from './DrawingWorkspace';
import { workspaceDrawing } from './drawingDocumentAdapter';
import { useCreatorSelector } from '../../core/session/CreatorContext';
import { useDrawingPersistence } from './useDrawingPersistence';
import { drawingAuthoringSize, type DrawLayer } from './drawingViewport';
import type { DrawingScene } from './DrawingCompositionStage';
import { Control, Space } from '../../../theme/designTokens';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
interface DrawingWorkspaceAdapterProps {
  onClose: () => void;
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
        <AnimatedPressable
          onPress={props.onClose}
          style={styles.close}
          accessibilityRole="button"
          accessibilityLabel={t('drawing.close')}
          accessibilityHint={t('drawing.closeHint')}
        >
          <Text style={{ color: colors.brand }}>{t('drawing.close')}</Text>
        </AnimatedPressable>
      </View>
    );
  return <DrawingEditorSession {...props} scene={props.scene} />;
}

function DrawingEditorSession({
  scene: incomingScene,
  editingLayer,
  onClose,
}: DrawingWorkspaceAdapterProps & { scene: DrawingScene }) {
  const beginDrawingEdit = useCreatorSelector((v) => v.beginDrawingEdit);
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
  const [editSession] = useState(() => beginDrawingEdit(scene.page.id, layer, editingExisting));
  const persistence = useDrawingPersistence(editSession, layer, onClose);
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
    editSession.isCurrent() &&
    (editingExisting ? editingLayer?.id === layer.id : editingLayer?.type !== 'draw');
  return (
    <DrawingWorkspace
      visible
      onClose={persistence.discard}
      onCommit={persistence.finish}
      onCheckpoint={persistence.checkpoint}
      persistence={persistence}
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
  unavailable: { alignItems: 'center', justifyContent: 'center', padding: Space.lg },
  close: {
    minWidth: 44,
    minHeight: Control.row,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Space.smMd,
  },
});
