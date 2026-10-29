import React from 'react';
import { Path, Circle, Rect } from 'react-native-svg';
import { STROKE_WIDTH, STROKE_LINECAP, STROKE_LINEJOIN, CONTAINER_D, type GlyphRenderProps } from './glyphShared';

// ── Layers, z-order, composition ────────────────────────────────────────

export function LayersGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Three stacked diamonds — the layer stack.
  if (selected) {
    return (
      <Path
        d="M12 2.5 21.5 7.5 12 12.5 2.5 7.5z
           M2.5 12.5 12 17.5l9.5-5-2-1.2L12 15.7l-7.5-4.4z
           M2.5 17.5 12 22.5l9.5-5-2-1.2L12 20.7l-7.5-4.4z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <Path d="M12 2.5 21.5 7.5 12 12.5 2.5 7.5zM4.6 11 2.6 13 12 18l9.4-5-2-1.5M4.6 15.5 2.6 17.5 12 22l9.4-5-2-1.5"
      stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
      strokeLinejoin={STROKE_LINEJOIN} fill="none" />
  );
}

export function ArrangeGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A small layer being lifted above a base card — the arrange verb.
  if (selected) {
    return (
      <>
        <Rect x="11" y="2" width="11" height="11" rx="2.5" stroke="currentColor"
          strokeWidth={strokeWidth} fill="none" />
        <Path d="M2 13a2.5 2.5 0 0 1 2.5-2.5h6A2.5 2.5 0 0 1 13 13v6.5a2.5 2.5 0 0 1-2.5 2.5h-6A2.5 2.5 0 0 1 2 19.5V13z"
          fill="currentColor" />
      </>
    );
  }
  return (
    <>
      <Rect x="11" y="2" width="11" height="11" rx="2.5" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
      <Rect x="2" y="11" width="11" height="11" rx="2.5" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function BringForwardGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A card rising — arrow up out of a stack.
  if (selected) {
    return (
      <Path
        d="M12 2 18.5 8h-4v6h-5V8h-4z M4 17h16v5H4v-5z M6 18v2h12v-2H6z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d="M12 2 18.5 8h-4v6h-5V8h-4z" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M4 17.5h16M4 21.5h16" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function BringBackGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A card sinking — arrow down into a stack.
  if (selected) {
    return (
      <Path
        d="M12 22 5.5 16h4V10h5v6h4z M4 2h16v5H4V2z M6 3v2h12V3H6z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d="M12 22 5.5 16h4v-6h5v6h4z" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M4 2.5h16M4 6.5h16" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function SafeZoneGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // The dashed safe-area inset inside the full frame.
  if (selected) {
    return (
      <Path
        d={`${CONTAINER_D} M5.5 5.5h13v13h-13z M7.5 7.5v9h9v-9z`}
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d={CONTAINER_D} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Rect x="6.5" y="6.5" width="11" height="11" stroke="currentColor"
        strokeWidth={strokeWidth} strokeDasharray="2.5 2.5" strokeLinecap="butt" fill="none" />
    </>
  );
}

export function ProductTagGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A price tag — the listing/product noun. Hole is the meaning.
  const tagD = 'M13.4 3.5H20a1.5 1.5 0 0 1 1.5 1.5v6.6a2.5 2.5 0 0 1-.73 1.77L11 21.14a2.5 2.5 0 0 1-3.54 0L2.86 16.54a2.5 2.5 0 0 1 0-3.54l8.77-8.77a2.5 2.5 0 0 1 1.77-.73z';
  if (selected) {
    return (
      <Path
        d={`${tagD} M16.5 6a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8z`}
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d={tagD} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Circle cx="16.5" cy="7.9" r="1.6" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function LinkGlyph({ strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A chain link — two rounded capsule halves at 45°.
  return (
    <Path
      d="M10.2 13.8a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.7 1.7
         M13.8 10.2a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.7-1.7"
      stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
      strokeLinejoin={STROKE_LINEJOIN} fill="none"
    />
  );
}

export function TimerGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A clock — hands are the meaning, so the fill keeps them knocked out.
  if (selected) {
    return (
      <Path
        d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z
           M13 12.9V6.5h-2v5.6l4.3 4.3 1.4-1.4z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
      <Path d="M12 6.5V12l4 4" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
    </>
  );
}

export function HashtagGlyph({ strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  return (
    <Path
      d="M9.5 3 7 21M17 3l-2.5 18M4 8.5h17M3 15.5h17"
      stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} fill="none"
    />
  );
}

export function MultiSelectGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Two tiles with a selection check — the multi-select noun.
  if (selected) {
    return (
      <>
        <Rect x="3" y="3" width="13" height="13" rx="2" stroke="currentColor"
          strokeWidth={strokeWidth} fill="none" />
        <Path d="M8 10a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9z"
          fill="currentColor" />
      </>
    );
  }
  return (
    <>
      <Rect x="3" y="3" width="13" height="13" rx="2" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
      <Rect x="8" y="8" width="13" height="13" rx="2" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

// ── Multi-edit alignment & distribution ─────────────────────────────────

export function AlignHCenterGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Align to horizontal centre — a vertical spine with tiles centred on it.
  if (selected) {
    return (
      <>
        <Path d="M5.5 5h13v4h-13zM8 15h8v4H8z" fill="currentColor" />
        <Path d="M12 2v20" stroke="currentColor" strokeWidth={strokeWidth}
          strokeLinecap={STROKE_LINECAP} fill="none" />
      </>
    );
  }
  return (
    <>
      <Path d="M12 2v20" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
      <Rect x="5.5" y="5" width="13" height="4" rx="1.5" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
      <Rect x="8" y="15" width="8" height="4" rx="1.5" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function AlignVCenterGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Align to vertical centre — a horizontal spine with tiles centred on it.
  if (selected) {
    return (
      <>
        <Path d="M5 5.5h4v13H5z M15 8h4v8h-4z" fill="currentColor" />
        <Path d="M2 12h20" stroke="currentColor" strokeWidth={strokeWidth}
          strokeLinecap={STROKE_LINECAP} fill="none" />
      </>
    );
  }
  return (
    <>
      <Path d="M2 12h20" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
      <Rect x="5" y="5.5" width="4" height="13" rx="1.5" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
      <Rect x="15" y="8" width="4" height="8" rx="1.5" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function DistributeHGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Space evenly across — three bars, equal gaps.
  if (selected) {
    return (
      <Path
        d="M3 4h3.4v16H3z M10.3 4h3.4v16h-3.4z M17.6 4H21v16h-3.4z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Rect x="3" y="4" width="3.4" height="16" rx="1.2" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
      <Rect x="10.3" y="4" width="3.4" height="16" rx="1.2" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
      <Rect x="17.6" y="4" width="3.4" height="16" rx="1.2" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function DistributeVGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Space evenly down — three bars, equal gaps.
  if (selected) {
    return (
      <Path
        d="M4 3h16v3.4H4z M4 10.3h16v3.4H4z M4 17.6h16V21H4z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d="M4 4.7h16M4 12h16M4 19.3h16" stroke="currentColor"
        strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

// ── Object verbs ────────────────────────────────────────────────────────

export function DuplicateGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Two overlapping rounded squares — the duplicate noun.
  if (selected) {
    return (
      <Path
        d="M8.5 1.5H20a2 2 0 0 1 2 2V15h-3v-9.5a1.5 1.5 0 0 0-1.5-1.5H8.5V1.5z
           M4 7h11.5a2 2 0 0 1 2 2v11.5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z
           M8.9 12.3h1.7v1.6h1.7V15.6h-1.7v1.6H8.9v-1.6H7.2v-1.7h1.7z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d="M8.5 4H19a2 2 0 0 1 2 2v10.5" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Rect x="3" y="7" width="14.5" height="14.5" rx="2" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
      <Path d="M9.8 12.2v4.6M7.5 14.5h4.6" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function CopyGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A page being lifted off another — the copy verb.
  if (selected) {
    return (
      <Path
        d="M7 1.5h13a1.5 1.5 0 0 1 1.5 1.5v12H18.5V4.5A1.5 1.5 0 0 0 17 3H7V1.5z
           M3.5 6.5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-12a2 2 0 0 1-2-2v-12a2 2 0 0 1 2-2z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d="M7 3h12a2 2 0 0 1 2 2v11" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Rect x="3" y="8" width="13" height="13" rx="2" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function PasteGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A clipboard with the pasted page on it.
  if (selected) {
    return (
      <Path
        d="M8 3a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2h2.5A2.5 2.5 0 0 1 21 5.5v14a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 19.5v-14A2.5 2.5 0 0 1 5.5 3H8z
           M9 3v3h6V3H9z M6.5 10h11v2h-11z M6.5 15h7v2h-7z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d="M8 4H5.5A2.5 2.5 0 0 0 3 6.5v13A2.5 2.5 0 0 0 5.5 22h13a2.5 2.5 0 0 0 2.5-2.5v-13A2.5 2.5 0 0 0 18.5 4H16"
        stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Rect x="8" y="2" width="8" height="4" rx="1.5" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
      <Path d="M7.5 11h9M7.5 15h6" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function ReplaceGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Two opposing arrows — swap the contents.
  const d = 'M16.5 3.5 21.5 8.5l-5 5M21.5 8.5H7.5M7.5 20.5 2.5 15.5l5-5M2.5 15.5H16.5';
  if (selected) {
    return (
      <Path
        d="M16.5 3.5 21.5 8.5l-5 5v-3H7.5v-4h9z M7.5 20.5 2.5 15.5l5-5v3h9v4h-9z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <Path d={d} stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
  );
}

export function MoreGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Horizontal ellipsis — the overflow noun. Filled dots either way;
  // selected widens the spacing emphasis (kept distinct, never a blob).
  if (selected) {
    return (
      <>
        <Circle cx="5" cy="12" r="2.2" fill="currentColor" />
        <Circle cx="12" cy="12" r="2.2" fill="currentColor" />
        <Circle cx="19" cy="12" r="2.2" fill="currentColor" />
      </>
    );
  }
  return (
    <>
      <Circle cx="5" cy="12" r="2" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
      <Circle cx="12" cy="12" r="2" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
      <Circle cx="19" cy="12" r="2" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
    </>
  );
}
