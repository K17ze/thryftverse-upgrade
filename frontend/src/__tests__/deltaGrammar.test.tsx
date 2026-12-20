/**
 * The delta grammar (wave 90, ROBINHOOD benchmark cluster).
 *
 * Three findings, one coherent fix, locked here:
 *
 *   1. `formatDelta` (utils/currency) — the sign grammar. Before it, three money
 *      lists hand-rolled the sign and disagreed: the wallet ledger signed with
 *      '+'/'−' (U+2212) off the minor-unit amount and drew "−£0.00" for a zero
 *      row; the portfolio position row signed with '+'/'-' (ASCII hyphen) and
 *      gave zero a '+'; the Co-Own card's premium row deferred to the locale's
 *      sign. The grammar: sign outside the digits, true minus, zero unsigned,
 *      magnitude owned by the renderer.
 *
 *   2. `resolveDeltaTone` / `resolveDeltaAccent` (theme/statusAccents) — the
 *      published direction-hue / state-hue boundary. Direction hue belongs to a
 *      value that MOVED (P&L, deltas, premium); state hue belongs to a thing that
 *      IS (status labels, settlement chips); static money wears neither; the
 *      buy/sell controls keep the order-book family's side grammar.
 *
 *   3. CoOwnPositionCard rendered its delta tone under three coexisting doctrines
 *      inside ONE card (P&L rows neutral, premium row direction-hued, buy/sell
 *      side-hued). The card's three delta sites now resolve through the one rule —
 *      locked below by rendering the card and reading the colours it actually
 *      draws, with a colour mock whose every value is its own palette key, so a
 *      colour in the tree can only have come from the mapping the resolver read.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('../theme/ThemeContext', () => ({
  // Every colour reads as its own palette key: a colour in the rendered tree can
  // only be the value the resolver looked up, never an accidental literal.
  useAppTheme: () => ({ colors: new Proxy({}, { get: (_t, key) => String(key) }) }),
}));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../components/ui/CoOwnNumericText', () => ({
  CoOwnNumericText: ({ value }: { value: number }) => React.createElement('Text', null, String(value)),
}));

import { CoOwnPositionCard } from '../components/coown/CoOwnPositionCard';
import { formatDelta } from '../utils/currency';
import {
  DELTA_TONE_ACCENTS,
  DELTA_TONE_KEYS,
  resolveDeltaAccent,
  resolveDeltaTone,
} from '../theme/statusAccents';
import type { ThemeColors } from '../theme/ThemeContext';

const MINUS = '−'; // U+2212, the true minus the grammar publishes

/** Host <Text> instances carry the string tag; React's types widen `type` to
 *  ElementType, so the comparison goes through one cast in one place (the
 *  liveSellerLotConfig idiom). */
function isHostText(node: TestRenderer.ReactTestInstance): boolean {
  return (node.type as unknown) === 'Text';
}

describe('formatDelta — the signed-delta grammar', () => {
  const gbp = (amount: number) => `£${Math.abs(amount).toFixed(2)}`;

  it('signs a gain with +, a loss with the true minus, and leaves zero unsigned', () => {
    expect(formatDelta(12.5, gbp)).toBe('+£12.50');
    expect(formatDelta(-8, gbp)).toBe(`${MINUS}£8.00`);
    expect(formatDelta(0, gbp)).toBe('£0.00');
  });

  it('never signs zero as a gain — "+£0.00" claims a gain of nothing', () => {
    // The portfolio row's hand-rolled ternary did exactly this (`>= 0` signed
    // zero positive); the grammar refuses it.
    expect(formatDelta(0, gbp)).not.toMatch(/^\+/);
  });

  it('hands the renderer the magnitude, so a sign-owning renderer cannot double the sign', () => {
    const seen: number[] = [];
    formatDelta(-42.125, (magnitude) => { seen.push(magnitude); return `£${magnitude.toFixed(2)}`; });
    expect(seen).toEqual([42.125]);
  });

  it('delegates precision, grouping and symbol placement to the renderer', () => {
    // The renderer owns the money string; formatDelta only signs it. A 1ZE
    // renderer and a fiat renderer produce the same sign shape around their own
    // conventions — that is the point of the grammar.
    const ize = (amount: number) => `${Math.abs(amount).toFixed(3)} 1ZE`;
    expect(formatDelta(2.5, ize)).toBe('+2.500 1ZE');
    expect(formatDelta(-2.5, ize)).toBe(`${MINUS}2.500 1ZE`);
  });

  it('reads a non-finite amount as the module\'s unknown-value mark', () => {
    expect(formatDelta(Number.NaN, gbp)).toBe('—');
    expect(formatDelta(Number.POSITIVE_INFINITY, gbp)).toBe('—');
  });

  it('accepts the sign glyphs as options, for a surface that states its own', () => {
    expect(formatDelta(-1, gbp, { negativeSign: '-' })).toBe('-£1.00');
    expect(formatDelta(1, gbp, { positiveSign: '' })).toBe('£1.00');
  });
});

