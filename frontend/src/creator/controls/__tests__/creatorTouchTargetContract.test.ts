import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { Control, HitSlop } from '../../../theme/designTokens';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (relativePath: string) => readFileSync(path.join(SRC, relativePath), 'utf8');

describe('creator touch-target contract', () => {
  it('keeps the audited creator controls at the 48pt preferred target', () => {
    expect(HitSlop.target).toBe(Control.row);
    expect(Control.chrome + HitSlop.chrome * 2).toBe(Control.row);
    expect(14 + HitSlop.around(14) * 2).toBe(Control.row);
    expect(28 + HitSlop.around(28) * 2).toBe(Control.row);
    expect(20 + (HitSlop.target - 20)).toBe(Control.row);

    expect(read('creator/controls/CreatorSegmentControl.tsx')).toContain(
      'hitSlop={{ top: HitSlop.chrome, bottom: HitSlop.chrome }}',
    );
    expect(read('creator/controls/CreatorSlider.tsx')).toContain('const MIN_TOUCH_TARGET = Control.row');
    expect(read('creator/surfaces/CreatorTemplateBrowser.tsx')).toContain('width: Control.row');
    expect(read('creator/surfaces/CreatorSettingsSheet.tsx')).toContain('width: Control.row');
    expect(read('creator/look/composer/LookCanvasStage.tsx')).toContain('minHeight: Control.row');
    expect(read('creator/look/cutoutSheet/cutoutSheetStyles.ts')).toContain('height: Control.row');
    expect(read('creator/poster/PosterComposerStyles.ts')).toContain('pageSegmentAddTarget');
    expect(read('creator/poster/composer/PosterPageSegments.tsx')).toContain('style={styles.pageSegmentAddTarget}');
    expect(read('creator/poster/timeline/TimelineRuler.tsx')).toContain(
      'const SCRUB_HIT_BOTTOM = HitSlop.target - RULER_HEIGHT',
    );
    expect(read('creator/poster/keyframes/KeyframeEditor.tsx')).toContain(
      'const DIAMOND_HIT_SLOP = HitSlop.around(DIAMOND_SIZE)',
    );
    expect(read('creator/poster/speedcurves/SpeedCurveEditor.tsx')).toContain(
      'const POINT_HIT_SLOP = HitSlop.around(POINT_HIT)',
    );
    expect(read('creator/poster/speedcurves/SpeedCurveEditor.tsx')).toContain('height: Control.row');

    const toolButton = read('creator/controls/CreatorToolButton.tsx');
    expect(toolButton).toContain('const targetSize = Math.max(HIT_TARGET, HIT_MIN)');
    expect(toolButton).toContain('minWidth: targetSize');
    // The control draws the full preferred target itself, so it must ask for no
    // extra slop: the default 12pt expansion would overlap adjacent tools. The
    // call site expresses that as the remainder of the target rather than as a
    // typed zero, and the remainder of a 48pt box is zero — asserted here so the
    // number is a property of the geometry, not a literal someone must remember.
    expect(HitSlop.around(HitSlop.target)).toBe(0);
    expect(toolButton).toContain('hitSlop={HitSlop.around(targetSize)}');
    expect(read('components/AnimatedPressable.tsx')).toContain('hitSlop={hitSlop ?? DEFAULT_HIT_SLOP}');
  });

  it('gives segmented controls authored pressed and focus feedback', () => {
    const source = read('creator/controls/CreatorSegmentControl.tsx');

    // Press spring is owned by the canonical AnimatedPressable
    // (spring.tap press-down / spring.press release, reduced-motion aware)
    // — the segment delegates instead of re-implementing Motion.spring.tap.
    expect(source).toContain('AnimatedPressable');
    expect(source).toContain('PressScale.tap');
    expect(source).toContain('onFocus={() => setFocused(true)}');
    expect(source).toContain('onBlur={() => setFocused(false)}');
    expect(source).toContain('borderWidth: Stroke.emphasis');
  });
});
