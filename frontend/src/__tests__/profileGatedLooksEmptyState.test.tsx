import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { UserProfileListStates } from '../components/userprofile/UserProfileListStates';

// i18n initialises on import (expo-localization is mocked in setup.ts);
// the real 'profile' namespace resource drives the rendered copy.
import '../i18n/i18n';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      background: '#FFFFFF',
      surfaceAlt: '#F5F5F5',
      border: '#DDDDDD',
      borderSubtle: '#E5E5E5',
      textPrimary: '#111111',
      textSecondary: '#666666',
      textMuted: '#999999',
      textInverse: '#FFFFFF',
      brand: '#0A66C2',
      successText: '#1A7F37',
      ratingStar: '#D49454',
    },
    isDark: false,
  }),
}));

/**
 * The gated Looks/Boards-tab empty states (privacy gate, P0 back-door closure).
 *
 * When the aggregate flags canViewSocialContent false — a private profile
 * the viewer does not follow — the Looks list is empty because the content
 * is withheld, not because it does not exist. "@name hasn't published any
 * Looks… yet" would be a false promise the viewer can never resolve: the
 * empty state must name the boundary instead. The Boards tab carries the
 * same rule — the gate can flip while the tab is selected (unfollow from
 * the same screen), and "@name hasn't created any Boards… yet" would then
 * claim an absence the viewer is simply not allowed to verify.
 */
function renderLooksStates(props: Partial<React.ComponentProps<typeof UserProfileListStates>> = {}) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <UserProfileListStates
        activeTab="Looks"
        shopSegment="forsale"
        isLoading={false}
        hasError={false}
        isEmpty
        onRetry={() => {}}
        targetProfile={{ username: 'sellerone' } as never}
        storefrontSummary={null}
        {...props}
      />,
    );
  });
  return renderer;
}

function renderBoardsStates(props: Partial<React.ComponentProps<typeof UserProfileListStates>> = {}) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <UserProfileListStates
        activeTab="Boards"
        shopSegment="forsale"
        isLoading={false}
        hasError={false}
        isEmpty
        onRetry={() => {}}
        targetProfile={{ username: 'sellerone' } as never}
        storefrontSummary={null}
        boards={[]}
        {...props}
      />,
    );
  });
  return renderer;
}

function allText(renderer: TestRenderer.ReactTestRenderer): string[] {
  return renderer.root
    .findAll((node) => String(node.type) === 'Text')
    .flatMap((n) => {
      const children = n.props.children;
      if (typeof children === 'string') return [children];
      if (Array.isArray(children)) {
        const joined = children
          .filter((c): c is string | number => typeof c === 'string' || typeof c === 'number')
          .join('');
        return joined ? [joined] : [];
      }
      return [];
    });
}

describe('gated Looks empty state', () => {
  it('names the visibility boundary instead of promising items that cannot exist', () => {
    const renderer = renderLooksStates({ socialContentGated: true });
    const texts = allText(renderer);
    expect(texts).toContain("@sellerone's Looks are only visible to followers");
    // The normal empty copy would be a lie here — it asserts absence of
    // content the viewer is simply not allowed to see.
    expect(texts.some((t) => t.includes("hasn't published any Looks"))).toBe(false);
    act(() => renderer.unmount());
  });

  it('an ungated Looks tab keeps the honest "not published yet" copy', () => {
    const renderer = renderLooksStates();
    const texts = allText(renderer);
    expect(texts).toContain("@sellerone hasn't published any Looks… yet");
    expect(texts.some((t) => t.includes('approved followers'))).toBe(false);
    act(() => renderer.unmount());
  });

  it('a legacy payload without the gate flag (undefined) never gates the copy', () => {
    const renderer = renderLooksStates();
    expect(allText(renderer)).toContain("@sellerone hasn't published any Looks… yet");
    act(() => renderer.unmount());
  });
});

describe('gated Boards empty state', () => {
  it('names the visibility boundary instead of claiming an absence the viewer cannot verify', () => {
    // Reachable when the gate flips while the tab is selected — unfollow from
    // the same screen invalidates the aggregate, the boards query is withheld,
    // and boardsTabVisible keeps the selected tab rendered.
    const renderer = renderBoardsStates({ socialContentGated: true });
    const texts = allText(renderer);
    expect(texts).toContain("@sellerone's Boards are only visible to followers");
    expect(texts.some((t) => t.includes("hasn't created any Boards"))).toBe(false);
    act(() => renderer.unmount());
  });

  it('an ungated Boards tab keeps the honest "not created yet" copy', () => {
    const renderer = renderBoardsStates();
    const texts = allText(renderer);
    expect(texts).toContain("@sellerone hasn't created any Boards… yet");
    expect(texts.some((t) => t.includes('only visible to followers'))).toBe(false);
    act(() => renderer.unmount());
  });

  it('a legacy payload without the gate flag (undefined) never gates the copy', () => {
    const renderer = renderBoardsStates();
    expect(allText(renderer)).toContain("@sellerone hasn't created any Boards… yet");
    act(() => renderer.unmount());
  });
});