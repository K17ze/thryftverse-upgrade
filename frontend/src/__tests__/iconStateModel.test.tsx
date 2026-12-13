import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { AppIcon } from '../components/common/AppIcon';
import { AppGlyph } from '../components/common/AppGlyph';
import { AppIconButton } from '../components/common/AppIconButton';
import {
  IconColorRoleMap,
  ICON_COLOR_ROLES,
  type IconColorRole,
} from '../theme/iconTokens';

// Mock theme context — every key the role map resolves must exist here.
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      textPrimary: '#111111',
      textSecondary: '#666666',
      textMuted: '#999999',
      textInverse: '#FAFAFA',
      brand: '#2D68FF',
      danger: '#FF3B30',
      warning: '#FF9500',
      success: '#34C759',
      discovery: '#8E44AD',
      commerceTrust: '#0E7C66',
      scrimTextPrimary: '#FFFFFF',
      scrimTextSecondary: 'rgba(255,255,255,0.72)',
      surface: '#FFFFFF',
      surfaceAlt: '#F5F5F5',
      surfaceElevated: '#EEEEEE',
      border: '#E5E5E5',
    },
    isDark: false,
  }),
}));

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(),
    medium: vi.fn(),
    heavy: vi.fn(),
    selection: vi.fn(),
  }),
}));

vi.mock('../context/AccessibilityPreferencesContext', () => ({
  useAccessibilityPreferences: () => ({
    textSize: 'medium',
    textSizeScale: 1,
    reducedMotion: false,
    highContrast: false,
    isHydrated: true,
    setTextSize: vi.fn(),
    setReducedMotion: vi.fn(),
    setHighContrast: vi.fn(),
  }),
}));

function render(element: React.ReactElement) {
  let renderer: any;
  act(() => {
    renderer = TestRenderer.create(element);
  });
  return renderer.root;
}

const MOCK_COLORS: Record<string, string> = {
  textPrimary: '#111111',
  textSecondary: '#666666',
  textMuted: '#999999',
  textInverse: '#FAFAFA',
  brand: '#2D68FF',
  danger: '#FF3B30',
  warning: '#FF9500',
  success: '#34C759',
  discovery: '#8E44AD',
  commerceTrust: '#0E7C66',
  scrimTextPrimary: '#FFFFFF',
  scrimTextSecondary: 'rgba(255,255,255,0.72)',
};

describe('IconColorRole — the closed role set (Gestalt zx1.p parity)', () => {
  it('resolves every declared role to a theme key — none are dangling', () => {
    for (const role of ICON_COLOR_ROLES) {
      const key = IconColorRoleMap[role];
      expect(typeof key).toBe('string');
      expect(MOCK_COLORS[key], `role '${role}' → '${key}' must exist in theme`).toBeDefined();
    }
    // The type-level contract: the union and the map hold the same members.
    expect(ICON_COLOR_ROLES).toHaveLength(Object.keys(IconColorRoleMap).length);
    expect(new Set(ICON_COLOR_ROLES).size).toBe(13);
  });
});

describe('AppIcon colorRole', () => {
  it('resolves a role to its themed color', () => {
    const root = render(<AppIcon name="eye" colorRole="danger" />);
    expect(root.findByType('Ionicons').props.color).toBe('#FF3B30');
  });

  it('a stated role wins over a raw color prop', () => {
    const root = render(
      <AppIcon name="eye" colorRole="inverse" color="danger" />,
    );
    expect(root.findByType('Ionicons').props.color).toBe('#FAFAFA');
  });

  it('still resolves plain theme keys when no role is given', () => {
    const root = render(<AppIcon name="eye" color="warning" />);
    expect(root.findByType('Ionicons').props.color).toBe('#FF9500');
  });
});

