/**
 * The Look detail overflow sheet, rendered. What is checked here is the part a
 * person actually sees: whether the row to take your own video off the platform
 * is offered, in what order, and what it says while the file is being fetched.
 *
 * Rows in this sheet are plain Pressables, so they are found by the label they
 * render and then walked up to the handler attached to that row — the same
 * technique the composer's sheet test uses.
 */
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { AccessibilityPreferencesProvider } from '../../../context/AccessibilityPreferencesContext';
import { LookOverflowMenu, type LookOverflowMenuProps } from '../LookOverflowMenu';

const colors = {
  textPrimary: '#111111', textSecondary: '#666666', textMuted: '#999999',
  brand: '#111111', brandLight: 'rgba(0,0,0,0.08)', danger: '#B00020', success: '#00695C',
  warning: '#B26A00', dangerText: '#B00020', successText: '#00695C', warningText: '#B26A00',
  surface: '#FFFFFF', surfaceAlt: '#F5F5F5', surfaceElevated: '#EEEEEE', border: '#DDDDDD', overlay: 'rgba(0,0,0,0.4)',
} as never;

vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors, isDark: false }),
}));

// Icons are not what this sheet is about; their names are gated by
// `npm run check:icons`.
vi.mock('../../common/AppIcon', () => ({ AppIcon: () => null }));

// This file asserts on the words a person reads, so it reads them out of the
// English bundle the app loads — not out of the component source. A row whose
// key is missing from the bundle renders its key, and fails here.
vi.mock('../../../i18n/useAppTranslation', async () => {
  const { appTranslationWithEnglish } = await import('../../../__tests__/helpers/englishCopy');
  return appTranslationWithEnglish();
});

type Props = LookOverflowMenuProps;

function handlers() {
  return {
    onClose: vi.fn(),
    onSaveVideo: vi.fn(),
    onSaveToBoard: vi.fn(),
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    onRecreate: vi.fn(),
    onRepost: vi.fn(),
    onReport: vi.fn(),
  };
}

function renderSheet(overrides: Partial<Props> = {}) {
  const h = handlers();
  const props: Props = {
    visible: true,
    isOwner: true,
    repostBusy: false,
    canSaveVideo: true,
    saveVideoBusy: false,
    ...h,
    ...overrides,
  };
  let tree: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      React.createElement(AccessibilityPreferencesProvider, null,
        React.createElement(LookOverflowMenu, props)),
    );
  });
  return { tree: tree!, handlers: h };
}

// A host component in this harness reports its own name ('Text'); RTR's types
// model that as ElementType, which does not overlap a string literal.
const isTextHost = (node: TestRenderer.ReactTestInstance) =>
  (node.type as unknown as string) === 'Text';

function labels(tree: TestRenderer.ReactTestRenderer): string[] {
  return tree.root.findAll(isTextHost).map((node) => String(node.props.children));
}

/** The row that renders this label: press it the way the sheet would. */
function rowFor(tree: TestRenderer.ReactTestRenderer, label: string): TestRenderer.ReactTestInstance {
  const labelNode = tree.root.findAll(isTextHost).find((node) => String(node.props.children) === label);
  if (!labelNode) throw new Error(`no row labelled "${label}" (labels: ${labels(tree).join(', ')})`);
  let node: TestRenderer.ReactTestInstance | null = labelNode;
  while (node && typeof node.props?.onPress !== 'function') node = node.parent;
  if (!node) throw new Error(`row "${label}" has no press handler`);
  return node;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Look detail overflow sheet', () => {
  it('offers the owner the save above the management rows', () => {
    const { tree } = renderSheet();
    const shown = labels(tree);
    expect(shown).toContain('Save to camera roll');
    // Same wording the Poster uses for the same outcome, and ahead of Edit:
    // taking your own work off the platform is the more likely intent.
    expect(shown.indexOf('Save to camera roll')).toBeLessThan(shown.indexOf('Edit look'));
    // Destructive actions stay last, in the group the sheet documents.
    expect(shown[shown.length - 1]).toBe('Delete look');
  });

  it('pressing the row asks for the save', () => {
    const { tree, handlers: h } = renderSheet();
    act(() => { rowFor(tree, 'Save to camera roll').props.onPress(); });
    expect(h.onSaveVideo).toHaveBeenCalledTimes(1);
    // The sheet is the caller's to close: it closes when the save settles, so
    // the outcome toast is not announced behind a native modal.
    expect(h.onClose).not.toHaveBeenCalled();
  });

  it('shows the row working while the file is being fetched', () => {
    const { tree } = renderSheet({ saveVideoBusy: true });
    const shown = labels(tree);
    expect(shown).toContain('Saving…');
    expect(shown).not.toContain('Save to camera roll');

    const row = rowFor(tree, 'Saving…');
    expect(row.props.disabled).toBe(true);
    expect(row.props.accessibilityLabel).toBe('Saving this video');
    // Pressing it by hand would call the handler regardless of the disabled
    // state, so the claim here is the state itself: the row is not pressable
    // while the file is in flight, and it says what is happening.
  });

  it('does not offer a save it cannot keep', () => {
    const { tree } = renderSheet({ canSaveVideo: false });
    expect(labels(tree)).not.toContain('Save to camera roll');
    // The rest of the owner menu is untouched — plus the curation row every
    // viewer gets (wave 87), which sits above the audience-specific group.
    expect(labels(tree)).toEqual(['Save to board', 'Edit look', 'Delete look']);
  });

  it('every viewer gets the save-to-board row, first — it is curation, not ownership', () => {
    for (const isOwner of [true, false]) {
      const { tree, handlers: h } = renderSheet({ isOwner });
      const shown = labels(tree);
      expect(shown[0]).toBe('Save to board');
      act(() => { rowFor(tree, 'Save to board').props.onPress(); });
      expect(h.onSaveToBoard).toHaveBeenCalledTimes(1);
    }
  });

  it('does not offer it in someone else’s menu', () => {
    const { tree } = renderSheet({ isOwner: false, canSaveVideo: true });
    const shown = labels(tree);
    expect(shown).not.toContain('Save to camera roll');
    expect(shown).toContain('Recreate this look');
    expect(shown).toContain('Repost');
    expect(shown[shown.length - 1]).toBe('Report');
  });

  it('shows the repost row working while the repost runs', () => {
    const { tree } = renderSheet({ isOwner: false, canSaveVideo: false, repostBusy: true });
    const shown = labels(tree);
    // The sheet carries this state, so it stays open until the result is known.
    expect(shown).toContain('Reposting…');
    expect(rowFor(tree, 'Reposting…').props.disabled).toBe(true);
  });

  it('explains what each row does to a screen reader', () => {
    for (const isOwner of [true, false]) {
      const { tree } = renderSheet({ isOwner });
      const rows = tree.root.findAll((node) => node.props?.accessibilityRole === 'menuitem');
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        // A row a screen reader can name but not describe is half an affordance.
        expect(typeof row.props.accessibilityLabel).toBe('string');
        expect(typeof row.props.accessibilityHint).toBe('string');
      }
    }
  });
});
