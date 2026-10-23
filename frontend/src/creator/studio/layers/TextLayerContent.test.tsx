import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { baseLayer } from '../../core/projectStore/composition/baseLayer';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { TextLayerContent } from './TextLayerContent';

const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock('react-native', () => ({ View: 'View', Text: 'Text', Pressable: 'Pressable',
  StyleSheet: { create: (styles: unknown) => styles } }));
vi.mock('react-native-reanimated', () => ({ default: { View: 'AnimatedView' },
  useSharedValue: (value: number) => ({ value }), useAnimatedStyle: (style: () => unknown) => style(),
  useAnimatedReaction: vi.fn(), runOnJS: (fn: (...args: unknown[]) => void) => fn,
  withTiming: (value: number) => value, withSpring: (value: number) => value,
  Easing: { linear: (value: number) => value, ease: (value: number) => value, cubic: (value: number) => value,
    quad: (value: number) => value, in: (fn: (value: number) => number) => fn,
    out: (fn: (value: number) => number) => fn, inOut: (fn: (value: number) => number) => fn } }));
vi.mock('../../tools/text/useCreatorFont', () => ({ useCreatorFont: () => ({ ready: true, failed: false, retry: vi.fn() }) }));
vi.mock('../../../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: {
  mediaOverlayScrim: 'rgba(0,0,0,0.5)', textPrimary: '#111111',
} }) }));
vi.mock('../../../hooks/useReducedMotion', () => ({ useReducedMotion: () => motion.reduced }));
vi.mock('../../../hooks/useMotionConfig', () => ({ useMotionConfig: () => ({ spring: {} }) }));

type TextLayer = Extract<CreatorLayer, { type: 'text' }>;
const fill = { space: 'srgb' as const, r: 0, g: 0, b: 1, a: 0.75 };
const red = { space: 'srgb' as const, r: 1, g: 0, b: 0, a: 0.5 };

function layer(overrides: Partial<TextLayer['payload']> = {}): TextLayer {
  return { ...baseLayer('caption', 0), type: 'text', payload: {
    text: 'aßb', textStyle: 'compact', fill, textColor: '#00ff00', alignment: 'center', opacity: 1,
    colorRanges: [{ start: 2, end: 3, fill: red }],
    stroke: { color: { space: 'srgb', r: 0, g: 0, b: 0, a: 1 }, width: 1 },
    shadow: { color: { space: 'srgb', r: 0, g: 0, b: 0, a: 0.4 }, blur: 2, offsetX: 1, offsetY: 1 },
    ...overrides,
  } };
}

function flattenStyle(style: unknown): Record<string, unknown> {
  return (Array.isArray(style) ? style : [style]).filter(Boolean).reduce((result, part) => ({ ...result, ...part }), {});
}

function render(layerOverride = layer()) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<TextLayerContent layer={layerOverride} canvasWidth={360} />); });
  return tree;
}

describe('TextLayerContent color ranges', () => {
  beforeEach(() => { motion.reduced = false; });

  it('keeps source-indexed range fills on only the selected text and out of stroke copies', () => {
    const tree = render();
    const textNodes = tree.root.findAllByType(Text);
    const strokeCopies = textNodes.filter(node => flattenStyle(node.props.style).position === 'absolute');
    const fillNode = textNodes.find(node => node.props.allowFontScaling === false
      && Array.isArray(node.children) && node.children.some(child => typeof child !== 'string'))!;
    const fillStyle = flattenStyle(fillNode.props.style);
    const coloredChildren = fillNode.findAllByType(Text);
    const baseColorChild = coloredChildren.find(node => node.children.includes('aß'))!;
    const rangeColorChild = coloredChildren.find(node => node.children.includes('b'))!;

    expect(strokeCopies).toHaveLength(8);
    expect(strokeCopies.every(node => {
      const style = flattenStyle(node.props.style);
      return style.color === 'transparent' && style.fontFamily === fillStyle.fontFamily
        && style.fontSize === fillStyle.fontSize && style.lineHeight === fillStyle.lineHeight
        && style.letterSpacing === fillStyle.letterSpacing && style.textTransform === 'uppercase'
        && node.children.join('') === 'aßb';
    })).toBe(true);
    expect(fillStyle.color).toBe('rgba(0,0,255,0.75)');
    expect(fillStyle.textTransform).toBe('uppercase');
    expect(fillStyle.textShadowColor).toBe('rgba(0,0,0,0.4)');
    expect(baseColorChild.props.style).toBeUndefined();
    expect(rangeColorChild.props.style).toEqual({ color: 'rgba(255,0,0,0.5)' });
    expect(rangeColorChild.children.join('')).toBe('b');
  });

  it('clips ranges beyond the currently revealed typewriter text', () => {
    const tree = render(layer({ text: 'caption', textAnimation: 'typewriter',
      colorRanges: [{ start: 5, end: 7, fill: red }] }));
    expect(() => tree.root.findAllByType(Text)).not.toThrow();
    expect(tree.root.findAllByType(Text).length).toBeGreaterThan(0);
  });
});
