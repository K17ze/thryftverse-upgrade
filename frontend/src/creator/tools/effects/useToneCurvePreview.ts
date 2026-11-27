import { useCallback, useMemo, useRef, useState } from 'react';
import type { CreatorLayer, CreatorPage } from '../../core/projectStore/composition';
import type { UseLayerOps } from '../../core/session/useLayerOps';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { getToneChannels, withToneChannels, type ToneChannels } from './colorRecipeNodes';
import type { ToneCurveEditorProps } from './ToneCurveEditor';

type MediaLayer = Extract<CreatorLayer, { type: 'media' }>;
type Preview = { layer: MediaLayer; channels: ToneChannels | null };
export type BoundToneCurve = ToneCurveEditorProps & { targetKey: string };

/** Paint a temporary grade into the canvas alone. Save, history and export consume the committed document. */
export function useToneCurvePreview(
  page: CreatorPage | null,
  selectedLayer: CreatorLayer | null,
  updateLayer: UseLayerOps['updateLayer'],
) {
  const { t } = useAppTranslation('creator');
  const layer = selectedLayer?.type === 'media' && page?.layers.includes(selectedLayer)
    ? selectedLayer : null;
  const currentLayer = useRef(layer);
  currentLayer.current = layer;
  const [preview, setPreview] = useState<Preview | null>(null);
  const effects = layer?.payload.effects;
  const channels = useMemo(() => getToneChannels(effects ?? []), [effects]);

  const onClearPreview = useCallback(() => {
    setPreview((previous) => previous?.layer === layer ? null : previous);
  }, [layer]);
  const onPreview = useCallback((draft: ToneChannels | null) => {
    if (layer && currentLayer.current === layer) setPreview({ layer, channels: draft });
  }, [layer]);
  const onCommit = useCallback((draft: ToneChannels | null) => {
    if (!layer || currentLayer.current !== layer) return;
    onClearPreview();
    if (JSON.stringify(draft) === JSON.stringify(channels)) return;
    updateLayer(layer.id, {
      type: 'media',
      payload: { ...layer.payload, effects: withToneChannels(effects ?? [], draft) },
    }, t('composer.history.editCurves'), { discrete: true });
  }, [layer, onClearPreview, channels, updateLayer, effects, t]);

  const previewPage = useMemo(() => {
    if (!page || !layer || preview?.layer !== layer) return page;
    const grade: MediaLayer = { ...layer, payload: { ...layer.payload, effects: withToneChannels(effects ?? [], preview.channels) } };
    return { ...page, layers: page.layers.map((entry) => entry === layer ? grade : entry) };
  }, [page, layer, preview, effects]);

  const editor: BoundToneCurve = {
    targetKey: JSON.stringify([page?.id, layer?.id, layer?.payload.mediaUri]),
    channels, onPreview, onClearPreview, onCommit,
  };
  return { editor, previewPage };
}
