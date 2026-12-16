/**
 * MessageReactionsSheet — the who-reacted names view (group threads only;
 * the 1:1 decision lives at the trigger, tested in messageBubbleA11y).
 *
 * Contracts under test:
 *  - Reactor names resolve from the conversation's own member map — the
 *    display name the record carries — and the reader themself is "You",
 *    never a stranger in their own reaction list.
 *  - A reactor the record cannot name gets the family's honest identity
 *    word ("Thryft user") — never a fabricated name, and the row still
 *    enumerates them so the count stays honest.
 *  - The count rides next to the emoji only above one (the chip grammar);
 *    the row announces the full reactor list as one accessibility label.
 *
 * The sheet engine (BottomSheet) is stubbed — this suite tests the names
 * and the announcement, not the sheet's motion grammar.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { Text, View } from 'react-native';
// Imported before the component below: the vi.mock factory for
// useAppTranslation runs when the component's module graph loads, and it
// closes over this binding.
import { appTranslationWithEnglish } from './helpers/englishCopy';
import { MessageReactionsSheet } from '../components/chat/MessageReactionsSheet';
import type { MessageReaction } from '../domain';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      brand: '#2D68FF',
      surface: '#FFFFFF',
      surfaceAlt: '#F5F5F5',
      surfaceElevated: '#EEEEEE',
      textPrimary: '#111111',
      textSecondary: '#666666',
      textMuted: '#999999',
      border: '#DDDDDD',
      borderSubtle: '#E5E5E5',
    },
    isDark: false,
  }),
}));

// The real English bundle resolves the copy the sheet announces — including
// the namespace-prefixed identity words describeChatSenderName uses.
vi.mock('../i18n/useAppTranslation', () => appTranslationWithEnglish());

// The sheet engine is motion grammar, already shipped; stub it so this
// suite exercises the names and the announcement.
vi.mock('../components/BottomSheet', () => ({
  BottomSheet: ({ visible, header, children }: { visible: boolean; header?: React.ReactNode; children?: React.ReactNode }) =>
    visible ? <>{header}{children}</> : null,
}));

function render(element: React.ReactElement) {
  let renderer: any;
  act(() => {
    renderer = TestRenderer.create(element);
  });
  return renderer;
}

const textOf = (root: any): string =>
  root
    .findAllByType(Text)
    .map((n: any) =>
      typeof n.props.children === 'string' || typeof n.props.children === 'number'
        ? String(n.props.children)
        : '',
    )
    .join(' | ');

const labeledRows = (root: any) =>
  root
    .findAll((n: any) => typeof n.props?.accessibilityLabel === 'string' && n.props?.accessible === true)
    .map((n: any) => n.props.accessibilityLabel as string);

const baseReactions: MessageReaction[] = [
  {
    emoji: '❤️',
    userIds: ['me-1', 'member-1', 'member-2'],
    count: 3,
    reactedByMe: true,
  },
];

const memberLookup = new Map<string, string>([
  ['member-1', 'Sarah Connor'],
  ['member-2', 'alex_j'],
]);

describe('MessageReactionsSheet', () => {
  it('names every reactor from the conversation member map, with the reader as "You"', () => {
    const { root } = render(
      <MessageReactionsSheet
        visible
        onClose={vi.fn()}
        reactions={baseReactions}
        currentUserId="me-1"
        userLookup={memberLookup}
      />,
    );

    const copy = textOf(root);
    expect(copy).toContain('Sarah Connor');
    expect(copy).toContain('alex_j');
    expect(copy).toContain('You');
    // The title names the sheet.
    expect(copy).toContain('Reactions');
  });

  it('gives a reactor the record cannot name the honest identity word, never a fabricated one', () => {
    const { root } = render(
      <MessageReactionsSheet
        visible
        onClose={vi.fn()}
        reactions={[
          { emoji: '👍', userIds: ['former-member'], count: 1, reactedByMe: false },
        ]}
        currentUserId="me-1"
        userLookup={memberLookup}
      />,
    );

    const copy = textOf(root);
    // The honest wording for a person the record cannot name — and no
    // invented name for the id that has none.
    expect(copy).toContain('Thryft user');
    expect(copy).not.toContain('former-member');
    expect(copy).not.toContain('Member');
  });

  it('announces the reactor list as one accessibility label per row', () => {
    const { root } = render(
      <MessageReactionsSheet
        visible
        onClose={vi.fn()}
        reactions={baseReactions}
        currentUserId="me-1"
        userLookup={memberLookup}
      />,
    );

    // findAll matches the composite and the host instance of the same
    // node — dedupe so "one label per row" is an exact claim.
    const labels = Array.from(new Set(labeledRows(root)));
    expect(labels).toHaveLength(1);
    expect(labels[0]).toBe('You, Sarah Connor, alex_j reacted with ❤️');
  });

  it('shows the count beside the emoji only above one reactor', () => {
    const { root } = render(
      <MessageReactionsSheet
        visible
        onClose={vi.fn()}
        reactions={[
          { emoji: '❤️', userIds: ['me-1', 'member-1'], count: 2, reactedByMe: true },
          { emoji: '👍', userIds: ['member-2'], count: 1, reactedByMe: false },
        ]}
        currentUserId="me-1"
        userLookup={memberLookup}
      />,
    );

    const copy = textOf(root);
    expect(copy).toContain('2');
    // A single reactor needs no count — the chip grammar.
    expect(copy).not.toMatch(/\| 1 \|/);
  });

  it('renders nothing while hidden', () => {
    const { root } = render(
      <MessageReactionsSheet
        visible={false}
        onClose={vi.fn()}
        reactions={baseReactions}
        currentUserId="me-1"
        userLookup={memberLookup}
      />,
    );

    expect(textOf(root)).toBe('');
  });
});