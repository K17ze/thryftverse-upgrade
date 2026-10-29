import React from 'react';
import { Path, Circle, Rect } from 'react-native-svg';
import { STROKE_WIDTH, STROKE_LINECAP, STROKE_LINEJOIN, DASH_LINECAP, CONTAINER_D, type GlyphRenderProps } from './glyphShared';

// ── Video / timeline editing ────────────────────────────────────────────
// Grammar: 24×24 viewBox, 2.0 stroke, round caps/joins. Container nouns use
// the shared 20×20 @2..22 r5 box; open glyphs span ≥18 on their major axis
// inside [1,23]. Selected = solid silhouette, interior meaning kept as
// evenodd knockouts.

export function TrimGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Scissors — the trim verb. Open: two ring handles + crossed blades.
  if (selected) {
    // Filled rings with handle holes knocked out; blades stay open strokes
    // so the tool's meaning survives the fill.
    return (
      <>
        <Path
          d="M5.5 14.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zm0 2.4a1.1 1.1 0 1 1 0 2.2 1.1 1.1 0 0 1 0-2.2z
             M5.5 2.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zm0 2.4a1.1 1.1 0 1 1 0 2.2 1.1 1.1 0 0 1 0-2.2z"
          fill="currentColor" fillRule="evenodd"
        />
        <Path d="M7.8 17 20 7M7.8 7 20 17" stroke="currentColor" strokeWidth={strokeWidth}
          strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      </>
    );
  }
  return (
    <>
      <Circle cx="5.5" cy="18" r="3.5" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
      <Circle cx="5.5" cy="6" r="3.5" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
      <Path d="M7.8 17 20 7M7.8 7 20 17" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
    </>
  );
}

export function SplitGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Two halves of one clip separated by a jagged splice.
  const left = 'M4 5h6l2 3.5-2 3.5 2 3.5-2 3.5H4V5z';
  const right = 'M20 5h-6l-2 3.5 2 3.5-2 3.5 2 3.5h6V5z';
  if (selected) {
    return <Path d={`${left} ${right}`} fill="currentColor" fillRule="evenodd" />;
  }
  return (
    <Path d={`${left} ${right}`} stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
  );
}

export function CropGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Two interlocking L brackets — the crop noun.
  if (selected) {
    // Same L's as solid shapes; the interlock is the whole meaning.
    return (
      <Path
        d="M6 2h3.2v12.8H21v3.2H6V2z M18 22h-3.2V9.2H3V6h15V22z"
        fill="currentColor"
      />
    );
  }
  return (
    <Path d="M7.5 2.2v13h13.5 M16.5 21.8V9H3" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
  );
}

export function RotateGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Circular arrow — 315° sweep opening top-left, arrowhead into the gap.
  if (selected) {
    return (
      <>
        <Path d="M6.2 8.5a8 8 0 1 1-1.8 7.6" stroke="currentColor" strokeWidth={strokeWidth}
          strokeLinecap={STROKE_LINECAP} fill="none" />
        <Path d="M2.2 6.5 6.9 3.5l1 5.7-5.7-2.7z" fill="currentColor" />
      </>
    );
  }
  return (
    <>
      <Path d="M6.2 8.5a8 8 0 1 1-1.8 7.6" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
      <Path d="M2.5 6.8 6.8 3.8l1 5.5" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
    </>
  );
}

export function CutoutGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Dashed selection boundary with an X — "mask out this region".
  if (selected) {
    // Solid tile, X knocked out as two thin crossed quads.
    return (
      <Path
        d={`${CONTAINER_D}
          M9.6 7.6 12 10l2.4-2.4 2 2-2.4 2.4 2.4 2.4-2 2-2.4-2.4-2.4 2.4-2-2 2.4-2.4-2.4-2.4z`}
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Rect x="2" y="2" width="20" height="20" rx="5" stroke="currentColor"
        strokeWidth={strokeWidth} strokeDasharray="3 3" strokeLinecap={DASH_LINECAP} fill="none" />
      <Path d="M9 9l6 6M15 9l-6 6" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function KeyframeGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // The animation diamond.
  if (selected) {
    return (
      <Path
        d="M12 2.5 21.5 12 12 21.5 2.5 12z M12 9 15 12 12 15 9 12z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <Path d="M12 2.5 21.5 12 12 21.5 2.5 12z" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
  );
}

export function SpeedCurveGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A speed ramp: slow, accelerating, then flat — over a baseline.
  if (selected) {
    return (
      <>
        <Path d="M4 17c7 0 7-9 16-9" stroke="currentColor" strokeWidth={strokeWidth}
          strokeLinecap={STROKE_LINECAP} fill="none" />
        <Path d="M4 21h16" stroke="currentColor" strokeWidth={strokeWidth}
          strokeLinecap={STROKE_LINECAP} fill="none" />
        <Circle cx="20" cy="8" r="2.4" fill="currentColor" />
      </>
    );
  }
  return (
    <>
      <Path d="M4 17c7 0 7-9 16-9" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
      <Path d="M4 21h16" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
      <Circle cx="20" cy="8" r="1.4" fill="currentColor" />
    </>
  );
}

export function WaveformGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Audio bars on a baseline.
  const bars = 'M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2';
  if (selected) {
    return (
      <Path
        d="M3 9h2v6H3z M7 6h2v12H7z M11 3h2v18h-2z M15 7h2v10h-2z M19 10h2v4h-2z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <Path d={bars} stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap={STROKE_LINECAP} fill="none" />
  );
}

export function ReverseGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Backwards-play double chevron triangle.
  const d = 'M20 5v14L10 12zM11 5v14l-9-7z';
  if (selected) {
    return <Path d="M20 5v14L10 12zM11 5v14l-9-7z" fill="currentColor" />;
  }
  return (
    <Path d={d} stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
  );
}