describe('resolveDeltaTone — the published direction-hue rule', () => {
  it('maps a signed value to its tone: up above zero, down below, flat at zero', () => {
    expect(resolveDeltaTone(12.5)).toBe('up');
    expect(resolveDeltaTone(-0.01)).toBe('down');
    expect(resolveDeltaTone(0)).toBe('flat');
  });

  it('fails closed: a missing or non-finite value claims no direction', () => {
    expect(resolveDeltaTone(null)).toBe('flat');
    expect(resolveDeltaTone(undefined)).toBe('flat');
    expect(resolveDeltaTone(Number.NaN)).toBe('flat');
  });

  it('maps the tone to the palette through one closed mapping', () => {
    expect(DELTA_TONE_ACCENTS.up).toBe('coownUp');
    expect(DELTA_TONE_ACCENTS.down).toBe('coownDown');
    // A stated zero is information, not chrome — it wears the neutral secondary
    // ink, not textMuted.
    expect(DELTA_TONE_ACCENTS.flat).toBe('textSecondary');
    expect([...DELTA_TONE_KEYS].sort()).toEqual(['down', 'flat', 'up']);
    const colors = { coownUp: 'UP', coownDown: 'DOWN', textSecondary: 'FLAT' } as unknown as ThemeColors;
    expect(resolveDeltaAccent(colors, 'up')).toBe('UP');
    expect(resolveDeltaAccent(colors, 'down')).toBe('DOWN');
    expect(resolveDeltaAccent(colors, 'flat')).toBe('FLAT');
  });

  it('the tone is sign-derived, never magnitude-derived', () => {
    // One rule, one tone: a +P&L, a +premium and a +delta of any size are the
    // same fact; so are two losses of any size.
    expect(resolveDeltaTone(0.001)).toBe(resolveDeltaTone(1000));
    expect(resolveDeltaTone(0.001)).toBe('up');
    expect(resolveDeltaTone(-0.001)).toBe(resolveDeltaTone(-1000));
    expect(resolveDeltaTone(-0.001)).toBe('down');
  });
});

describe('CoOwnPositionCard — the three delta sites wear one tone', () => {
  const position = {
    title: 'Leather bag', unitsOwned: 5, totalUnits: 0, ownershipPct: 0,
    currentValueLabel: '50 1ZE', avgEntryLabel: '8 1ZE', status: 'open' as const, sellable: true,
  };

  function renderCard(props: Partial<React.ComponentProps<typeof CoOwnPositionCard>>) {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<CoOwnPositionCard {...position} positionId="asset-a" {...props} />); });
    // The P&L and premium rows live inside the breakdown disclosure.
    const disclosure = tree.root.findAll(
      (node) => node.props.accessibilityLabel === 'Show position breakdown for Leather bag',
    )[0];
    act(() => disclosure.props.onPress());
    return tree;
  }

  function colorOf(node: TestRenderer.ReactTestInstance): string | undefined {
    const style = node.props.style;
    const entries = Array.isArray(style) ? style : [style];
    for (const entry of entries) {
      if (entry && typeof entry === 'object' && 'color' in entry) {
        return (entry as { color: string }).color;
      }
    }
    return undefined;
  }

  function findTextByChild(tree: TestRenderer.ReactTestRenderer, child: string): TestRenderer.ReactTestInstance {
    const matches = tree.root.findAll(
      (node) => isHostText(node) && node.props.children === child,
    );
    expect(matches, `no <Text> renders "${child}"`).toHaveLength(1);
    return matches[0];
  }

  it('an unrealised gain wears the up hue on the row it belongs to', () => {
    const tree = renderCard({ unrealizedLabel: '+£12.50', unrealizedPnl: 12.5 });
    expect(colorOf(findTextByChild(tree, '+£12.50'))).toBe('coownUp');
    act(() => tree.unmount());
  });

  it('an unrealised loss wears the down hue — the row no longer renders neutral', () => {
    const tree = renderCard({ unrealizedLabel: `${MINUS}£8.00`, unrealizedPnl: -8 });
    expect(colorOf(findTextByChild(tree, `${MINUS}£8.00`))).toBe('coownDown');
    act(() => tree.unmount());
  });

  it('an exactly-zero P&L wears the neutral secondary ink, not a direction hue', () => {
    const tree = renderCard({ unrealizedLabel: '£0.00', unrealizedPnl: 0 });
    expect(colorOf(findTextByChild(tree, '£0.00'))).toBe('textSecondary');
    act(() => tree.unmount());
  });

  it('a realised delta resolves through the same rule as the unrealised one', () => {
    const tree = renderCard({ realizedLabel: `${MINUS}£2.00`, realizedPnl: -2 });
    expect(colorOf(findTextByChild(tree, `${MINUS}£2.00`))).toBe('coownDown');
    act(() => tree.unmount());
  });

  it('an absent number renders neutral — no direction is claimed for a value not stated', () => {
    // Label present, numeric tone source absent (an older caller): the row keeps
    // the neutral primary it always wore.
    const tree = renderCard({ unrealizedLabel: '—' });
    expect(colorOf(findTextByChild(tree, '—'))).toBe('textPrimary');
    act(() => tree.unmount());
  });

  it('the premium percentage and the P&L rows resolve through one resolver', () => {
    // The only percent string in the expanded card is the premium value; the
    // three delta sites must agree on the tone for the same sign.
    const tree = renderCard({
      unrealizedLabel: '+£12.50', unrealizedPnl: 12.5,
      navPerUnitLabel: '£1.00', premiumLastNavPct: 3.2,
    });
    const premium = tree.root.findAll(
      (node) => isHostText(node) && typeof node.props.children === 'string'
        && /^[+−-]?\d+(\.\d+)?%$/.test(node.props.children),
    );
    expect(premium, 'the premium percentage did not render').toHaveLength(1);
    expect(colorOf(premium[0])).toBe('coownUp');
    expect(colorOf(findTextByChild(tree, '+£12.50'))).toBe('coownUp');
    act(() => tree.unmount());

    const down = renderCard({
      unrealizedLabel: `${MINUS}£8.00`, unrealizedPnl: -8,
      navPerUnitLabel: '£1.00', premiumLastNavPct: -1.5,
    });
    const downPremium = down.root.findAll(
      (node) => isHostText(node) && typeof node.props.children === 'string'
        && /^[+−-]?\d+(\.\d+)?%$/.test(node.props.children),
    );
    expect(downPremium).toHaveLength(1);
    expect(colorOf(downPremium[0])).toBe('coownDown');
    expect(colorOf(findTextByChild(down, `${MINUS}£8.00`))).toBe('coownDown');
    act(() => down.unmount());
  });

  it('keeps the buy/sell controls on the order-book side grammar, not delta tone', () => {
    // The published rule names side hue as a separate lane: the trading controls
    // keep it, and a value never borrows it. The buy label wears the side hue
    // while the position is open — the control's own lane, untouched by the
    // delta rule the P&L rows and the premium row now share.
    const tree = renderCard({ status: 'open', sellable: true, onBuyMore: () => {}, onSell: () => {} });
    const buyLabel = tree.root.findAll(
      (node) => isHostText(node) && typeof node.props.children === 'string'
        && /Buy|Buy more/i.test(node.props.children),
    );
    expect(buyLabel.length).toBeGreaterThan(0);
    expect(colorOf(buyLabel[0])).toBe('coownUp');
    act(() => tree.unmount());
  });
});

