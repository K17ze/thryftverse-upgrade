import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222222' }) }),
}));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../components/ui/CoOwnNumericText', () => ({
  CoOwnNumericText: ({ value }: { value: number }) => React.createElement('Text', null, String(value)),
}));
// The Skia canvas the real Sparkline draws on does not load in the node test
// surface (the chart suites mock the module the same way); the stub surfaces
// the values and colour the card hands it, which is what these locks read.
vi.mock('../components/charts/Sparkline', () => ({
  Sparkline: (props: { values: number[]; color?: string }) =>
    React.createElement('SparklineStub', { values: props.values, color: props.color }),
}));
import { CoOwnPositionCard } from '../components/coown/CoOwnPositionCard';
import { CoOwnPortfolioPerformanceChart } from '../components/coown/CoOwnPortfolioPerformanceChart';
import { PortfolioSummaryCard } from '../components/portfolio/PortfolioSummaryCard';

function render(element: React.ReactElement) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(element); });
  return tree;
}
function content(tree: TestRenderer.ReactTestRenderer) {
  const flatten = (node: TestRenderer.ReactTestInstance | string): string =>
    typeof node === 'string' ? node : node.children.map(flatten).join('');
  return flatten(tree.root);
}
const position = {
  title: 'Leather bag', unitsOwned: 5, totalUnits: 0, ownershipPct: 0,
  currentValueLabel: '50 1ZE', avgEntryLabel: '8 1ZE', status: 'open' as const, sellable: true,
};
const summary = { totalValueGbp: 50, totalUnits: 5, totalUnrealizedGbp: 10, totalRealizedGbp: 0, positionCount: 1 };

/** Stands in for the money renderer the screen binds to the stored currency. The
 *  symbol prefix is what the money module produces for a currency, and it is the
 *  point: a money value arrives pre-labelled, so the surface cannot relabel it. */
