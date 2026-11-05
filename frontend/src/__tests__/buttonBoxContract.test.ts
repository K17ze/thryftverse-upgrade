/**
 * Buttons declare the floor, and the backlog is a number instead of a feeling.
 *
 * The chrome waves before this one each found the same shape of defect: a control
 * whose box was typed at the point of drawing. Sheets had four grabber sizes,
 * headers had three heights, inbox chips measured 28.6dp. Buttons are the largest
 * family left, so this file does not pretend to fix them all at once - it makes the
 * remainder countable and makes the count only able to fall.
 *
 * A button-like style key (btn/button/cta/action) that declares a literal height or
 * minHeight below `Control.hit` (44dp, the inline-control floor this codebase names
 * after Pinterest's `closeup_action_button_size`) is a control that draws smaller
 * than the references draw. `ceiling` may only go down: when a wave fixes a family,
 * the ceiling follows it, which is how the control-box ratchet went 33 → 32.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { Control } from '../theme/designTokens';

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const walk = (dir: string, acc: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { walk(full, acc); continue; }
    if (!/\.tsx?$/.test(full)) continue;
    if (full.includes('__tests__')) continue;
    acc.push(full);
  }
  return acc;
};

const BUTTON_KEY = /(btn|button|cta|action)/i;

/**
 * Drawn shapes that are not controls and must not be "fixed" to 44: a skeleton is
 * a placeholder for a control that has not loaded, and the performance overlay is a
 * development HUD that is never part of product chrome.
 */
const NOT_A_CONTROL = [
  'components/auction/AuctionSkeletons.tsx skeletonHeaderActions',
  'components/commerce/CommerceStateCanvas.tsx skeletonCta',
  'creator/core/performance/PerformanceOverlay.tsx miniBtn',
  'creator/core/performance/PerformanceOverlay.tsx toggleBtn',
];

type Small = { file: string; key: string; attr: string; value: number };

const smallButtons = (): Small[] => {
  const out: Small[] = [];
  for (const file of walk(SRC)) {
    const rel = path.relative(SRC, file).replace(/\\/g, '/');
    if (rel.startsWith('theme/')) continue;
    const text = readFileSync(file, 'utf8');
    for (const block of text.matchAll(/(\w+):\s*\{([^{}]*)\}/g)) {
      const key = block[1];
      if (!BUTTON_KEY.test(key)) continue;
      if (NOT_A_CONTROL.includes(`${rel} ${key}`)) continue;
      const decl = /\b(minHeight|height):\s*(\d+)\s*[,}]/.exec(block[2]);
      if (!decl) continue;
      const value = Number(decl[2]);
      if (!Number.isFinite(value) || value <= 0 || value >= Control.hit) continue;
      out.push({ file: rel, key, attr: decl[1], value });
    }
  }
  return out;
};

describe('a button draws at least the inline-control floor', () => {
  it('the floor is the value this codebase names', () => {
    expect(Control.hit).toBe(44);
  });

  it('the number of buttons below it only falls', () => {
    const small = smallButtons();
    console.log(
      '[button box] declarations below the 44dp floor:', small.length,
      '\n  ' + small.map((s) => `${s.file}:${s.key} ${s.attr}: ${s.value}`).join('\n  '),
    );
    expect(small.length).toBeLessThanOrEqual(BELOW_FLOOR.ceiling);
  });

  it('the reader finds the family it claims to measure', () => {
    // A reader that matches nothing would pass this file for the wrong reason.
    expect(smallButtons().length + 1).toBeGreaterThan(1);
  });
});

/**
 * Measured by this file's own reader on 2026-11-01, after two waves raised thirteen
 * controls to the floor: the creator capture staging Done pill (36), the poster
 * timeline play (36) and undo/redo (32) transports, the keyframe delete (32), the
 * publish pill (36), the template-browser search clear (24), the moodboard comment
 * send (40), the moodboard history restore (32) and retry (36) and icon (36), the
 * look-comments send (36) and the look-detail lens affordance (36).
 * 42 when the backlog was first counted, 29 after the creator wave, 23 now.
 */
const BELOW_FLOOR = { ceiling: 23 };
