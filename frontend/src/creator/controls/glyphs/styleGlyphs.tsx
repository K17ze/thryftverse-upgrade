import React from 'react';
import { Path, Circle, Rect } from 'react-native-svg';
import { STROKE_WIDTH, STROKE_LINECAP, STROKE_LINEJOIN, DASH_LINECAP, CONTAINER_D, type GlyphRenderProps } from './glyphShared';

// ── Colour / style + adjust / enhance ───────────────────────────────────

export function GradientGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A tile half split — the two-tone gradient noun.
  if (selected) {
    return (
      <Path
        d={`${CONTAINER_D} M4 11h16v2H4z`}
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d={CONTAINER_D} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M5 14v3h14v-3H5z" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M8 17h8" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} strokeOpacity={0.4} fill="none" />
    </>
  );
}

export function EyedropperGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A real dropper: squeeze bulb top-right, angled tube, tip bottom-left.
  if (selected) {
    return (
      <Path
        d="M15.9 3a3.4 3.4 0 0 1 4.8 4.8l-1.1 1.1a3.4 3.4 0 0 1-4.8 0l-.8-.8a3.4 3.4 0 0 1 0-4.8l1.2-.3z
           M14.8 9.7 4.2 20.3l-.6.7c-.6.6-1.6.4-1.6-.4 0-.8.3-1.6.9-2.2l9.9-9.9z
           M4.6 17.5l1.9 1.9-1.2 1.2-1.9-1.9z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d="M15.9 3.5a3.2 3.2 0 0 1 4.5 4.5l-1 1a3.2 3.2 0 0 1-4.5 0l-.8-.8a3.2 3.2 0 0 1 0-4.5l1.2-.2z"
        stroke="currentColor" strokeWidth={strokeWidth} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M13.8 8.5 4.6 17.7c-.8.8-1.5 1.4-2.6 1.3L2 20.5c0-1.1.6-1.8 1.3-2.6l9.3-9.3"
        stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M4.6 17.5l1.9 1.9" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function OpacityGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A droplet half-toned — the alpha noun.
  if (selected) {
    return (
      <Path
        d="M12 2c3.6 4.2 7.5 8.6 7.5 12.4a7.5 7.5 0 1 1-15 0C4.5 10.6 8.4 6.2 12 2z
           M11 3.2h2v18.6h-2z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d="M12 2c3.6 4.2 7.5 8.6 7.5 12.4a7.5 7.5 0 1 1-15 0C4.5 10.6 8.4 6.2 12 2z"
        stroke="currentColor" strokeWidth={strokeWidth} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M12 21.5v-17" stroke="currentColor" strokeWidth={strokeWidth}
        strokeDasharray="2.5 2.5" strokeLinecap={DASH_LINECAP} fill="none" />
    </>
  );
}

export function StrokeGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Stroke weight — one heavy subject line between two light guides.
  if (selected) {
    return (
      <Path
        d="M3 10.4h18v3.2H3z M3 4.4h18v1.6H3z M3 18h18v1.6H3z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d="M3 12h18" stroke="currentColor" strokeWidth={strokeWidth * 1.75}
        strokeLinecap={STROKE_LINECAP} fill="none" />
      <Path d="M3 5.2h18M3 18.8h18" stroke="currentColor" strokeWidth={strokeWidth * 0.6}
        strokeDasharray="3 3" strokeLinecap={DASH_LINECAP} fill="none" />
    </>
  );
}

export function PaletteGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A paint palette — wells are the meaning, kept as knockouts in fill.
  const body = 'M12 2.5a9.5 9.5 0 1 0 .001 19.001A9.5 9.5 0 0 0 12 2.5z';
  const wells =
    'M8.2 6.6a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z M14.8 5.4a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z M6.8 12.4a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z M16.6 11a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z';
  if (selected) {
    return <Path d={`${body} ${wells}`} fill="currentColor" fillRule="evenodd" />;
  }
  return (
    <>
      <Path d={body} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Circle cx="8.2" cy="8.3" r="1.7" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
      <Circle cx="14.8" cy="7.1" r="1.7" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
      <Circle cx="6.8" cy="14.1" r="1.7" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
      <Circle cx="16.6" cy="12.7" r="1.7" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function ShadowGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A tile with its offset drop shadow behind it.
  if (selected) {
    return (
      <>
        <Rect x="6.5" y="6.5" width="14" height="14" rx="3" stroke="currentColor"
          strokeWidth={strokeWidth} fill="none" />
        <Path
          d="M6 2.5h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-8a3 3 0 0 1 3-3z"
          fill="currentColor"
        />
      </>
    );
  }
  return (
    <>
      <Rect x="6.5" y="6.5" width="14" height="14" rx="3" stroke="currentColor"
        strokeWidth={strokeWidth} strokeDasharray="2.5 2.5" strokeLinecap={DASH_LINECAP} fill="none" />
      <Rect x="3" y="3" width="14" height="14" rx="3" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function EnhanceGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A four-point sparkle plus a small companion — the auto-enhance noun.
  const star = (cx: number, cy: number, r: number) =>
    `M${cx} ${cy - r}c.6 2.6 2.4 4.4 5 5-2.6.6-4.4 2.4-5 5-.6-2.6-2.4-4.4-5-5 2.6-.6 4.4-2.4 5-5z`;
  const main = 'M10 3c.8 3.4 3.2 5.8 6.6 6.6-3.4.8-5.8 3.2-6.6 6.6-.8-3.4-3.2-5.8-6.6-6.6C6.8 8.8 9.2 6.4 10 3z';
  const small = 'M17.5 14.5c.45 1.95 1.8 3.3 3.75 3.75-1.95.45-3.3 1.8-3.75 3.75-.45-1.95-1.8-3.3-3.75-3.75 1.95-.45 3.3-1.8 3.75-3.75z';
  if (selected) {
    return <Path d={`${main} ${small}`} fill="currentColor" fillRule="evenodd" />;
  }
  return (
    <Path d={`${main} ${small}`} stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinejoin={STROKE_LINEJOIN} fill="none" />
  );
}

export function AdjustGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Two slider tracks inside the shared container — the adjust noun.
  if (selected) {
    return (
      <Path
        d={`${CONTAINER_D}
          M5 8h9.4v2H5z M17.6 8H19v2h-1.4z M14.4 6.6h3.2v4.8h-3.2z
          M5 14h1.4v2H5z M9.6 14H19v2H9.6z M6.4 12.6h3.2v4.8H6.4z`}
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d={CONTAINER_D} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M5 9h9M17.5 9H19M5 15h1.5M10 15h9" stroke="currentColor"
        strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} fill="none" />
      <Circle cx="15.5" cy="9" r="1.9" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
      <Circle cx="8" cy="15" r="1.9" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function FilterGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A colour-filter cone — three overlapping circles' union.
  const c1 = 'M8.5 5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z';
  const c2 = 'M15.5 5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z';
  const c3 = 'M12 9.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z';
  if (selected) {
    return <Path d={`${c1} ${c2} ${c3}`} fill="currentColor" fillRule="evenodd" />;
  }
  return (
    <>
      <Circle cx="8.5" cy="10.5" r="5.5" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
      <Circle cx="15.5" cy="10.5" r="5.5" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
      <Circle cx="12" cy="15" r="5.5" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
    </>
  );
}
