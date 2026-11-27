/**
 * AppInlineBanner family contract (GAP-CMP-04, wave 35).
 *
 * Two things are under test:
 * 1. The primitive renders the closed severity→token table — a consumer cannot
 *    pass a colour, and each (severity × placement) resolves to the exact
 *    tokens the migrated surfaces rendered by hand before.
 * 2. Each migrated consumer still renders the copy, glyph, role and colour its
 *    screens showed before the extraction. This is the preserve-and-elevate
 *    evidence: extraction moved the drawing, not the surface.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { StyleSheet, Text } from 'react-native';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { IconSize } from '../theme/iconTokens';

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../components/common/AppIcon', () => ({
  AppIcon: (props: Record<string, unknown>) => React.createElement('banner-icon', props),
}));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('trigger-button', props),
}));
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

import { AppInlineBanner } from '../components/ui/AppInlineBanner';
import { ChatBlockedBanner } from '../components/chat/ChatBlockedBanner';
import { ChatSafetyBanner } from '../components/chat/ChatSafetyBanner';
import { CommerceDetailOfflineBanner } from '../components/commerce/detail/CommerceDetailOfflineBanner';
import { CommerceDetailFreshnessBanner } from '../components/commerce/detail/CommerceDetailFreshnessBanner';
import { CheckoutPartialDataBanner } from '../components/checkout/CheckoutPartialDataBanner';
import { CoOwnOfflineBanner } from '../components/coown/CoOwnOfflineBanner';
import { ExtractionStatusBanner } from '../components/catalogImport/ExtractionStatusBanner';
import type { ExtractionRunDTO } from '../services/catalogImportApi';
import type { ChatSafetyWarning } from '../utils/chatSafetyWarnings';

const flat = (style: unknown): Record<string, unknown> =>
  (StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>;

async function render(element: React.ReactElement) {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(element);
  });
  return tree;
}

function containerOf(tree: TestRenderer.ReactTestRenderer, role: 'alert' | 'button') {
  const found = tree.root.findAllByProps({ accessibilityRole: role });
  expect(found.length).toBeGreaterThan(0);
  return found[0];
}

function iconOf(tree: TestRenderer.ReactTestRenderer) {
  return tree.root.findByType('banner-icon' as React.ElementType);
}

function allTextStyles(tree: TestRenderer.ReactTestRenderer) {
  return tree.root.findAllByType(Text).map((node) => flat(node.props.style));
}

// ── 1. The severity table is the primitive's, and it is closed ──────────────

describe('AppInlineBanner severity table (inset)', () => {
  const expected: Array<{
    severity: 'warning' | 'error' | 'success' | 'recommendation' | 'info';
    fill: string;
    border: string;
    title: string;
    detail: string;
    glyph: string;
  }> = [
    { severity: 'warning', fill: LIGHT_COLORS.warningSubtle, border: LIGHT_COLORS.warningBorder, title: LIGHT_COLORS.warningText, detail: LIGHT_COLORS.textSecondary, glyph: 'alert-circle-outline' },
    { severity: 'error', fill: LIGHT_COLORS.dangerSubtle, border: LIGHT_COLORS.dangerBorder, title: LIGHT_COLORS.dangerText, detail: LIGHT_COLORS.textSecondary, glyph: 'alert-circle' },
    { severity: 'success', fill: LIGHT_COLORS.successSubtle, border: LIGHT_COLORS.successBorder, title: LIGHT_COLORS.successText, detail: LIGHT_COLORS.textSecondary, glyph: 'checkmark-circle-outline' },
    { severity: 'recommendation', fill: LIGHT_COLORS.brandSubtle, border: LIGHT_COLORS.brandBorder, title: LIGHT_COLORS.brand, detail: LIGHT_COLORS.textSecondary, glyph: 'bulb-outline' },
    { severity: 'info', fill: LIGHT_COLORS.surfaceAlt, border: LIGHT_COLORS.border, title: LIGHT_COLORS.textSecondary, detail: LIGHT_COLORS.textMuted, glyph: 'information-circle-outline' },
  ];

  it.each(expected)('$severity inset renders its fill, outline, title ink, detail ink and default glyph', async (row) => {
    const tree = await render(
      <AppInlineBanner placement="inset" severity={row.severity} title="Title line" detail="Detail line" />,
    );
    const container = containerOf(tree, 'alert');
    const style = flat(container.props.style);
    expect(style.backgroundColor).toBe(row.fill);
    expect(style.borderColor).toBe(row.border);
    expect(style.borderWidth).toBe(StyleSheet.hairlineWidth);
    expect(container.props.accessibilityLiveRegion).toBe('polite');

    const texts = allTextStyles(tree);
    expect(texts.some((t) => t.color === row.title)).toBe(true);
    expect(texts.some((t) => t.color === row.detail)).toBe(true);

    const icon = iconOf(tree);
    expect(icon.props.name).toBe(row.glyph);
    expect(icon.props.size).toBe(IconSize.xs);
    await act(async () => tree.unmount());
  });

  it('renders nothing when there is no copy — fail closed', async () => {
    const tree = await render(<AppInlineBanner placement="inset" severity="warning" />);
    expect(tree.toJSON()).toBeNull();
  });

  it('the whole-banner tap target keeps role button and the composed label', async () => {
    const onRetry = vi.fn();
    const tree = await render(
      <AppInlineBanner
        placement="inset"
        severity="error"
        title="Couldn't refresh"
        detail="Tap to retry · showing last known"
        action={{ label: 'Tap to retry', onPress: onRetry, kind: 'whole' }}
      />,
    );
    const container = containerOf(tree, 'button');
    expect(container.props.accessibilityLabel).toBe("Couldn't refresh. Tap to retry.");
    await act(async () => container.props.onPress());
    expect(onRetry).toHaveBeenCalledOnce();
    await act(async () => tree.unmount());
  });
});

describe('AppInlineBanner edge and ruled grammars', () => {
  it('edge strips carry the surfaceAlt fill and the bottom hairline, and announce', async () => {
    const tree = await render(<AppInlineBanner placement="edge" severity="info" message="A quiet note." />);
    const container = containerOf(tree, 'alert');
    const style = flat(container.props.style);
    expect(style.backgroundColor).toBe(LIGHT_COLORS.surfaceAlt);
    expect(style.borderBottomColor).toBe(LIGHT_COLORS.borderSubtle);
    expect(style.borderBottomWidth).toBe(StyleSheet.hairlineWidth);
    expect(style.borderTopWidth).toBeUndefined();
    const texts = allTextStyles(tree);
    expect(texts.some((t) => t.color === LIGHT_COLORS.textSecondary)).toBe(true);
    expect(iconOf(tree).props.color).toBe(LIGHT_COLORS.textMuted);
    await act(async () => tree.unmount());
  });

  it('edge severity emphasises ink, not a second fill', async () => {
    const tree = await render(<AppInlineBanner placement="edge" severity="error" message="Danger." />);
    const style = flat(containerOf(tree, 'alert').props.style);
    expect(style.backgroundColor).toBe(LIGHT_COLORS.surfaceAlt); // same neutral fill
    const texts = allTextStyles(tree);
    expect(texts.some((t) => t.color === LIGHT_COLORS.dangerText)).toBe(true);
    expect(iconOf(tree).props.color).toBe(LIGHT_COLORS.dangerText);
    await act(async () => tree.unmount());
  });

  it('ruled rows draw no fill — top and bottom hairlines only, quiet text, severity in the glyph', async () => {
    const tree = await render(<AppInlineBanner placement="ruled" severity="warning" message="Extraction failed." />);
    const style = flat(containerOf(tree, 'alert').props.style);
    expect(style.backgroundColor).toBeUndefined();
    expect(style.borderColor).toBe(LIGHT_COLORS.borderSubtle);
    expect(style.borderTopWidth).toBe(StyleSheet.hairlineWidth);
    expect(style.borderBottomWidth).toBe(StyleSheet.hairlineWidth);
    const texts = allTextStyles(tree);
    expect(texts.every((t) => t.color === LIGHT_COLORS.textSecondary)).toBe(true); // the row stays quiet
    expect(iconOf(tree).props.color).toBe(LIGHT_COLORS.warningText);
    expect(iconOf(tree).props.size).toBe(IconSize.compact); // the 18pt status-row band, as extracted
    await act(async () => tree.unmount());
  });
});

// ── 2. The consumers still show their screens what they showed before ────────

describe('ChatSafetyBanner — level emphasis unchanged through the primitive', () => {
  const levels: Array<{ level: ChatSafetyWarning['level']; glyph: string; ink: string }> = [
    { level: 'danger', glyph: 'warning', ink: LIGHT_COLORS.dangerText },
    { level: 'caution', glyph: 'alert-circle-outline', ink: LIGHT_COLORS.warningText },
    { level: 'info', glyph: 'lock-closed-outline', ink: LIGHT_COLORS.textSecondary },
  ];

  it.each(levels)('$level renders the same filled glyph, ink and copy as before', async ({ level, glyph, ink }) => {
    const warning = { level, message: 'Conversation flagged.' } as ChatSafetyWarning;
    const tree = await render(<ChatSafetyBanner warning={warning} />);
    const icon = iconOf(tree);
    expect(icon.props.name).toBe(glyph);
    expect(icon.props.variant).toBe('filled'); // this banner has always drawn its filled glyphs
    const texts = allTextStyles(tree);
    expect(texts.some((t) => t.color === ink)).toBe(true);
    expect(JSON.stringify(tree.toJSON())).toContain('Conversation flagged.');
    await act(async () => tree.unmount());
  });
});

describe('ChatBlockedBanner — copy and inline unblock preserved', () => {
  it('renders the same sentence, the same inline action, and reaches the unblock handler', async () => {
    const onUnblock = vi.fn();
    const tree = await render(<ChatBlockedBanner onUnblock={onUnblock} />);
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('You blocked this user.');
    expect(json).toContain('Unblock to continue.');
    const action = tree.root.findAll((n) => n.props.onPress !== undefined);
    expect(action.length).toBeGreaterThan(0);
    await act(async () => action[action.length - 1].props.onPress());
    expect(onUnblock).toHaveBeenCalledOnce();
    const icon = iconOf(tree);
    expect(icon.props.concept).toBe('lock');
    expect(icon.props.color).toBe(LIGHT_COLORS.textMuted);
    await act(async () => tree.unmount());
  });
});

describe('CommerceDetailOfflineBanner + CoOwnOfflineBanner — one surface, one grammar', () => {
  it('offline renders title, last-synced detail and the cloud glyph on the warning surface', async () => {
    const tree = await render(<CommerceDetailOfflineBanner isOffline lastSyncedLabel="14:02" />);
    const style = flat(containerOf(tree, 'alert').props.style);
    expect(style.backgroundColor).toBe(LIGHT_COLORS.warningSubtle);
    expect(style.borderColor).toBe(LIGHT_COLORS.warningBorder);
    expect(iconOf(tree).props.name).toBe('cloud-offline-outline');
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('Offline');
    expect(json).toContain('Showing cached data · last synced 14:02');
    await act(async () => tree.unmount());

    const coown = await render(<CoOwnOfflineBanner isOffline />);
    const coownStyle = flat(containerOf(coown, 'alert').props.style);
    expect(coownStyle.backgroundColor).toBe(LIGHT_COLORS.warningSubtle);
    expect(JSON.stringify(coown.toJSON())).toContain('Showing cached data');
    await act(async () => coown.unmount());
  });

  it('renders nothing while online', async () => {
    const tree = await render(<CommerceDetailOfflineBanner isOffline={false} />);
    expect(tree.toJSON()).toBeNull();
  });
});

describe('CommerceDetailFreshnessBanner — states and precedence preserved', () => {
  it('failed is the whole-banner tap target with its exact composed label, even while also stale', async () => {
    const onRetry = vi.fn();
    const tree = await render(
      <CommerceDetailFreshnessBanner refreshFailed isStale isRefreshing onRetry={onRetry} />,
    );
    const container = containerOf(tree, 'button');
    expect(container.props.accessibilityLabel).toBe("Couldn't refresh. Tap to retry.");
    // The whole-banner pressable carries a press-style function, exactly as the
    // shipped freshness Pressable did — evaluate it at pressed:false.
    const styleProp = container.props.style;
    const style = flat(typeof styleProp === 'function' ? styleProp({ pressed: false }) : styleProp);
    expect(style.backgroundColor).toBe(LIGHT_COLORS.dangerSubtle);
    expect(iconOf(tree).props.name).toBe('refresh-circle-outline');
    await act(async () => container.props.onPress());
    expect(onRetry).toHaveBeenCalledOnce();
    await act(async () => tree.unmount());
  });

  it('updating is the neutral info inset; stale is the warning inset; all-false renders nothing', async () => {
    const updating = await render(<CommerceDetailFreshnessBanner isRefreshing />);
    expect(flat(containerOf(updating, 'alert').props.style).backgroundColor).toBe(LIGHT_COLORS.surfaceAlt);
    expect(JSON.stringify(updating.toJSON())).toContain('Updating');
    expect(iconOf(updating).props.name).toBe('sync-outline');
    await act(async () => updating.unmount());

    const stale = await render(<CommerceDetailFreshnessBanner isStale />);
    expect(flat(containerOf(stale, 'alert').props.style).backgroundColor).toBe(LIGHT_COLORS.warningSubtle);
    expect(JSON.stringify(stale.toJSON())).toContain('Reconnecting');
    expect(iconOf(stale).props.name).toBe('time-outline');
    await act(async () => stale.unmount());

    const quiet = await render(<CommerceDetailFreshnessBanner />);
    expect(quiet.toJSON()).toBeNull();
  });
});

describe('CheckoutPartialDataBanner — the checkout grammar arrives intact', () => {
  it('keeps the caller-supplied glyph at 16pt, the tabular message and the compact outlined action', async () => {
    const onAction = vi.fn();
    const tree = await render(
      <CheckoutPartialDataBanner icon="wallet-outline" message="Some fields need your review." actionLabel="Review" onAction={onAction} />,
    );
    const icon = iconOf(tree);
    expect(icon.props.name).toBe('wallet-outline'); // CheckoutScreen still chooses the glyph
    expect(icon.props.size).toBe(IconSize.sm);
    const texts = allTextStyles(tree);
    expect(texts.some((t) => t.color === LIGHT_COLORS.warningText && Array.isArray(t.fontVariant) && t.fontVariant.includes('tabular-nums'))).toBe(true);
    const action = tree.root.findByProps({ accessibilityLabel: 'Review' });
    expect(action.props.accessibilityRole).toBe('button');
    expect(action.props.accessibilityHint).toBe('checkout.a11y.partialDataRetry');
    const actionStyle = flat(action.props.style);
    expect(actionStyle.minHeight).toBe(32); // Control.chromeCompact — the registered compact action box
    expect(actionStyle.borderColor).toBe(LIGHT_COLORS.warningBorder);
    expect(actionStyle.backgroundColor).toBe(LIGHT_COLORS.surface);
    await act(async () => action.props.onPress());
    expect(onAction).toHaveBeenCalledOnce();
    await act(async () => tree.unmount());
  });
});

describe('ExtractionStatusBanner — controls stay controls, outcomes render through the primitive', () => {
  const runWith = (outcome: string, isEmpty = false) =>
    ({ outcome, isEmpty, id: 'run-1' }) as unknown as ExtractionRunDTO;

  it('a failed extraction is a ruled row with the alert glyph in warning ink, the row text quiet', async () => {
    const tree = await render(
      <ExtractionStatusBanner run={runWith('failed')} loading={false} triggering={false} isRunning={false} onTrigger={() => {}} />,
    );
    const style = flat(containerOf(tree, 'alert').props.style);
    expect(style.borderTopWidth).toBe(StyleSheet.hairlineWidth);
    expect(style.backgroundColor).toBeUndefined();
    expect(iconOf(tree).props.name).toBe('alert-circle');
    expect(iconOf(tree).props.color).toBe(LIGHT_COLORS.warningText);
    expect(JSON.stringify(tree.toJSON())).toContain('Extraction failed — fill fields manually');
    await act(async () => tree.unmount());
  });

  it('an unavailable model stays a neutral row with the bag glyph', async () => {
    const tree = await render(
      <ExtractionStatusBanner run={runWith('unavailable_no_model')} loading={false} triggering={false} isRunning={false} onTrigger={() => {}} />,
    );
    expect(iconOf(tree).props.name).toBe('bag-handle-outline');
    expect(iconOf(tree).props.color).toBe(LIGHT_COLORS.textMuted);
    expect(JSON.stringify(tree.toJSON())).toContain('Extraction unavailable — fill fields manually');
    await act(async () => tree.unmount());
  });

  it('the idle trigger keeps its local 48pt control row', async () => {
    const onTrigger = vi.fn();
    const tree = await render(
      <ExtractionStatusBanner run={null} loading={false} triggering={false} isRunning={false} onTrigger={onTrigger} />,
    );
    const trigger = tree.root.findByType('trigger-button' as React.ElementType);
    expect(trigger.props.accessibilityLabel).toBe('Extract fields from photo');
    const icon = iconOf(tree);
    // The row asks the registry for the scanner by its own word; `scan` is the
    // `SemanticIconMap` noun whose outline slot is `scan-outline`, and
    // `iconConceptVocabulary.test.ts` asserts that concept renders that glyph.
    expect(icon.props.concept).toBe('scan');
    expect(icon.props.size).toBe(18);
    await act(async () => trigger.props.onPress());
    expect(onTrigger).toHaveBeenCalledOnce();
    await act(async () => tree.unmount());
  });

  it('a populated run draws no banner', async () => {
    const tree = await render(
      <ExtractionStatusBanner run={runWith('succeeded')} loading={false} triggering={false} isRunning={false} onTrigger={() => {}} />,
    );
    expect(tree.toJSON()).toBeNull();
  });
});