const formatAmount = (amount: number) =>
  `${amount < 0 ? '-' : ''}£${Math.abs(amount).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

describe('portfolio presentation', () => {
  it('omits unknown ownership ratios and keeps the per-unit entry label explicit', () => {
    const tree = render(<CoOwnPositionCard {...position} positionId="asset-a" />);
    expect(content(tree)).toContain('5 units');
    expect(content(tree)).not.toContain('of 0');
    expect(content(tree)).not.toContain('0%');
    const disclosure = tree.root.findAll(node => node.props.accessibilityLabel === 'Show position breakdown for Leather bag')[0];
    act(() => disclosure.props.onPress());
    expect(content(tree)).toContain('Average entry / unit');
    expect(content(tree)).toContain('8 1ZE');
    act(() => tree.unmount());
  });
  it('closes a recycled position disclosure when the asset changes despite identical titles', () => {
    const tree = render(<CoOwnPositionCard {...position} positionId="asset-a" />);
    act(() => tree.root.findAll(node => node.props.accessibilityLabel === 'Show position breakdown for Leather bag')[0].props.onPress());
    act(() => tree.update(<CoOwnPositionCard {...position} positionId="asset-b" />));
    expect(content(tree)).not.toContain('Average entry / unit');
    act(() => tree.unmount());
  });
  it('renders a measured zero daily change without inventing a missing percentage', () => {
    const tree = render(
      <PortfolioSummaryCard summary={{ ...summary, todayChangeGbp: 0 }} formatAmount={formatAmount} currencyNote={null} />,
    );
    expect(content(tree)).toContain('Today');
    expect(content(tree)).not.toContain('%');
    act(() => tree.unmount());
  });
  it('omits daily return when unavailable, even if a percentage exists', () => {
    const tree = render(
      <PortfolioSummaryCard summary={{ ...summary, todayChangePct: 2 }} formatAmount={formatAmount} currencyNote={null} />,
    );
    expect(content(tree)).not.toContain('Today');
    expect(content(tree)).not.toContain('2.00%');
    act(() => tree.unmount());
  });
});

describe('portfolio money names the currency it is drawn in', () => {
  it('draws the portfolio total as money, never as an unlabelled figure wearing another unit', () => {
    const tree = render(
      <PortfolioSummaryCard summary={summary} formatAmount={formatAmount} currencyNote={null} />,
    );
    expect(content(tree)).toContain('£50.00');
    // The total is GBP-stored money. A 1ZE label on it is a claim the data does
    // not support: 1ZE is USD-anchored at par.
    expect(content(tree)).not.toContain('1ZE');
    act(() => tree.unmount());
  });

  it('signs a negative daily change instead of drawing it as a positive amount', () => {
    const tree = render(
      <PortfolioSummaryCard
        summary={{ ...summary, todayChangeGbp: -12.5 }}
        formatAmount={formatAmount}
        currencyNote={null}
      />,
    );
    expect(content(tree)).toContain('-£12.50');
    act(() => tree.unmount());
  });

  it('states the currency the values are held in only when the reader is looking at converted amounts', () => {
    const converted = render(
      <PortfolioSummaryCard
        summary={summary}
        formatAmount={formatAmount}
        currencyNote="Values here are held in GBP and converted to USD for display."
      />,
    );
    expect(content(converted)).toContain('held in GBP and converted to USD');

    const native = render(
      <PortfolioSummaryCard summary={summary} formatAmount={formatAmount} currencyNote={null} />,
    );
    expect(content(native)).not.toContain('held in GBP');
    act(() => converted.unmount());
    act(() => native.unmount());
  });

  it('lets the currency qualifier reflow at large text sizes instead of clamping it', () => {
    const note = 'Values here are held in GBP and converted to 1ZE units and USD for display.';
    const tree = render(
      <PortfolioSummaryCard summary={summary} formatAmount={formatAmount} currencyNote={note} />,
    );
    const [node] = tree.root.findAll((n) => n.props.children === note);
    expect(node).toBeDefined();
    expect(node.props.numberOfLines).toBeUndefined();
    expect(node.props.ellipsizeMode).toBeUndefined();
    act(() => tree.unmount());
  });

  it('names the same currency in the cost-vs-value bars as in the numbers beside them', () => {
    const tree = render(
      <CoOwnPortfolioPerformanceChart
        positions={[{ title: 'Leather bag' } as never]}
        totalValueGbp={1200}
        totalCostBasisGbp={900}
        totalRealizedGbp={-25}
        formatAmount={formatAmount}
      />,
    );
    const drawn = content(tree);
    expect(drawn).toContain('£1,200.00');
    expect(drawn).toContain('£900.00');
    expect(drawn).toContain('-£25.00');
    expect(drawn).not.toContain('1ZE');
    act(() => tree.unmount());
  });

  it('speaks the cost-vs-value summary using the exact amounts it draws', () => {
    const tree = render(
      <CoOwnPortfolioPerformanceChart
        positions={[{ title: 'Leather bag' } as never]}
        totalValueGbp={1200}
        totalCostBasisGbp={900}
        totalRealizedGbp={-25}
        formatAmount={formatAmount}
      />,
    );
    const spoken = tree.root.findAll((n) => typeof n.props.accessibilityLabel === 'string'
      && n.props.accessibilityLabel.startsWith('Cost basis'))[0].props.accessibilityLabel as string;
    const drawn = content(tree);
    // Every amount the chart draws is the amount it names in its summary — a
    // screen-reader user is told the same numbers, in the same currency.
    for (const amount of ['£900.00', '£1,200.00', '-£25.00']) {
      expect(spoken).toContain(amount);
      expect(drawn).toContain(amount);
    }
    expect(drawn).toContain('£300.00');
    expect(spoken).toContain('33.3 percent');
    act(() => tree.unmount());
  });

  it('marks the rate on the row as the rate it is, and says the same figure aloud', () => {
    const tree = render(
      <CoOwnPortfolioPerformanceChart
        positions={[{ title: 'Leather bag' } as never]}
        totalValueGbp={1200}
        totalCostBasisGbp={900}
        totalRealizedGbp={-25}
        formatAmount={formatAmount}
      />,
    );
    const drawn = content(tree);
    // 300 over a 900 basis is a third of the money. The row must read as a
    // rate: the reader's own percent marker, not the word "pct", not a currency
    // label, and not the bare number the earlier call site produced.
    expect(drawn).toMatch(/33\.3\s?%/);
    expect(drawn).not.toContain('33.3 pct');
    expect(drawn).not.toMatch(/33\.3\s?(1ZE|GBP)/);
    const spoken = tree.root.findAll((n) => typeof n.props.accessibilityLabel === 'string'
      && n.props.accessibilityLabel.startsWith('Cost basis'))[0].props.accessibilityLabel as string;
    // Same digits, same precision, unit as a word, direction as a word - because
    // the colour that carries direction for a sighted reader is not available here.
    expect(spoken).toContain('unrealised up 33.3 percent');
    act(() => tree.unmount());
  });
});

describe('the summary trend — the real series or nothing (wave 94)', () => {
  it('draws the sparkline from exactly the values it was handed', () => {
    const tree = render(
      <PortfolioSummaryCard
        summary={summary}
        formatAmount={formatAmount}
        currencyNote={null}
        trendValues={[100, 110, 105]}
      />,
    );
    // Host-type comparison goes through one cast — the liveSellerLotConfig
    // idiom ElementType widens the comparison otherwise.
    const sparks = tree.root.findAll((n) => (n.type as unknown) === 'SparklineStub');
    expect(sparks).toHaveLength(1);
    // The card draws the series it was given — the derivation upstream is
    // the only source of these values (null marks skipped, never £0).
    expect(sparks[0].props.values).toEqual([100, 110, 105]);
    // A resolved colour travels with the line — which colour the rule picks
    // is locked where the rule lives (deltaGrammar / statusAccents).
    expect(typeof sparks[0].props.color).toBe('string');
    act(() => { tree.unmount(); });
  });

  it('names the trend for a screen reader from the published vocabulary', () => {
    const tree = render(
      <PortfolioSummaryCard
        summary={summary}
        formatAmount={formatAmount}
        currencyNote={null}
        trendValues={[120, 100]}
      />,
    );
    // Host nodes only: react-test-renderer surfaces the composite component
    // instance beside its host element, and both carry the role.
    const labeled = tree.root.findAll(
      (n) => typeof n.type === 'string' && n.props.accessibilityRole === 'image',
    );
    expect(labeled).toHaveLength(1);
    const label = String(labeled[0].props.accessibilityLabel);
    // The spoken trend names the direction the drawn move states — a down
    // move is said "down", composed from the family's direction vocabulary.
    expect(label).toContain('Portfolio value trend');
    expect(label).toContain('down');
    act(() => { tree.unmount(); });
  });

  it('renders nothing when the data cannot honestly draw a trend', () => {
    const tree = render(
      <PortfolioSummaryCard
        summary={summary}
        formatAmount={formatAmount}
        currencyNote={null}
        trendValues={null}
      />,
    );
    expect(tree.root.findAll((n) => (n.type as unknown) === 'SparklineStub')).toHaveLength(0);
    expect(
      tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'image'),
    ).toHaveLength(0);
    act(() => { tree.unmount(); });
  });
});
