import type { CreatorDocument, CreatorLayer } from './composition';
import { CANVAS_LAYER_ID } from './mediaReferenceWalker';

export function replaceMediaReference(
  doc: CreatorDocument,
  layerId: string,
  field: string,
  newUri: string,
  receipt?: { finalizationId?: string; mediaAssetId?: string },
): CreatorDocument {
  if (layerId === CANVAS_LAYER_ID && field === 'backgroundValue') {
    return {
      ...doc,
      canvas: {
        ...doc.canvas,
        background: {
          ...doc.canvas.background,
          value: newUri,
          // The finalized URL becomes the blur source, replacing the local
          // asset pointer so rendering and receipt coverage read one value.
          blurAssetId: undefined,
          mediaFinalizationId: receipt?.finalizationId,
          mediaAssetId: receipt?.mediaAssetId,
        },
      },
      updatedAt: new Date().toISOString(),
    };
  }
  return {
    ...doc,
    pages: doc.pages.map((page) => ({
      ...page,
      layers: page.layers.map((layer): CreatorLayer => {
        if (layer.id !== layerId) return layer;
        if (field === 'maskRef') {
          return {
            ...layer,
            maskRef: newUri,
            maskFinalizationId: receipt?.finalizationId,
            maskMediaAssetId: receipt?.mediaAssetId };
        }
        if (layer.type === 'media' && (field === 'mediaUri' || field === 'thumbnailUri')) {
          const evidence = field === 'mediaUri'
            ? {
                mediaFinalizationId: receipt?.finalizationId,
                mediaAssetId: receipt?.mediaAssetId }
            : {
                thumbnailFinalizationId: receipt?.finalizationId,
                thumbnailMediaAssetId: receipt?.mediaAssetId };
          return { ...layer, payload: { ...layer.payload, [field]: newUri, ...evidence } };
        }
        if (layer.type === 'media' && field === 'greenScreenBackgroundUri') {
          // The chroma-key backdrop URI lives inside the greenScreen
          // recipe object; receipt ids sit on the payload top level like
          // the thumbnail evidence fields.
          return {
            ...layer,
            payload: {
              ...layer.payload,
              greenScreen: layer.payload.greenScreen
                ? { ...layer.payload.greenScreen, backgroundUri: newUri }
                : layer.payload.greenScreen,
              greenScreenBackgroundFinalizationId: receipt?.finalizationId,
              greenScreenBackgroundMediaAssetId: receipt?.mediaAssetId,
            },
          };
        }
        if (layer.type === 'gif' && field === 'stillUrl') {
          return { ...layer, payload: { ...layer.payload, stillUrl: newUri,
            stillFinalizationId: receipt?.finalizationId, stillMediaAssetId: receipt?.mediaAssetId } };
        }
        if (layer.type === 'music' && field === 'previewUrl') {
          return { ...layer, payload: { ...layer.payload, previewUrl: newUri,
            previewFinalizationId: receipt?.finalizationId, previewMediaAssetId: receipt?.mediaAssetId } };
        }
        if (layer.type === 'music' && field === 'artworkUrl') {
          return { ...layer, payload: { ...layer.payload, artworkUrl: newUri,
            artworkFinalizationId: receipt?.finalizationId, artworkMediaAssetId: receipt?.mediaAssetId } };
        }
        if (layer.type === 'product' && field === 'snapshotImageUrl') {
          return {
            ...layer,
            payload: {
              ...layer.payload,
              snapshotImageUrl: newUri,
              snapshotMediaFinalizationId: receipt?.finalizationId,
              snapshotMediaAssetId: receipt?.mediaAssetId } };
        }
        if (layer.type === 'look' && field === 'snapshotImageUrl') {
          return {
            ...layer,
            payload: {
              ...layer.payload,
              snapshotImageUrl: newUri,
              snapshotMediaFinalizationId: receipt?.finalizationId,
              snapshotMediaAssetId: receipt?.mediaAssetId } };
        }
        return layer;
      }) })),
    updatedAt: new Date().toISOString() };
}

