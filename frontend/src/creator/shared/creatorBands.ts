/**
 * Geometry shared by the entry camera's docked controls.
 *
 * These are layout claims, not React Native styles. Keeping the claimed
 * rectangles here makes safe-area, keyboard, and inter-band spacing maths
 * testable without mounting the camera.
 */

import { Space } from '../../theme/designTokens';

export type CreatorBandName = 'modeSwitch' | 'cameraBar' | 'libraryRail' | 'uploadTray';
export const BAND_ORDER = ['cameraBar', 'modeSwitch', 'libraryRail', 'uploadTray'] as const;

export interface CreatorScreenSafeArea {
  width?: number;
  height: number;
  top?: number;
  /** Height occupied by an open keyboard, measured from the bottom edge. */
  keyboardHeight?: number;
}

export interface CreatorBandOptions {
  insetsBottom: number;
  screenSafeArea: CreatorScreenSafeArea;
}

export interface CreatorBand {
  name: CreatorBandName;
  edge: 'top' | 'bottom';
  /** CSS-style offset from the relevant screen edge. */
  offset: number;
  top: number;
  bottom: number;
  height: number;
  /** Padding needed by the camera bar's content box below its controls. */
  paddingBottom?: number;
}

export const CREATOR_BAND_METRICS = {
  // CameraBottomBar's minHeight is 100; this is the conservative claimed
  // band, while the 78pt shutter remains the visual control inside it.
  cameraBar: { height: 100 },
  // Recent carousel: 40pt thumbnail + 8pt vertical padding on both sides.
  libraryRail: { height: 56 },
  // Four 48pt mode slots + the 9pt indicator track.
  modeSwitch: { height: 57 },
  // 48pt tray content plus the possible 6pt-overhanging remove badge.
  uploadTray: { height: 54 },
  // One published step between any two claimed bands: `Space.smMd` (12) is the
  // same step the rest of the department uses between docked controls.
  gap: Space.smMd,
} as const;

function nonNegative(value: number | undefined): number {
  return Number.isFinite(value) ? Math.max(0, value ?? 0) : 0;
}

function keyboardAwareBottom(options: CreatorBandOptions): number {
  return Math.max(
    nonNegative(options.insetsBottom),
    nonNegative(options.screenSafeArea.keyboardHeight),
  );
}

function bottomBand(
  name: CreatorBandName,
  offset: number,
  height: number,
  screenHeight: number,
  paddingBottom?: number,
): CreatorBand {
  const bottom = screenHeight - offset;
  return {
    name,
    edge: 'bottom',
    offset,
    top: bottom - height,
    bottom,
    height,
    ...(paddingBottom === undefined ? {} : { paddingBottom }),
  };
}

function topBand(
  name: CreatorBandName,
  offset: number,
  height: number,
  screenHeight: number,
): CreatorBand {
  return {
    name,
    edge: 'top',
    offset,
    top: offset,
    bottom: Math.min(screenHeight, offset + height),
    height,
  };
}

/** Return the single canonical band and the offset its surface should use. */
export function bandFor(name: CreatorBandName, options: CreatorBandOptions): CreatorBand {
  const screenHeight = Math.max(0, options.screenSafeArea.height);
  const safeBottom = keyboardAwareBottom(options);
  const modeOffset = safeBottom + 100;
  const libraryOffset = modeOffset + CREATOR_BAND_METRICS.modeSwitch.height + CREATOR_BAND_METRICS.gap;

  switch (name) {
    case 'cameraBar':
      return bottomBand(
        name,
        safeBottom,
        CREATOR_BAND_METRICS.cameraBar.height,
        screenHeight,
        Math.max(safeBottom, 16) + 16,
      );
    case 'libraryRail':
      return bottomBand(name, libraryOffset, CREATOR_BAND_METRICS.libraryRail.height, screenHeight);
    case 'modeSwitch':
      // The current +100 position is sane for the always-visible switch.
      return bottomBand(name, modeOffset, CREATOR_BAND_METRICS.modeSwitch.height, screenHeight);
    case 'uploadTray': {
      // The current staging tray is top-anchored (not bottom +16 as the old
      // audit described). Preserve that sane placement and include its
      // possible remove-badge overhang in the claimed rectangle. `offset`
      // remains the tray's style top; the badge extends 6pt above it.
      const surfaceTop = Math.max(nonNegative(options.screenSafeArea.top), 16) + 56;
      const overhang = CREATOR_BAND_METRICS.uploadTray.height - 48;
      return {
        ...topBand(name, surfaceTop, 48, screenHeight),
        top: surfaceTop - overhang,
        height: CREATOR_BAND_METRICS.uploadTray.height,
      };
    }
  }
}

export function bandsFor(options: CreatorBandOptions): Record<CreatorBandName, CreatorBand> {
  return {
    cameraBar: bandFor('cameraBar', options),
    libraryRail: bandFor('libraryRail', options),
    modeSwitch: bandFor('modeSwitch', options),
    uploadTray: bandFor('uploadTray', options),
  };
}

/** Rectangles use half-open edges, so touching bands do not overlap. */
export function bandsOverlap(first: CreatorBand, second: CreatorBand): boolean {
  return first.top < second.bottom && second.top < first.bottom;
}

/** Check screen bounds and keep bottom-anchored bands above the keyboard. */
export function bandsFit(bands: readonly CreatorBand[], options: CreatorBandOptions): boolean {
  const screenHeight = Math.max(0, options.screenSafeArea.height);
  const keyboardTop = screenHeight - keyboardAwareBottom(options);
  return bands.every((band) => (
    band.top >= 0
    && band.bottom <= screenHeight
    && (band.edge === 'top' || band.bottom <= keyboardTop)
  ));
}
