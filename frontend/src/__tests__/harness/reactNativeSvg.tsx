import React from 'react';

/**
 * Test harness surface for `react-native-svg`.
 *
 * `react-native-svg` is a native drawing library: it cannot be loaded in Node
 * at all, and every module that imports it - including the house glyph set that
 * AppIcon falls back to - fails to collect in a test run because of it.
 *
 * Each SVG element here renders as a host element of the same name and forwards
 * its attributes, so a test can assert the geometry and accessibility the app
 * asked for: which path data, which transform, which fill, which label. What it
 * does not do is rasterise anything. No claim about how a glyph is painted,
 * anti-aliased or clipped is made by this surface; that is the device's answer.
 */

const svgElement = (name: string) => {
  const Element = React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
    React.createElement(name, { ref, ...props }),
  );
  Element.displayName = name;
  return Element;
};

export const Svg = svgElement('Svg');
export const G = svgElement('G');
export const Path = svgElement('Path');
export const Rect = svgElement('Rect');
export const Circle = svgElement('Circle');
export const Ellipse = svgElement('Ellipse');
export const Line = svgElement('Line');
export const Polygon = svgElement('Polygon');
export const Polyline = svgElement('Polyline');
export const SvgText = svgElement('Text');
export const TSpan = svgElement('TSpan');
export const TextPath = svgElement('TextPath');
export const Defs = svgElement('Defs');
export const ClipPath = svgElement('ClipPath');
export const Mask = svgElement('Mask');
export const LinearGradient = svgElement('LinearGradient');
export const RadialGradient = svgElement('RadialGradient');
export const Stop = svgElement('Stop');
export const Pattern = svgElement('Pattern');
export const Use = svgElement('Use');
export const SvgImage = svgElement('Image');
export const ForeignObject = svgElement('ForeignObject');
export const Symbol = svgElement('Symbol');
export const SvgUri = svgElement('SvgUri');
export const SvgXml = svgElement('SvgXml');
export const SvgCss = svgElement('SvgCss');

// react-native-svg exports Text as `Text` and Image as `Image`; the reserved
// names above are exported under non-colliding aliases as well so app code that
// imports the aliased form keeps working.
export { SvgText as Text, SvgImage as Image };

export const rect = (...args: unknown[]) => ({ kind: 'rect', args });
export const pointsAsPath = (...args: unknown[]) => ({ kind: 'path', args });
export const rectClipPath = (...args: unknown[]) => ({ kind: 'clipPath', args });
export const svgl = () => ({ kind: 'svg' });

export const preserveAspectRatio = {
  xMinYMin: 'xMinYMin meet',
  xMidYMid: 'xMidYMid meet',
  xMaxYMax: 'xMaxYMax meet',
};

export default Svg;
