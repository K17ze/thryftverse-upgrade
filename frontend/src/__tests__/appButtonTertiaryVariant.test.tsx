/**
 * AppButton `tertiary` — the named quiet-action role (wave 91).
 *
 * The filter family hand-rolled this grammar per surface: `variant="secondary"`
 * stripped of its fill and border through style overrides, re-inked through a
 * titleStyle (Clear / See all / Show less in FilterBrandSection and
 * FilterSizeSection). The role now owns the colour grammar — transparent
 * fill, transparent stroke, brand ink — and those call sites moved onto it.
 * This test pins the role's grammar and that the existing variants are
 * unchanged by its addition.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { AppButton } from '../components/ui/AppButton';

const COLORS = {
  brand: '#111111',
  background: '#FFFFFF',
  surface: '#F5F5F5',
  border: '#E5E5E5',
  textPrimary: '#000000',
  textSecondary: '#595959',
  danger: '#9B0202',
  onDanger: '#FFFFFF',
};

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: COLORS }),
}));
vi.mock('../components/AnimatedPressable', () => ({
  // The stub keeps every prop so the test can read the resolved style the
  // variant grammar produced — the grammar IS the contract here.
  AnimatedPressable: (props: Record<string, unknown>) =>
    React.createElement('PressableStub', props),
}));

type StyleEntry = Record<string, unknown>;

function flatStyle(style: unknown): StyleEntry {
  const out: StyleEntry = {};
  const walk = (value: unknown) => {
    if (value == null) return;
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (typeof value === 'object') Object.assign(out, value);
  };
  walk(style);
  return out;
}

function render(props: React.ComponentProps<typeof AppButton>) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<AppButton {...props} />); });
  const pressable = renderer.root
    .findAll((node) => (node.type as unknown as string) === 'PressableStub')
    .at(0);
  const title = renderer.root
    .findAll((node) => (node.type as unknown as string) === 'Text')
    .find((node) => typeof node.props.children === 'string');
  return { renderer, pressable, title };
}

describe('AppButton tertiary — the quiet-action role', () => {
  it('renders with no fill, no stroke and brand ink', () => {
    const { renderer, pressable, title } = render({ title: 'Clear', variant: 'tertiary', size: 'sm' });
    const box = flatStyle(pressable!.props.style);
    expect(box.backgroundColor).toBe('transparent');
    expect(box.borderColor).toBe('transparent');
    const label = flatStyle(title!.props.style);
    expect(label.color).toBe(COLORS.brand);
    act(() => renderer.unmount());
  });

  it('the existing variants are unchanged by the addition', () => {
    const primary = render({ title: 'Apply', variant: 'primary' });
    expect(flatStyle(primary.pressable!.props.style).backgroundColor).toBe(COLORS.brand);
    act(() => primary.renderer.unmount());

    const secondary = render({ title: 'Cancel', variant: 'secondary' });
    expect(flatStyle(secondary.pressable!.props.style).backgroundColor).toBe(COLORS.surface);
    expect(flatStyle(secondary.pressable!.props.style).borderColor).toBe(COLORS.border);
    act(() => secondary.renderer.unmount());

    const ghost = render({ title: 'Skip', variant: 'ghost' });
    expect(flatStyle(ghost.pressable!.props.style).backgroundColor).toBe('transparent');
    expect(flatStyle(ghost.title!.props.style).color).toBe(COLORS.textPrimary);
    act(() => ghost.renderer.unmount());

    const danger = render({ title: 'Delete', variant: 'danger' });
    expect(flatStyle(danger.pressable!.props.style).backgroundColor).toBe(COLORS.danger);
    expect(flatStyle(danger.title!.props.style).color).toBe(COLORS.onDanger);
    act(() => danger.renderer.unmount());
  });
});