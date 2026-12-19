/**
 * transactionalEmphasisGrammar — the annotated-text primitive's contract
 * (eBay 6.280 audit, wave 92 item 3).
 *
 * What is held here:
 *   - the segment grammar: runs render in reading order, joined by the
 *     primitive's single space; a run with no text renders nothing; a call
 *     with no renderable runs renders nothing at all (fail-closed — no
 *     segment is ever fabricated to fill a line);
 *   - the role map: `price` carries the transactional money voice (tabular
 *     figures, the priceList family), `strike` the superseded-value voice
 *     (line-through, muted);
 *   - the identity integration: the PDP identity block's value row renders
 *     its price pair through the primitive, and the discount badge keeps
 *     its own containment (a badge is a status surface, not a run of text).
 *
 * The backend half of the wire contract is QUEUED, not built here — the
 * primitive's docblock states why (the price string is viewer-currency
 * derived client-side). These tests hold the client half's grammar so the
 * server contract can later swap client-derived segments for server
 * segments without a render change.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { AnnotatedText, type AnnotatedSegment } from '../components/commerce/detail/AnnotatedText';
import { CommerceDetailIdentity } from '../components/commerce/detail/CommerceDetailIdentity';
import { TypographyV2 } from '../theme/typography.v2';

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));

function renderTree(el: React.ReactElement): TestRenderer.ReactTestRenderer {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(el);
  });
  return renderer!;
}

function collectText(renderer: TestRenderer.ReactTestRenderer): string[] {
  const out: string[] = [];
  const walk = (node: TestRenderer.ReactTestInstance | string | null) => {
    if (typeof node === 'string') { out.push(node); return; }
    if (!node) return;
    for (const child of (node as TestRenderer.ReactTestInstance).children) walk(child);
  };
  walk(renderer.root);
  return out;
}

/** Every style object a rendered node carries, flattened. */
function collectStyles(renderer: TestRenderer.ReactTestRenderer): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const walk = (node: TestRenderer.ReactTestInstance | string | null) => {
    if (!node || typeof node === 'string') return;
    const style = (node.props as { style?: unknown }).style;
    if (style) {
      for (const entry of Array.isArray(style) ? style : [style]) {
        if (entry && typeof entry === 'object') out.push(entry as Record<string, unknown>);
      }
    }
    for (const child of (node as TestRenderer.ReactTestInstance).children) walk(child);
  };
  walk(renderer.root);
  return out;
}

describe('AnnotatedText — the segment grammar', () => {
  it('renders the runs in reading order, joined by the primitive’s single space', () => {
    const segments: AnnotatedSegment[] = [
      { text: '£120.00', role: 'price' },
      { text: '£150.00', role: 'strike' },
    ];
    const renderer = renderTree(<AnnotatedText segments={segments} />);
    expect(collectText(renderer).join('')).toBe('£120.00 £150.00');
    act(() => renderer.unmount());
  });

  it('fails closed — no renderable runs render nothing', () => {
    const empty = renderTree(<AnnotatedText segments={[]} />);
    expect(collectText(empty)).toHaveLength(0);
    act(() => empty.unmount());
    const blank = renderTree(<AnnotatedText segments={[{ text: '', role: 'price' }]} />);
    expect(collectText(blank)).toHaveLength(0);
    act(() => blank.unmount());
  });

  it('drops a text-less run and keeps the rest', () => {
    const segments: AnnotatedSegment[] = [
      { text: '', role: 'muted' },
      { text: '£120.00', role: 'price' },
    ];
    const renderer = renderTree(<AnnotatedText segments={segments} />);
    expect(collectText(renderer).join('')).toBe('£120.00');
    act(() => renderer.unmount());
  });
});

describe('AnnotatedText — the role map carries the transactional voices', () => {
  it('price carries tabular figures on the priceList family', () => {
    const renderer = renderTree(
      <AnnotatedText segments={[{ text: '£120.00', role: 'price' }]} />,
    );
    const styles = collectStyles(renderer);
    const price = styles.find((style) => style.fontVariant !== undefined);
    expect(price).toBeDefined();
    expect(price!.fontVariant).toContain('tabular-nums');
    expect(price!.fontFamily).toBe(TypographyV2.priceList.fontFamily);
    act(() => renderer.unmount());
  });

  it('strike carries the line-through and muted voice', () => {
    const renderer = renderTree(
      <AnnotatedText segments={[{ text: '£150.00', role: 'strike' }]} />,
    );
    const styles = collectStyles(renderer);
    const strike = styles.find((style) => style.textDecorationLine === 'line-through');
    expect(strike).toBeDefined();
    expect(strike!.color).toBe(LIGHT_COLORS.textMuted);
    act(() => renderer.unmount());
  });
});

describe('CommerceDetailIdentity — the value row renders through the primitive', () => {
  it('renders the price pair as one transactional statement beside the badge', () => {
    const renderer = renderTree(
      <CommerceDetailIdentity
        title="Mechanical watch"
        primaryValue="£1,250.00"
        originalValue="£1,500.00"
        discountBadge="-17%"
        inset="none"
      />,
    );
    const text = collectText(renderer).join('');
    expect(text).toContain('£1,250.00');
    expect(text).toContain('£1,500.00');
    // The pair reads as one statement — the primitive joins the runs.
    expect(text).toContain('£1,250.00 £1,500.00');
    // The discount badge keeps its own containment: a badge is a status
    // surface, not a run of annotated text.
    expect(text).toContain('-17%');
    const strike = collectStyles(renderer).find((style) => style.textDecorationLine === 'line-through');
    expect(strike).toBeDefined();
    act(() => renderer.unmount());
  });

  it('renders the price alone when no discount is active', () => {
    const renderer = renderTree(
      <CommerceDetailIdentity title="Mechanical watch" primaryValue="£1,250.00" inset="none" />,
    );
    expect(collectText(renderer).join('')).toContain('£1,250.00');
    act(() => renderer.unmount());
  });
});