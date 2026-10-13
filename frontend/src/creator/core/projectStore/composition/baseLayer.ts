import type { CreatorLayer } from './layers';

/** Canonical editable-layer defaults, independent of picker UI/native modules. */
export function baseLayer(id: string, zIndex: number): Omit<CreatorLayer, 'type' | 'payload'> {
  return {
    id,
    x: 0.5,
    y: 0.5,
    width: 0.4,
    height: 0.4,
    scale: 1,
    rotation: 0,
    zIndex,
    locked: false,
    hidden: false,
    opacity: 1,
  };
}