describe('AppIcon indicator (Gestalt Indicator parity)', () => {
  it('composes a hidden status dot onto the icon', () => {
    const root = render(<AppIcon name="eye" indicator testID="icon" />);
    const dot = root.findByProps({ testID: 'icon-indicator' });
    expect(dot.props.accessible).toBe(false);
    expect(dot.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(dot.props.accessibilityElementsHidden).toBe(true);
  });

  it('composes the dot onto house glyphs too', () => {
    const root = render(<AppIcon name="box" indicator testID="box" />);
    const dot = root.findByProps({ testID: 'box-indicator' });
    expect(dot.props.importantForAccessibility).toBe('no-hide-descendants');
  });
});

describe('Accessibility intent parity on the SVG glyph layers', () => {
  it('decorative hides a house glyph from accessibility services', () => {
    const root = render(<AppIcon name="box" decorative />);
    const svg = root.findByProps({ testID: 'house-glyph-box' });
    expect(svg.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(svg.props.accessibilityElementsHidden).toBe(true);
    expect(svg.props.accessible).toBe(false);
  });

  it('an explicit label beats decorative on a house glyph', () => {
    const root = render(
      <AppIcon name="box" decorative accessibilityLabel="Parcel" />,
    );
    const svg = root.findByProps({ testID: 'house-glyph-box' });
    expect(svg.props.accessible).toBe(true);
    expect(svg.props.accessibilityRole).toBe('image');
    expect(svg.props.importantForAccessibility).toBe('auto');
  });

  it('decorative hides an AppGlyph drawing', () => {
    const root = render(<AppGlyph name="camera" decorative />);
    const icon = root.findByType('MaterialCommunityIcons');
    expect(icon.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(icon.props.accessibilityElementsHidden).toBe(true);
  });

  it('AppGlyph resolves a colorRole and theme keys for the library glyph', () => {
    const root = render(<AppGlyph name="camera" colorRole="brand" />);
    expect(root.findByType('MaterialCommunityIcons').props).toMatchObject({ name: 'camera-outline', color: '#2D68FF' });
    const keyed = render(<AppGlyph name="camera" color="danger" />);
    expect(keyed.findByType('MaterialCommunityIcons').props.color).toBe('#FF3B30');
  });
});

describe('Glyph accessibility posture — presentational by default', () => {
  // Evidence: the N4 milestone report (.flagship/icon-milestone/task-N4-report.md)
  // documented that `accessible={false}` never hid a glyph —
  // `hiddenFromAccessibility = decorative && !isAccessible` left the
  // private-use codepoint at importantForAccessibility='auto', so TalkBack
  // read it inside already-labelled controls. The wrapped render path already
  // hid every non-accessible child via 'no-hide-descendants'; the bare glyph
  // path now agrees: a glyph enters the accessibility tree only when it
  // carries a label or is explicitly `accessible`. This matches the Gestalt
  // AUTO record the HouseGlyphs comment cites — icons are presentational
  // unless they declare intent.
  it('an undeclared AppIcon glyph stays out of the accessibility tree', () => {
    const root = render(<AppIcon name="eye" />);
    const icon = root.findByType('Ionicons');
    expect(icon.props.accessibilityElementsHidden).toBe(true);
    expect(icon.props.importantForAccessibility).toBe('no-hide-descendants');
  });

  it('accessible={false} hides the glyph — the documented N4 defect class', () => {
    const root = render(<AppIcon name="eye" accessible={false} />);
    const icon = root.findByType('Ionicons');
    expect(icon.props.accessibilityElementsHidden).toBe(true);
    expect(icon.props.importantForAccessibility).toBe('no-hide-descendants');
  });

  it('an explicit label still exposes the glyph as an image', () => {
    const root = render(<AppIcon name="eye" accessibilityLabel="Liked" />);
    const icon = root.findByType('Ionicons');
    expect(icon.props.accessibilityElementsHidden).toBe(false);
    expect(icon.props.importantForAccessibility).toBe('auto');
    // The labelled glyph takes the wrapped path so the label has a node to
    // live on — the same posture an explicit `accessible` produces.
    const labelled = root.findAll((n: any) => n.props?.accessibilityLabel === 'Liked');
    expect(labelled.length).toBeGreaterThan(0);
  });

  it('accessible={true} exposes the glyph even without a label', () => {
    const root = render(<AppIcon name="eye" accessible />);
    const icon = root.findByType('Ionicons');
    expect(icon.props.accessibilityElementsHidden).toBe(false);
    expect(icon.props.importantForAccessibility).toBe('auto');
  });

  it('an undeclared house glyph stays out of the accessibility tree', () => {
    const root = render(<AppIcon name="box" />);
    const svg = root.findByProps({ testID: 'house-glyph-box' });
    expect(svg.props.accessibilityElementsHidden).toBe(true);
    expect(svg.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(svg.props.accessible).toBe(false);
  });

  it('an undeclared AppGlyph drawing stays out of the accessibility tree', () => {
    const root = render(<AppGlyph name="camera" />);
    const frame = root.findByType('View');
    expect(frame.props.accessibilityElementsHidden).toBe(true);
    expect(frame.props.importantForAccessibility).toBe('no-hide-descendants');
  });
});

describe('AppIconButton colorRole + indicator', () => {
  it('resolves the role to a theme key passed through to the glyph', () => {
    const root = render(
      <AppIconButton
        name="eye"
        colorRole="subtle"
        accessibilityLabel="Like"
      />,
    );
    expect(root.findByType('Ionicons').props.color).toBe('#666666');
  });

  it('disabled state still wins over an explicit role', () => {
    const root = render(
      <AppIconButton
        name="eye"
        colorRole="danger"
        disabled
        accessibilityLabel="Like"
      />,
    );
    expect(root.findByType('Ionicons').props.color).toBe('#999999');
  });

  it('keeps disabled selected controls muted and announces loading as unavailable', () => {
    const disabled = render(
      <AppIconButton name="eye" selected disabled containerVariant="tinted" accessibilityLabel="Like" />,
    );
    expect(disabled.findByType('Ionicons').props.color).toBe('#999999');

    const loading = render(
      <AppIconButton name="eye" loading accessibilityLabel="Like" testID="loading" />,
    );
    const control = loading.findByType('Pressable');
    expect(control.props.disabled).toBe(true);
    expect(control.props.accessibilityState).toMatchObject({ disabled: true, busy: true });
  });

  it('renders the indicator dot when no count badge occupies the slot', () => {
    const root = render(
      <AppIconButton
        name="inbox"
        indicator
        accessibilityLabel="Inbox"
        testID="btn"
      />,
    );
    expect(root.findByProps({ testID: 'btn-indicator' }).props.importantForAccessibility).toBe(
      'no-hide-descendants',
    );
  });

  it('a count badge takes the slot and suppresses the dot', () => {
    const root = render(
      <AppIconButton
        name="inbox"
        indicator
        badgeCount={3}
        accessibilityLabel="Inbox"
        testID="btn"
      />,
    );
    expect(root.findAllByProps({ testID: 'btn-indicator' })).toHaveLength(0);
    // The numbered badge still renders.
    expect(
      root.findAllByType('Text').some((n: any) => n.props.children === '3'),
    ).toBe(true);
  });
});
