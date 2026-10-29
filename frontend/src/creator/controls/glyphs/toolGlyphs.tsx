import React from 'react';
import { Path, Circle, Rect } from 'react-native-svg';
import { STROKE_WIDTH, STROKE_LINECAP, STROKE_LINEJOIN, CONTAINER_D, type GlyphRenderProps } from './glyphShared';

// ── Creative tools ──

export function DrawingGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A pen nib — the draw verb.
  if (selected) {
    return (
      <Path
        d="M15.8 3.4a3.1 3.1 0 0 1 4.4 0l.4.4a3.1 3.1 0 0 1 0 4.4l-9.8 9.8-4.9 1.5 1.5-4.9 8.4-8.4z
           M14 8l2 2"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d="M15.8 3.4a3.1 3.1 0 0 1 4.4 0l.4.4a3.1 3.1 0 0 1 0 4.4l-9.8 9.8-4.9 1.5 1.5-4.9 8.4-8.4z"
        stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M14 8l2 2" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function StickerGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Rounded square with a peeled corner and a simple face inside.
  const face = 'M9 10.5h.01M15 10.5h.01M9.3 13.8a4.2 4.2 0 0 0 5.4 0';
  if (selected) {
    // Solid sticker; face and peel line survive as knockouts.
    return (
      <Path
        d="M7 2h10a5 5 0 0 1 5 5v6.2L15.8 22H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5z
           M15 22l6.2-6.2-1.5-1.4L13.5 20.6z
           M9 9.6a1 1 0 1 0 0 2 1 1 0 0 0 0-2z M15 9.6a1 1 0 1 0 0 2 1 1 0 0 0 0-2z
           M9.4 13.1a4.4 4.4 0 0 0 5.2 0l-1-1.1a3.1 3.1 0 0 1-3.2 0z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d="M7 2h10a5 5 0 0 1 5 5v6.2L15.8 22H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5z"
        stroke="currentColor" strokeWidth={strokeWidth} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M15.8 22v-4.8a3 3 0 0 1 3-3H22" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d={face} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
    </>
  );
}

// ── Audio ──

export function AudioGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  const waves = 'M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13';
  if (selected) {
    return (
      <>
        <Path d="M3.5 9v6h4l5.5 4.4V4.6L7.5 9H3.5z" fill="currentColor" />
        <Path d={waves} stroke="currentColor" strokeWidth={strokeWidth}
          strokeLinecap={STROKE_LINECAP} fill="none" />
      </>
    );
  }
  return (
    <>
      <Path d="M3.5 9v6h4l5.5 4.4V4.6L7.5 9H3.5z" stroke="currentColor"
        strokeWidth={strokeWidth} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d={waves} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function AudioMutedGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  const body = 'M3.5 9v6h4l5.5 4.4V4.6L7.5 9H3.5z';
  if (selected) {
    return (
      <>
        <Path d={body} fill="currentColor" />
        <Path d="M15.5 9.5l6 6M21.5 9.5l-6 6" stroke="currentColor" strokeWidth={strokeWidth}
          strokeLinecap={STROKE_LINECAP} fill="none" />
      </>
    );
  }
  return (
    <>
      <Path d={body} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M15.5 9.5l6 6M21.5 9.5l-6 6" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function MusicGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Beamed eighth note — large, open, major axis ≥ 18.
  const stem = 'M9 17V4.5l11-2V14M9 7.5l11-2';
  if (selected) {
    return (
      <>
        <Path d={stem} stroke="currentColor" strokeWidth={strokeWidth}
          strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
        <Circle cx="6.5" cy="17" r="3.2" fill="currentColor" />
        <Circle cx="17.5" cy="14" r="3.2" fill="currentColor" />
      </>
    );
  }
  return (
    <>
      <Path d={stem} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Circle cx="6.5" cy="17" r="3.2" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
      <Circle cx="17.5" cy="14" r="3.2" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function VoiceoverGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A microphone — voiceover.
  if (selected) {
    return (
      <Path
        d="M12 2.5a3.5 3.5 0 0 1 3.5 3.5v5a3.5 3.5 0 1 1-7 0V6a3.5 3.5 0 0 1 3.5-3.5z
           M5.5 11.5a1 1 0 0 1 2 0 4.5 4.5 0 0 0 9 0 1 1 0 1 1 2 0 6.5 6.5 0 0 1-5.5 6.4v2.6h2a1 1 0 1 1 0 2h-6a1 1 0 1 1 0-2h2v-2.6a6.5 6.5 0 0 1-5.5-6.4z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Rect x="8.5" y="2.5" width="7" height="12" rx="3.5" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
      <Path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9.5 21.5h5" stroke="currentColor"
        strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function EditGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Pencil over a baseline — the "edit this thing" verb.
  if (selected) {
    return (
      <Path
        d="M15.1 3.2a2.9 2.9 0 0 1 4.1 0l1.6 1.6a2.9 2.9 0 0 1 0 4.1L9.4 20.3H4.5v-4.9L15.1 3.2z
           M13.9 7.2l2.8 2.8"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d="M15.1 3.2a2.9 2.9 0 0 1 4.1 0l1.6 1.6a2.9 2.9 0 0 1 0 4.1L9.4 20.3H4.5v-4.9L15.1 3.2z"
        stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M13.9 7.2l2.8 2.8" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function EraserGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Tilted eraser over its ground line.
  if (selected) {
    return (
      <Path
        d="M5.7 13.5l7.9-7.9a2.6 2.6 0 0 1 3.7 0l2.7 2.7a2.6 2.6 0 0 1 0 3.7l-7.4 7.4H7.9l-2.2-2.2a2.6 2.6 0 0 1 0-3.7z
           M10.3 11.5l4.5 4.5"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d="M5.7 13.5l7.9-7.9a2.6 2.6 0 0 1 3.7 0l2.7 2.7a2.6 2.6 0 0 1 0 3.7l-7.4 7.4H7.9l-2.2-2.2a2.6 2.6 0 0 1 0-3.7z"
        stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M10.3 11.5l4.5 4.5" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
      <Path d="M4 21.5h16" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

// ── History ──

export function UndoGlyph({ strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  return (
    <Path d="M8 4.5 3.5 9 8 13.5M3.5 9h9.5a7 7 0 0 1 7 7v4"
      stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
      strokeLinejoin={STROKE_LINEJOIN} fill="none" />
  );
}

export function RedoGlyph({ strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  return (
    <Path d="m16 4.5 4.5 4.5L16 13.5m4.5-4.5H11a7 7 0 0 0-7 7v4"
      stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
      strokeLinejoin={STROKE_LINEJOIN} fill="none" />
  );
}

// ── Rail glyphs (single-family rails) ───────────────────────────────────

export function PreviewGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // An eye — preview.
  const eye = 'M2.5 12S6 5.5 12 5.5s9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z';
  if (selected) {
    return (
      <Path
        d={`${eye} M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z`}
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d={eye} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function TemplatesGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A 2×2 grid of rounded tiles — templates.
  if (selected) {
    return (
      <Path
        d="M2 2h9v9H2V2z M13 2h9v9h-9V2z M2 13h9v9H2v-9z M13 13h9v9h-9v-9z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Rect x="2" y="2" width="9" height="9" rx="2.5" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
      <Rect x="13" y="2" width="9" height="9" rx="2.5" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
      <Rect x="2" y="13" width="9" height="9" rx="2.5" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
      <Rect x="13" y="13" width="9" height="9" rx="2.5" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function MoodboardGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Stacked cards — a moodboard pile.
  if (selected) {
    return (
      <Path
        d={`${CONTAINER_D}
           M5 5h7v14H5V5z M14 5h5v7h-5V5z M14 14h5v5h-5v-5z`}
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d={CONTAINER_D} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M5 5h7v14H5zM14 5h5v7h-5zM14 14h5v5h-5z" stroke="currentColor"
        strokeWidth={strokeWidth} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
    </>
  );
}

export function DraftsGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A document with lines — saved drafts.
  const doc = 'M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z';
  if (selected) {
    return (
      <Path
        d={`${doc} M14 2l5 5h-5z M8 11.8h8v2H8z M8 15.8h5v2H8z`}
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d={doc} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M14 2v5h5" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M8 12.8h8M8 16.8h5" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function SettingsGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A gear — settings.
  const gear =
    'M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6z';
  const teeth =
    'M12 1.8v2.6M12 19.6v2.6M3.5 8.7 5.6 9.9M18.4 14.1l2.1 1.2M3.5 15.3l2.1-1.2M18.4 9.9l2.1-1.2M8.7 3.5l1.2 2.1M14.1 18.4l1.2 2.1M8.7 20.5l1.2-2.1M14.1 5.6l1.2-2.1';
  if (selected) {
    return (
      <Path
        d={`M12 2.2l1.6 2.1 2.6-.6 1 2.4 2.5.9-.4 2.6L20.9 12l-1.6 2.1.4 2.6-2.5.9-1 2.4-2.6-.6-1.6 2.1-1.6-2.1-2.6.6-1-2.4-2.5-.9.4-2.6L3.1 12 4.7 9.9l-.4-2.6 2.5-.9 1-2.4 2.6.6z
           ${gear}`}
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d="M12 2.2l1.6 2.1 2.6-.6 1 2.4 2.5.9-.4 2.6L20.9 12l-1.6 2.1.4 2.6-2.5.9-1 2.4-2.6-.6-1.6 2.1-1.6-2.1-2.6.6-1-2.4-2.5-.9.4-2.6L3.1 12 4.7 9.9l-.4-2.6 2.5-.9 1-2.4 2.6.6z"
        stroke="currentColor" strokeWidth={strokeWidth} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Circle cx="12" cy="12" r="3.8" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function AddFrameGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // The container tile with a plus — add a frame.
  if (selected) {
    return (
      <Path
        d={`${CONTAINER_D} M11 6.5h2v4.5h4.5v2h-4.5v4.5h-2v-4.5H6.5v-2H11z`}
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d={CONTAINER_D} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M12 7.5v9M7.5 12h9" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function AddPhotoGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A photo tile with a plus — add photo.
  if (selected) {
    return (
      <Path
        d={`${CONTAINER_D}
           M4.5 15.5 8 12l3 3 3.5-3.5 3.8 3.8-1.7 1.7-3.8-3.8-3 3-3-3-1.8 1.8z
           M8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z
           M16 4.4h1.7v1.5h1.5v1.7h-1.5v1.5H16V7.6h-1.5V5.9H16z`}
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d={CONTAINER_D} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
      <Path d="M4.5 16.8l3.5-3.5 3 3 3.5-3.5 3.8 3.8" stroke="currentColor"
        strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M16.8 4.5v4.6M14.5 6.8h4.6" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function GifGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // The container tile carrying "GIF" — like the reference: a rounded
  // square with the three letters read at a glance.
  if (selected) {
    return (
      <Path
        d={`${CONTAINER_D}
          M5.3 8.5h5.1v1.9H7.2v5.2h1.3V14H7.9v-1.9h2.5v5.4H5.3V8.5z
           M11.6 8.5h2v9h-2z
           M15 8.5h4.2v1.9H17v1.5h1.9v1.9H17v3.7h-2z`}
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d={CONTAINER_D} stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M9.8 9.9a3.4 4.05 0 1 0 0 6.2V13.2h1.7" stroke="currentColor"
        strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M12.9 8v8M15.2 16V8h3.5M15.2 11.9h3" stroke="currentColor"
        strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
    </>
  );
}

export function ShapeGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A circle, triangle and square cluster — the shapes picker.
  if (selected) {
    return (
      <Path
        d="M8 2.5a5.5 5.5 0 1 0 .001 11.001A5.5 5.5 0 0 0 8 2.5z M8 5.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z
           M15.5 8.5 21 17H10z
           M2.5 15.5h7v6h-7z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
      <Path d="M15.5 8.5 21 17H10z" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Rect x="2.5" y="15.5" width="7" height="6" rx="1" stroke="currentColor"
        strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function DeleteGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // A trash can — delete. The lid line and handle survive the fill.
  if (selected) {
    return (
      <Path
        d="M9 2.5h6l.7 2H20v2.2H4V4.5h4.3l.7-2z M5.5 8.5h13l-1 12.4a2 2 0 0 1-2 1.9H8.5a2 2 0 0 1-2-1.9l-1-12.4z
           M9.4 11h2v7.5h-2z M14.6 11h2v7.5h-2z"
        fill="currentColor" fillRule="evenodd"
      />
    );
  }
  return (
    <>
      <Path d="M4 5.5h16M9 5.5V3.4A1.4 1.4 0 0 1 10.4 2h3.2A1.4 1.4 0 0 1 15 3.4v2.1"
        stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
        strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M6 5.5l1 14.5a2 2 0 0 0 2 1.9h6a2 2 0 0 0 2-1.9l1-14.5"
        stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M9.8 9.5v8M14.2 9.5v8" stroke="currentColor" strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}
