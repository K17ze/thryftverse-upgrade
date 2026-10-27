import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
// Real i18n — DraftCard reads 'creator.drafts.*' strings for the quarantine badge.
import '../../../i18n/i18n';
import { Ionicons } from '@expo/vector-icons';
import { DraftCard } from './DraftCard';
import { DraftActionSheet } from './DraftListOverlays';
import { CreatorCanvas } from '../CreatorCanvas';
import { SwipeableRow } from '../../../components/SwipeableRow';
import { createEmptyDocument } from '../../core/projectStore/composition';
import { LIGHT_COLORS } from '../../../constants/colors';
import { createStyles } from './draftListStyles';

vi.mock('../CreatorCanvas', () => ({ CreatorCanvas: () => null }));
vi.mock('../../../components/SwipeableRow', () => ({ SwipeableRow: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../../components/sheets/ActionSheet', () => ({ ActionSheet: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
// DraftCard receives colors as props and renders outside a ThemeProvider in
// this suite; AppIcon resolves its own theme through useAppTheme, so the hook
// is stubbed to the same LIGHT_COLORS the suite passes around.
vi.mock('../../../theme/ThemeContext', async (importOriginal) => {
  const { LIGHT_COLORS } = await import('../../../constants/colors');
  return {
    ...(await importOriginal<object>()),
    useAppTheme: () => ({ colors: LIGHT_COLORS }),
  };
});
let tree: TestRenderer.ReactTestRenderer;
afterEach(() => { act(() => tree?.unmount()); });
const item = { id: 'draft', title: 'My composition', type: 'look' as const, updatedAt: '2026-10-25T00:00:00Z' };
const colors = LIGHT_COLORS;

it.each([9 / 16, 0.8, 1, 16 / 9])('preserves authored aspect %s in the preview and keeps actions reachable', ratio => {
  const doc = createEmptyDocument('look');
  doc.canvas.aspectRatio = ratio;
  const open = vi.fn(), more = vi.fn(), remove = vi.fn();
  act(() => { tree = TestRenderer.create(<DraftCard item={item} doc={doc} colors={colors} styles={createStyles(colors)} reduceMotion onPress={open} onMore={more} onSwipeDelete={remove} />); });
  const canvas = tree.root.findByType(CreatorCanvas);
  expect(canvas.props.canvasWidth / canvas.props.canvasHeight).toBeCloseTo(ratio);
  expect(canvas.props.canvasWidth).toBeLessThanOrEqual(72);
  expect(canvas.props.canvasHeight).toBeLessThanOrEqual(88);
  expect(canvas.props.interactionEnabled).toBe(false);
  const control = tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityLabel === 'More actions for My composition')[0];
  act(() => { control.props.onPress(); tree.root.findByType(SwipeableRow).props.onPress(); tree.root.findByType(SwipeableRow).props.rightAction.onPress(); });
  expect(more).toHaveBeenCalledOnce();
  expect(open).toHaveBeenCalledOnce();
  expect(remove).toHaveBeenCalledOnce();
});

it('badges a quarantined draft with a warning glyph instead of the type icon', () => {
  const quarantined = { ...item, quarantinedAt: '2026-10-26T00:00:00Z', quarantineReason: 'unreadable-payload' };
  act(() => { tree = TestRenderer.create(<DraftCard item={quarantined} doc={null} colors={colors} styles={createStyles(colors)} reduceMotion onPress={vi.fn()} onMore={vi.fn()} onSwipeDelete={vi.fn()} />); });
  const icons = tree.root.findAllByType(Ionicons).map(node => node.props.name);
  expect(icons).toContain('warning-outline');
  expect(icons).not.toContain('shirt-outline');
  const badge = tree.root.findAll(node => node.props.accessibilityLabel === 'Needs recovery')[0];
  expect(badge).toBeTruthy();
  expect(badge?.props.accessibilityHint).toBe('This draft may be damaged; it can be recovered in a future update');
});

it('exposes edit, duplicate and delete and disables actions during duplication', () => {
  const open = vi.fn(), duplicate = vi.fn(), remove = vi.fn();
  const render = (duplicating: boolean) => <DraftActionSheet draft={item} colors={colors} duplicating={duplicating} onDismiss={vi.fn()} onOpen={open} onDuplicate={duplicate} onDelete={remove} />;
  act(() => { tree = TestRenderer.create(render(false)); });
  const controls = () => tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'button');
  expect(controls().map(node => node.props.accessibilityLabel)).toEqual(['Continue editing', 'Duplicate', 'Delete draft']);
  act(() => { controls().forEach(node => node.props.onPress()); });
  expect(open).toHaveBeenCalledOnce(); expect(duplicate).toHaveBeenCalledOnce(); expect(remove).toHaveBeenCalledOnce();
  act(() => { tree.update(render(true)); });
  expect(controls().every(node => node.props.disabled)).toBe(true);
  expect(controls()[1].props.accessibilityState.busy).toBe(true);
});
