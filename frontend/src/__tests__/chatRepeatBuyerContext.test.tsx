/**
 * Repeat-buyer context row — Depop "You've sold to this buyer before"
 * parity in ChatListingContextBar.
 *
 * Covers:
 *  - the metadata line renders strictly from
 *    context.counterparty.priorCompletedOrders (server-scoped to
 *    seller_id = viewer, emitted only when > 0)
 *  - plural copy resolves through the real en.json messaging namespace
 *  - nothing renders without the field — buyers, groups, and
 *    first-time dyads stay silent (never a fabricated count)
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import type { ConversationContext } from '../domain';
import { ChatListingContextBar } from '../components/chat/ChatListingContextBar';
import enJson from '../i18n/locales/en.json';

// ── Theme mock (same token shape as awayModeOwnerSurface.test.tsx) ──
vi.mock('../theme/ThemeContext', () => {
  const mockColors = {
    background: '#ffffff',
    surface: '#f5f5f5',
    surfaceElevated: '#ffffff',
    surfaceAlt: '#f0f0f0',
    textPrimary: '#000000',
    textSecondary: '#666666',
    textMuted: '#999999',
    textInverse: '#ffffff',
    border: '#e0e0e0',
    borderSubtle: '#f0f0f0',
    brand: '#0066cc',
    input: '#f5f5f5',
    rowPressed: '#eeeeee',
    successText: '#00aa44',
    warningText: '#aa6600',
    dangerText: '#cc0000',
    overlay: 'rgba(0,0,0,0.4)',
  };
  const ctx = {
    themePreference: 'light' as const,
    resolvedTheme: 'light' as const,
    colors: mockColors,
    isDark: false,
    setThemePreference: () => {},
  };
  return {
    ThemeProvider: ({ children }: { children: React.ReactNode }) =>
      React.createElement('ThemeProvider', null, children),
    useAppTheme: () => ctx,
  };
});

// ── i18n mock resolving the real en.json messaging namespace — asserts
//    rendered copy equals shipped strings (incl. _one/_other plurals). ──
vi.mock('../i18n/useAppTranslation', () => {
  const t = (key: string, opts?: Record<string, unknown>) => {
    const scoped = key.includes(':') ? key.split(':')[1] : key;
    let node: unknown = enJson.messaging;
    const parts = scoped.split('.');
    let leaf = node as Record<string, unknown> | undefined;
    for (const part of parts.slice(0, -1)) {
      leaf = leaf?.[part] as Record<string, unknown> | undefined;
    }
    const base = parts[parts.length - 1];
    const count = typeof opts?.count === 'number' ? opts.count : undefined;
    const pluralKey =
      count === 1 ? `${base}_one` : count !== undefined ? `${base}_other` : base;
    let str =
      (leaf?.[pluralKey] as string | undefined) ??
      (leaf?.[base] as string | undefined) ??
      key;
    if (opts) {
      for (const [k, v] of Object.entries(opts)) {
        str = str.replaceAll(`{{${k}}}`, String(v));
      }
    }
    return str;
  };
  return { useAppTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

vi.mock('../components/common/AppIcon', () => ({
  AppIcon: () => null,
}));

vi.mock('../components/CachedImage', () => ({
  CachedImage: () => null,
}));

vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: ({ children, ...props }: { children?: React.ReactNode }) =>
    React.createElement('AnimatedPressable', props, children),
}));

function renderTree(el: React.ReactElement): TestRenderer.ReactTestRenderer {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(el);
  });
  return renderer!;
}

function findTextInstances(node: TestRenderer.ReactTestInstance | string | null): string[] {
  if (typeof node === 'string') return [node];
  if (!node) return [];
  const instances: string[] = [];
  const children = (node as TestRenderer.ReactTestInstance).children;
  if (Array.isArray(children)) {
    for (const child of children) {
      if (typeof child === 'string') {
        instances.push(child);
      } else if (child && typeof child === 'object') {
        instances.push(...findTextInstances(child as TestRenderer.ReactTestInstance));
      }
    }
  }
  return instances;
}

function getAllText(renderer: TestRenderer.ReactTestRenderer): string[] {
  return findTextInstances(renderer.root);
}

const LISTING = {
  id: 'l-1',
  title: 'Vintage denim jacket',
  price: 42,
  currency: 'GBP',
  status: 'active' as const,
};

const renderBar = (context: ConversationContext) =>
  renderTree(
    <ChatListingContextBar
      context={context}
      priceDisplay="£42"
      onPress={() => {}}
    />,
  );

describe('ChatListingContextBar — repeat-buyer counterparty row', () => {
  it('renders the plural line from the real server field', () => {
    const renderer = renderBar({
      listing: LISTING,
      counterparty: { priorCompletedOrders: 3 },
    });
    const texts = getAllText(renderer);
    expect(texts).toContain(enJson.messaging.orders.repeatBuyer_other.replace('{{count}}', '3'));
    expect(texts.some((t) => t.includes('sold to this buyer'))).toBe(true);
  });

  it('renders the singular line for a first repeat sale', () => {
    const renderer = renderBar({
      listing: LISTING,
      counterparty: { priorCompletedOrders: 1 },
    });
    const texts = getAllText(renderer);
    expect(texts).toContain(enJson.messaging.orders.repeatBuyer_one);
  });

  it('stays silent when the counterparty field is absent or zero', () => {
    const absent = renderBar({ listing: LISTING });
    expect(getAllText(absent).some((t) => t.includes('sold to this buyer'))).toBe(false);

    const zero = renderBar({
      listing: LISTING,
      counterparty: { priorCompletedOrders: 0 },
    });
    expect(getAllText(zero).some((t) => t.includes('sold to this buyer'))).toBe(false);
  });

  it('never fabricates — no counterparty context still renders the listing row', () => {
    const renderer = renderBar({ listing: LISTING });
    const texts = getAllText(renderer);
    expect(texts).toContain('Vintage denim jacket');
    expect(texts).toContain('£42');
  });

  it('renders nothing without a listing context (existing early return)', () => {
    const renderer = renderBar({ counterparty: { priorCompletedOrders: 5 } });
    expect(getAllText(renderer)).toHaveLength(0);
  });
});