export function FreezeFrameGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Pause bars inside a frame edge — a still pulled from the timeline.
  if (selected) {
    return (
      <Path
        d="M3 8.5A4.5 4.5 0 0 1 7.5 4h9A4.5 4.5 0 0 1 21 8.5v7a4.5 4.5 0 0 1-4.5 4.5h-9A4.5 4.5 0 0 1 3 15.5v-7z
           M5.5 7v10h13V7H5.5z M9.5 9.5v5h-2v-5z M16.5 9.5v5h-2v-5z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Rect x="3" y="4" width="18" height="16" rx="4.5" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
      <Path d="M9.5 9v6M14.5 9v6" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function TimelineGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Three stacked tracks with clip insets — the multi-track timeline.
  if (selected) {
    // Solid strip with three track slots knocked out.
    return (
      <Path
        d={`${CONTAINER_D}
          M5 6.5h9a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1z
          M10 11.5h9a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1z
          M5 16.5h9a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1z`}
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d={CONTAINER_D} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Rect x="4.5" y="7" width="9" height="3" rx="1" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
      <Rect x="10.5" y="12" width="9" height="3" rx="1" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
      <Rect x="4.5" y="17" width="9" height="3" rx="1" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function TransitionGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Two overlapping frames dissolving into each other.
  if (selected) {
    return (
      <Path
        d="M3 6a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v3h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-3H5a2 2 0 0 1-2-2V6z
           M5 6v9h11v3h3v-7h-3V6H5z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Rect x="3" y="4" width="13" height="11" rx="2" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
      <Rect x="8" y="9" width="13" height="11" rx="2" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function FadeInGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Dashed ghost of the frame becoming solid — the fade-in direction.
  if (selected) {
    return (
      <>
        <Rect x="2" y="4" width="12" height="16" rx="2" stroke="currentColor"
          strokeWidth={strokeWidth} strokeDasharray="3 3" strokeLinecap={DASH_LINECAP} fill="none" />
        <Path d="M10 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H10V4z" fill="currentColor" />
      </>
    );
  }
  return (
    <>
      <Rect x="2" y="4" width="12" height="16" rx="2" stroke="currentColor"
        strokeWidth={strokeWidth} strokeDasharray="3 3" strokeLinecap={DASH_LINECAP} fill="none" />
      <Path d="M10 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H10V4z" stroke="currentColor"
        strokeWidth={strokeWidth} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
    </>
  );
}

export function FadeOutGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // The mirror of fade-in — the solid frame dissolving into dashes.
  if (selected) {
    return (
      <>
        <Path d="M2 6a2 2 0 0 1 2-2h10v16H4a2 2 0 0 1-2-2V6z" fill="currentColor" />
        <Rect x="10" y="4" width="12" height="16" rx="2" stroke="currentColor"
          strokeWidth={strokeWidth} strokeDasharray="3 3" strokeLinecap={DASH_LINECAP} fill="none" />
      </>
    );
  }
  return (
    <>
      <Path d="M2 6a2 2 0 0 1 2-2h10v16H4a2 2 0 0 1-2-2V6z" stroke="currentColor"
        strokeWidth={strokeWidth} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Rect x="10" y="4" width="12" height="16" rx="2" stroke="currentColor"
        strokeWidth={strokeWidth} strokeDasharray="3 3" strokeLinecap={DASH_LINECAP} fill="none" />
    </>
  );
}