describe('the migrated money lists read the shared grammar', () => {
  const source = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

  it('CoOwnPositionCard resolves its delta sites through the rule, not inline ternaries', () => {
    const text = source('components/coown/CoOwnPositionCard.tsx');
    expect(text).toContain('resolveDeltaTone');
    expect(text).toContain('resolveDeltaAccent');
    // The premium row's hand-rolled sign ternary is gone.
    expect(text).not.toMatch(/premiumLastNavPct\s*>\s*0\s*\?\s*colors\.coownUp/);
  });

  it('PortfolioPositionRow signs through formatDelta, not a hand-rolled ternary', () => {
    const text = source('components/portfolio/PortfolioPositionRow.tsx');
    expect(text).toContain('formatDelta');
    expect(text).not.toMatch(/\$\{formatFromFiat\(Math\.abs/);
  });

  it('LedgerRow signs through formatDelta, not a hand-rolled sign constant', () => {
    const text = source('components/wallet/LedgerRow.tsx');
    expect(text).toContain('formatDelta');
    expect(text).not.toMatch(/const sign = isPositive/);
  });
});

// ── Wave 94: the server-tone-hint ruling, locked ──
//
// The audit proposed backend money payloads carrying semantic tone hints
// (delta direction, pending/settled). Evaluated at source and ruled out —
// statusAccents.ts carries the ruling. These locks hold the two facts the
// ruling rests on: the payload contract carries data (signed amounts + the
// server's stated settlement state) and never a tone field, and every tone
// on the money surfaces is derived through the published rule from that data.
describe('server tone hints — the wave 94 ruling', () => {
  const source = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

  it('the ledger payload carries data, not tone — no second authority for a row colour', () => {
    const text = source('services/walletApi.ts');
    // The DTO the money lists render from: the server's stated settlement
    // state (the pending/settled fact itself — not a hint about it) and
    // signed amounts (the direction fact itself). No tone field to disagree.
    expect(text).toContain('settlementStatus');
    expect(text).not.toMatch(/toneHint|toneKey|deltaTone|amountTone/);
  });

  it('the summary trend derives its tone from the drawn values, not a payload field', () => {
    const text = source('components/portfolio/PortfolioSummaryCard.tsx');
    expect(text).toContain('resolveDeltaTone');
    expect(text).not.toMatch(/toneHint|serverTone/);
  });
});
