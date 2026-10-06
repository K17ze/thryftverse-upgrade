/**
 * Section registry shared by the server page (param validation) and the
 * client catalogue (render dispatch). Lives in a neutral module because a
 * server component cannot read value exports from a 'use client' file —
 * the import arrives as a client-reference proxy, not the array.
 * The ids are also the ?section= values the COMPONENT_SURFACES routes pin
 * (web/scripts/_visual-surfaces.mjs) — rename one here, rename it there.
 */
export const CATALOGUE_SECTIONS = [
  'button',
  'icon-button',
  'chip',
  'segmented',
  'notice',
  'section',
  'data-table',
  'range-slider',
] as const;

export type CatalogueSectionId = (typeof CATALOGUE_SECTIONS)[number];
