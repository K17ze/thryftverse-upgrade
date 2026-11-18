/**
 * Chart-type marks — the line / candlestick / area glyphs a chart-type switcher draws.
 *
 * These used to be three local components inside `components/coown/CoOwnCandleChart.tsx`:
 * a 16-unit viewBox, line weights of 1.6 and 1.2 typed straight into a feature file, and
 * the whole co-own feature importing `react-native-svg` for nothing else. That geometry
 * was invisible to `__tests__/glyphGeometryContract.test.ts`, which holds every glyph
 * layer to a declared grid and a declared stroke set — the contract used to find glyph
 * *files*, and this geometry was not in a glyph file. It is the same defect the
 * module-shape measurements found elsewhere in this campaign: an app-facing primitive
 * living inside one feature, with its own private grammar.
 *
 * The marks are not house nouns. `line`, `candlestick` and `area` are drawn by every
 * trading surface in the world (Coinbase Advanced, Binance, TradingView mobile), and the
 * house layer is reserved for nouns only this product has — see
 * `components/common/HouseGlyphs.tsx`. What they are is *chart furniture*, and the shared
 * chart layer is their owner.
 *
 * Geometry: 24-unit grid, like every glyph layer in this app. The drawings came from a
 * 16-unit grid, so every coordinate is scaled ×1.5 and every stroke weight with it —
 * 1.6 → 2.4, 1.2 → 1.8. At the 16pt render size these use, a 24-unit viewBox is
 * scaled by 16/24 = 0.667, so 2.4 grid units paints at 1.6 device pixels and 1.8 at
 * 1.2: the rendered marks are unchanged. The grid moved, the pixels did not.
 *
 * Stroke: this layer declares its own set (2.4 base, 1.8 for a candle wick), which the
 * glyph contract requires rather than forbids — a glyph layer must say what weights it
 * draws with. These are deliberately lighter than the house 2.0: a house noun is read
 * at 20–24pt as the subject of a row, while a chart-type mark is read at 16pt inside a
 * segmented control next to two siblings, and a heavier line at that size makes the
 * three controls look like three filled blocks rather than three diagram types.
 */
import React from 'react';
import Svg, { Path, Circle, Line, Rect } from 'react-native-svg';
import type { ChartType } from './types';

const GRID = 24;
/** Base line weight for a chart-type mark on the 24 grid. See the note above. */
const STROKE = 2.4;
/** The wick of a candle: the same drawing one step lighter, so a body and a wick read
 *  as one object rather than two. */
const WICK_STROKE = 1.8;
/** The 16pt render size these marks were drawn for; kept as the default so existing
 *  call sites render exactly as before. */
export const CHART_TYPE_GLYPH_SIZE = 16;

export interface ChartTypeGlyphProps {
  type: ChartType;
  /** Stroke colour for a line-based mark, fill colour for a filled one. */
  color: string;
  /** Edge length in points. */
  size?: number;
  /**
   * The switcher owns the label; the mark shows which diagram type a tab selects.
   * Declaring that here is what the icon grammar asks for — hiding is already the
   * default posture on every glyph layer, so this states intent rather than performing it.
   */
  decorative?: boolean;
  testID?: string;
}

/** Line-chart mark — a rising polyline with a terminal point. */
function LineChartGlyph({ color }: { color: string }) {
  return (
    <>
      <Path
        d="M3.75 17.25 L9 11.25 L14.25 14.25 L19.5 6"
        stroke={color}
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <Circle cx={19.5} cy={6} r={2.25} fill={color} />
    </>
  );
}

/** Candlestick mark — two OHLC pairs (wick + body), the trading primitive. */
function CandlestickGlyph({ color }: { color: string }) {
  return (
    <>
      <Line x1={7.5} y1={3} x2={7.5} y2={21} stroke={color} strokeWidth={WICK_STROKE} strokeLinecap="round" />
      <Rect x={5.4} y={6.9} width={4.2} height={7.5} rx={0.75} fill={color} />
      <Line x1={16.5} y1={4.5} x2={16.5} y2={20.25} stroke={color} strokeWidth={WICK_STROKE} strokeLinecap="round" />
      <Rect x={14.4} y={9.75} width={4.2} height={6} rx={0.75} fill={color} />
    </>
  );
}

/** Area-chart mark — the line path filled down to the baseline. */
function AreaChartGlyph({ color }: { color: string }) {
  return (
    <>
      <Path d="M3 18 L9 11.25 L14.25 14.25 L20.25 6.75 L20.25 21 L3 21 Z" fill={color} opacity={0.28} />
      <Path
        d="M3 18 L9 11.25 L14.25 14.25 L20.25 6.75"
        stroke={color}
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </>
  );
}

const DRAWINGS: Record<ChartType, (color: string) => React.ReactNode> = {
  line: (color) => <LineChartGlyph color={color} />,
  candle: (color) => <CandlestickGlyph color={color} />,
  area: (color) => <AreaChartGlyph color={color} />,
};

/**
 * One mark for one chart type. A switcher iterates the chart layer's own type list
 * (`ChartType`) and gets the matching drawing — the vocabulary and its pictures live in
 * the same place, so a fourth chart type cannot be added to a screen without being added
 * here.
 */
export function ChartTypeGlyph({
  type,
  color,
  size = CHART_TYPE_GLYPH_SIZE,
  decorative = true,
  testID,
}: ChartTypeGlyphProps) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox={`0 0 ${GRID} ${GRID}`}
      accessibilityElementsHidden
      importantForAccessibility={decorative ? 'no-hide-descendants' : 'auto'}
      testID={testID}
    >
      {DRAWINGS[type](color)}
    </Svg>
  );
}
