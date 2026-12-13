import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
// Real i18n — DraftCard reads 'creator.drafts.*' strings for the quarantine badge.
import '../../../i18n/i18n';
import { Ionicons } from '@expo/vector-icons';
import { DraftCard } from './DraftCard';
import { DraftActionSheet } from './DraftListOverlays';
import { CreatorCanvas } from '../../canvas/CreatorCanvas';
import { createEmptyDocument } from '../../core/projectStore/composition';
import { LIGHT_COLORS } from '../../../constants/colors';
import { createStyles } from './draftListStyles';

vi.mock('../../canvas/CreatorCanvas', () => ({ CreatorCanvas: () => null }));
vi.mock('../../../components/sheets/ActionSheet', () => ({ ActionSheet: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
// DraftCard receives colors as props and renders outside a ThemeProvider in
// this suite; AppIcon resolves its own theme through useAppTheme, so the hook
// is stubbed to the same LIGHT_COLORS the suite passes around.
// The card's press primitive reads the app accessibility preferences through
// `useReducedMotion`; this suite measures preview geometry and action
// reachability, so the preference is stubbed to the reduced branch.
vi.mock('../../../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../../../theme/ThemeContext', async (importOriginal) => {
  const { LIGHT_COLORS } = await import('../../../constants/colors');
  return {
    ...(await importOriginal<object>()),
    useAppTheme: () => ({ colors: LIGHT_COLORS }),
  };
});
let tree: TestRenderer.ReactTestRenderer;
afterEach(() => { act(() => tree?.unmount()); });
const item = {
  id: 'draft', title: 'My composition', type: 'look' as const, updatedAt: '2026-10-25T00:00:00Z',
  origin: { kind: 'legacy-device' as const }, originKey: 'legacy-device', identity: 'legacy-device:draft', storage: {} as never,
};
const colors = LIGHT_COLORS;
const CARD_WIDTH = 160;

function renderCard(overrides: Partial<React.ComponentProps<typeof DraftCard>> = {}) {
  const props: React.ComponentProps<typeof DraftCard> = {
    item,
    doc: undefined,
    colors,
    styles: createStyles(colors),
    cardWidth: CARD_WIDTH,
    selected: false,
    selectionMode: false,
    onPress: vi.fn(),
    onLongPress: vi.fn(),
    onMore: vi.fn(),
    ...overrides,
  };
  act(() => { tree = TestRenderer.create(<DraftCard {...props} />); });
  return props;
}

it.each([9 / 16, 0.8, 1, 16 / 9])('preserves authored aspect %s in the draft preview', ratio => {
  const doc = createEmptyDocument('look');
  doc.canvas.aspectRatio = ratio;
  const props = renderCard({ doc });
  const canvas = tree.root.findByType(CreatorCanvas);
  expect(canvas.props.canvasWidth).toBeCloseTo(Math.min(CARD_WIDTH, CARD_WIDTH * ratio));
  expect(canvas.props.canvasHeight).toBeLessThanOrEqual(CARD_WIDTH);
  expect(canvas.props.canvasWidth / canvas.props.canvasHeight).toBeCloseTo(ratio);
  expect(canvas.props.interactionEnabled).toBe(false);

  const open = tree.root.find(node => node.props.accessibilityLabel === 'Open draft My composition');
  act(() => { open.props.onPress(); });
  expect(props.onPress).toHaveBeenCalledOnce();
  act(() => { open.props.onLongPress(); });
  expect(props.onLongPress).toHaveBeenCalledOnce();

  const more = tree.root.find(node => node.props.accessibilityLabel === 'More actions for My composition');
  act(() => { more.props.onPress(); });
  expect(props.onMore).toHaveBeenCalledOnce();
});

it('renders selection chrome and relabels the tile while selecting', () => {
  const props = renderCard({ selectionMode: true, selected: true });
  const tile = tree.root.find(node => node.props.accessibilityLabel === 'Deselect draft My composition');
  expect(tile.props.accessibilityState.selected).toBe(true);
  // Check glyph present; overflow affordance hidden in selection mode.
  const icons = tree.root.findAllByType(Ionicons).map(node => node.props.name);
  expect(icons).toContain('checkmark');
  expect(tree.root.findAll(node => node.props.accessibilityLabel === 'More actions for My composition')).toHaveLength(0);
  act(() => { tile.props.onPress(); });
  expect(props.onPress).toHaveBeenCalledOnce();
});

it('badges a quarantined draft with a warning glyph instead of the type icon', () => {
  const quarantined = { ...item, quarantinedAt: '2026-10-26T00:00:00Z', quarantineReason: 'unreadable-payload' };
  renderCard({ item: quarantined, doc: null });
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

it('disables editor actions when the caller marks them unavailable', () => {
  act(() => { tree = TestRenderer.create(
    <DraftActionSheet draft={item} colors={colors} duplicating={false} canOpen={false} canDuplicate={false}
      onDismiss={vi.fn()} onOpen={vi.fn()} onDuplicate={vi.fn()} onDelete={vi.fn()} />,
  ); });
  const controls = tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'button');
  expect(controls.map(node => node.props.disabled)).toEqual([true, true, false]);
});

it('renders the chosen cover page, not the first page', () => {
  const doc = createEmptyDocument('poster');
  doc.pages = [
    { id: 'page_first', layers: [] },
    { id: 'page_cover', layers: [] },
    { id: 'page_last', layers: [] },
  ];
  doc.metadata.coverPageIndex = 1;
  renderCard({ doc });
  const canvas = tree.root.findByType(CreatorCanvas);
  expect(canvas.props.page.id).toBe('page_cover');
});

it('falls back to the first page when no cover is chosen', () => {
  const doc = createEmptyDocument('poster');
  doc.pages = [
    { id: 'page_first', layers: [] },
    { id: 'page_second', layers: [] },
  ];
  renderCard({ doc });
  const canvas = tree.root.findByType(CreatorCanvas);
  expect(canvas.props.page.id).toBe('page_first');
});

it('clamps a stale cover index instead of crashing', () => {
  const doc = createEmptyDocument('poster');
  doc.pages = [
    { id: 'page_first', layers: [] },
    { id: 'page_second', layers: [] },
  ];
  doc.metadata.coverPageIndex = 9;
  renderCard({ doc });
  const canvas = tree.root.findByType(CreatorCanvas);
  expect(canvas.props.page.id).toBe('page_second');
});
