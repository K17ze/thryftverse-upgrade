import React from 'react';
import { Path, Rect } from 'react-native-svg';
import { STROKE_WIDTH, STROKE_LINECAP, STROKE_LINEJOIN, CONTAINER_D, type GlyphRenderProps } from './glyphShared';

// ── Text tools and alignment ────────────────────────────────────────────

export function TextGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A bold "Aa" built from strokes — reads at 24 px.
  const cap = 'M4 19.5 8 5l4 14.5M5.5 15h5';
  const low = 'M17.2 12.6a3.3 3.4 0 1 0 0 6.8 3.3 3.4 0 0 0 0-6.8zM20.5 12.8v6.7';
  if (selected) {
    return (
      <Path
        d="M7 3.5 12.6 20h-2.7l-1-3.6H5.1l-1 3.6H1.4L7 3.5zM6.1 14.2h2.8l-1.4-5z
           M16.9 11.4a4.4 4.6 0 1 0 0 9.2c1.2 0 2.2-.5 2.9-1.2v1h2.4v-8.7h-2.4v1c-.7-.8-1.7-1.3-2.9-1.3z
           M17.1 13.6a2.2 2.4 0 1 0 0 4.8 2.2 2.4 0 0 0 0-4.8z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d={cap} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d={low} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
    </>
  );
}

export function TextBackgroundGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // The container tile with a text line inside — text over a background.
  if (selected) {
    return (
      <Path
        d={`${CONTAINER_D} M5.5 9.5h13v2H5.5z M5.5 13.5h9v2h-9z`}
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d={CONTAINER_D} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M6.5 10.5h11M6.5 14.5h7" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function CaptionGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A speech-bubble band with caption lines — the caption noun.
  if (selected) {
    return (
      <Path
        d="M2 6a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-5l-4 4.2V17H5a3 3 0 0 1-3-3V6z
           M6 8.4h12v2H6z M6 12.4h8v2H6z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d="M2 6a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-5l-4 4.2V17H5a3 3 0 0 1-3-3V6z"
        stroke="currentColor" strokeWidth={strokeWidth} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M6.5 9.3h11M6.5 13.3h7" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function AlignLeftGlyph({ strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  return (
    <Path d="M4 4.5h16M4 9.5h10M4 14.5h16M4 19.5h10"
      stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} fill="none" />
  );
}

export function AlignCenterGlyph({ strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  return (
    <Path d="M4 4.5h16M7 9.5h10M4 14.5h16M7 19.5h10"
      stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} fill="none" />
  );
}

export function AlignRightGlyph({ strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  return (
    <Path d="M4 4.5h16M10 9.5h10M4 14.5h16M10 19.5h10"
      stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} fill="none" />
  );
}

export function BoldGlyph({ strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A "B" — vertical stem, two lobes.
  return (
    <Path d="M7 3h6a4.5 4.5 0 0 1 0 9H7zM7 12h7a4.5 4.5 0 0 1 0 9H7zM7 3v18"
      stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
      strokeLinejoin={STROKE_LINEJOIN} fill="none" />
  );
}

export function ItalicGlyph({ strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A slanted "I" — top bar, slanted stem, bottom bar.
  return (
    <Path d="M9 3.5h8M14.5 3.5 9.5 20.5M7 20.5h8"
      stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
      strokeLinejoin={STROKE_LINEJOIN} fill="none" />
  );
}

export function UnderlineGlyph({ strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A "U" with a baseline.
  return (
    <Path d="M7 3v8a5 5 0 0 0 10 0V3M5 21h14"
      stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
      strokeLinejoin={STROKE_LINEJOIN} fill="none" />
  );
}

export function FontGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A serif "A" — the font noun, distinct from Text's "Aa".
  if (selected) {
    return (
      <Path
        d="M12 2.5 21 21.5h-3l-1.6-4.6H7.6L6 21.5H3L12 2.5zM8.7 14.1h6.6l-3.3-9z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <Path d="M12 2.5 21 21.5M3 21.5 12 2.5M7.6 16h8.8"
      stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
      strokeLinejoin={STROKE_LINEJOIN} fill="none" />
  );
}
