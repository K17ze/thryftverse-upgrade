import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: {} }),
}));

vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, values?: Record<string, string>) => `${key}${values?.name ? ` ${values.name}` : ''}`,
  }),
}));

vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) =>
    React.createElement('AnimatedPressable', props, props.children as React.ReactNode),
}));

vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('CachedImage', props),
}));

vi.mock('../components/common/AppIcon', () => ({
  AppIcon: (props: Record<string, unknown>) => React.createElement('AppIcon', props),
}));

vi.mock('../presentation/unifiedDiscoveryStyles', () => ({
  createUnifiedDiscoveryStyles: () => new Proxy({}, { get: (_target, key) => key }),
}));

import { DiscoveryPeopleResultRow } from '../components/discovery/DiscoveryPeopleResultRow';

describe('DiscoveryPeopleResultRow', () => {
  it('uses the displayed profile name in its accessible name', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <DiscoveryPeopleResultRow
          user={{ id: 'user-1', username: 'archive', displayName: 'Archive Studio', avatar: null, isFollowing: true }}
          onPress={vi.fn()}
        />,
      );
    });

    const row = renderer.root.findByType('AnimatedPressable' as unknown as React.ElementType);
    expect(row.props.accessibilityLabel).toContain('Archive Studio');
    expect(row.props.accessibilityLabel).toContain('Archive Studio');
    expect(renderer.root.findAllByType('Text' as unknown as React.ElementType)
      .some((node) => node.props.children === 'Archive Studio')).toBe(true);

    renderer.unmount();
  });

  it('announces the visible @username when no display name exists', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <DiscoveryPeopleResultRow
          user={{ id: 'user-2', username: 'archive', displayName: null, avatar: null }}
          onPress={vi.fn()}
        />,
      );
    });

    const row = renderer.root.findByType('AnimatedPressable' as unknown as React.ElementType);
    expect(row.props.accessibilityLabel).toContain('@archive');
    expect(renderer.root.findAllByType('Text' as unknown as React.ElementType)
      .some((node) => node.props.children === '@archive')).toBe(true);

    renderer.unmount();
  });
});
