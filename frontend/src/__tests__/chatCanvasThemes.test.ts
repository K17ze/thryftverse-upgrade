import { describe, expect, it } from 'vitest';

import {
  CHAT_CANVAS_THEMES,
  CHAT_THEME_CANVAS_COLORS,
  DARK_COLORS,
  LIGHT_COLORS,
} from '../constants/colors';
import { CHAT_THEMES, chatThemeBackground } from '../services/chatPreferencesApi';
import { getContrastRatio } from '../utils/accessibility';

/**
 * A conversation canvas is a value the user picks and the backend stores, so
 * two things have to stay in step: the set of names the API accepts, and the
 * tint each one renders. The palette now lives in constants/colors.ts and the
 * wire list is built from it, which removes the drift; these tests hold the
 * promise that the tints are actually calm enough to read messages on.
 *
 * The contrast bar asserted here is AAA (7:1) for body text, not a courtesy
 * check: a chat canvas sits directly under message text in both application
 * themes, and a tint that only reaches AA is a surface that makes the thread
 * harder to read in exchange for decoration.
 */
describe('chat canvas themes', () => {
  it('offers exactly the canvases the palette can render, plus Default', () => {
    expect(CHAT_THEMES).toEqual(['Default', ...CHAT_CANVAS_THEMES]);
    expect(Object.keys(CHAT_THEME_CANVAS_COLORS).sort()).toEqual([...CHAT_CANVAS_THEMES].sort());
  });

  it.each(CHAT_CANVAS_THEMES)('%s resolves a canvas for both themes', (theme) => {
    const canvas = CHAT_THEME_CANVAS_COLORS[theme];
    expect(canvas.light).toMatch(/^#[0-9a-f]{6}$/i);
    expect(canvas.dark).toMatch(/^#[0-9a-f]{6}$/i);
    expect(chatThemeBackground(theme, false, LIGHT_COLORS.background)).toBe(canvas.light);
    expect(chatThemeBackground(theme, true, DARK_COLORS.background)).toBe(canvas.dark);
  });

  it.each(CHAT_CANVAS_THEMES)('%s keeps message text at AAA in both themes', (theme) => {
    const canvas = CHAT_THEME_CANVAS_COLORS[theme];

    // Message body text is the theme's primary text colour over the canvas.
    expect(getContrastRatio(LIGHT_COLORS.textPrimary, canvas.light)).toBeGreaterThanOrEqual(7);
    expect(getContrastRatio(DARK_COLORS.textPrimary, canvas.dark)).toBeGreaterThanOrEqual(7);
    // Secondary and muted message copy must still clear WCAG AA (4.5:1).
    expect(getContrastRatio(LIGHT_COLORS.textSecondary, canvas.light)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(DARK_COLORS.textSecondary, canvas.dark)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(LIGHT_COLORS.textMuted, canvas.light)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(DARK_COLORS.textMuted, canvas.dark)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(CHAT_CANVAS_THEMES)('%s stays a restrained tint, not a saturated field', (theme) => {
    const canvas = CHAT_THEME_CANVAS_COLORS[theme];
    // A light canvas stays near the page it replaces and a dark canvas stays
    // near the dark page, so switching conversation themes does not flip the
    // brightness of the thread.
    expect(getContrastRatio(canvas.light, LIGHT_COLORS.background)).toBeLessThan(1.2);
    expect(getContrastRatio(canvas.dark, DARK_COLORS.background)).toBeLessThan(1.9);
  });

  it('Default means no canvas tint', () => {
    expect(chatThemeBackground(undefined, false, LIGHT_COLORS.background)).toBe(LIGHT_COLORS.background);
    expect(chatThemeBackground('Default', true, DARK_COLORS.background)).toBe(DARK_COLORS.background);
  });

  it('rejects a canvas the palette does not know', () => {
    expect(() => chatThemeBackground('Sienna' as never, true, DARK_COLORS.background)).toThrow();
  });
});
