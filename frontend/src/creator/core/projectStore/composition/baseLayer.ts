import type { CreatorLayer } from './layers';

/**
 * The box a layer gets when nobody authored one. Every path that creates a
 * layer — the poster composer, the look entry transition, a cutout paste, a
 * picker seed — reaches a size another way (a measured asset, an authored
 * template box, a fitted text box), so these defaults only stand in for a
 * placeholder a person is about to edit.
 */
const DEFAULT_LAYER_WIDTH = 0.4;
const DEFAULT_LAYER_HEIGHT = 0.4;

/**
 * The canonical layer pose without a size: where the layer sits, how it is
 * oriented, and whether it is on the canvas and editable.
 *
 * This is the form the template authoring kit uses, because a template must
 * author width and height itself — a default size in a template is a template
 * that ignores the composition it is describing. It is kept here, beside the
 * pose with the default size, so there is one definition of the pose and not
 * two drifting ones.
 */
export function baseLayerPose(id: string, zIndex: number): Omit<CreatorLayer, 'type' | 'payload' | 'width' | 'height'> {
  return {
    id,
    x: 0.5,
    y: 0.5,
    scale: 1,
    rotation: 0,
    zIndex,
    locked: false,
    hidden: false,
    opacity: 1,
  };
}

/** Canonical editable-layer defaults, independent of picker UI/native modules. */
export function baseLayer(id: string, zIndex: number): Omit<CreatorLayer, 'type' | 'payload'> {
  return {
    ...baseLayerPose(id, zIndex),
    width: DEFAULT_LAYER_WIDTH,
    height: DEFAULT_LAYER_HEIGHT,
  };
}
