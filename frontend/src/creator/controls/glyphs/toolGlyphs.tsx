import React from 'react';
import { Path, Circle, Rect } from 'react-native-svg';
import { STROKE_WIDTH, STROKE_LINECAP, STROKE_LINEJOIN, type GlyphRenderProps } from './glyphShared';

// ── Creative tools ──

export function DrawingGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  return (
    <>
      <Path d="M15.5 4.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4L15.5 4.5z"
        stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
        strokeLinejoin={STROKE_LINEJOIN} fill={selected ? 'currentColor' : 'none'} />
      {!selected && <Path d="m13.5 6.5 3 3" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} />}
    </>
  );
}

export function StickerGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  return (
    <>
      <Path d="M6 4h12a2 2 0 0 1 2 2v8l-6 6H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"
        stroke="currentColor" strokeWidth={strokeWidth} strokeLinejoin={STROKE_LINEJOIN}
        fill="currentColor" fillOpacity={selected ? 0.18 : 0} />
      <Path d="M14 20v-4a2 2 0 0 1 2-2h4" stroke="currentColor"
        strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
    </>
  );
}

export function AudioGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Speaker with sound waves
  if (selected) {
    return (
      <>
        <Path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
        <Path d="M16 8a5 5 0 0 1 0 8M19 5a9 9 0 0 1 0 14" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} fill="none" />
      </>
    );
  }
  return (
    <>
      <Path d="M4 9v6h4l5 4V5L8 9H4z" stroke="currentColor" strokeWidth={strokeWidth} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M16 8a5 5 0 0 1 0 8M19 5a9 9 0 0 1 0 14" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function AudioMutedGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Speaker with a mute cross — the sound tool's muted state (the Snapchat
  // SOUND toolbar item carries a muteState payload that swaps the glyph).
  if (selected) {
    return (
      <>
        <Path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
        <Path d="M16.5 9.5l5 5M21.5 9.5l-5 5" stroke="currentColor" strokeOpacity={0.4} strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} fill="none" />
      </>
    );
  }
  return (
    <>
      <Path d="M4 9v6h4l5 4V5L8 9H4z" stroke="currentColor" strokeWidth={strokeWidth} strokeLinejoin={STROKE_LINEJOIN} fill="none" />
      <Path d="M16.5 9.5l5 5M21.5 9.5l-5 5" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

export function MusicGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Beamed eighth notes with angled noteheads (Instagram Music standard)
  if (selected) {
    return (
      <>
        <Path
          d="M9 16V4.5l11-2v11.5"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap={STROKE_LINECAP}
          strokeLinejoin={STROKE_LINEJOIN}
          fill="none"
        />
        <Path
          d="M9 7.5l11-2"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap={STROKE_LINECAP}
        />
        <Circle cx="6.5" cy="16.5" r="3" fill="currentColor" />
        <Circle cx="17.5" cy="14.5" r="3" fill="currentColor" />
      </>
    );
  }
  return (
    <>
      <Path
        d="M9 16V4.5l11-2v11.5"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP}
        strokeLinejoin={STROKE_LINEJOIN}
        fill="none"
      />
      <Path
        d="M9 7.5l11-2"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap={STROKE_LINECAP}
      />
      <Circle cx="6.5" cy="16.5" r="3" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
      <Circle cx="17.5" cy="14.5" r="3" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
    </>
  );
}

export function VoiceoverGlyph({ selected, strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  // Microphone — voiceover
  if (selected) {
    return (
      <>
        <Rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
        <Path d="M5 11a7 7 0 0 0 14 0M12 18v3" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} fill="none" />
      </>
    );
  }
  return (
    <>
      <Rect x="9" y="3" width="6" height="11" rx="3" stroke="currentColor" strokeWidth={strokeWidth} fill="none" />
      <Path d="M5 11a7 7 0 0 0 14 0M12 18v3" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP} fill="none" />
    </>
  );
}

// ── History ──

export function UndoGlyph({ strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  return <Path d="M8 5 3 10l5 5M3 10h10a6 6 0 0 1 6 6v3"
    stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
    strokeLinejoin={STROKE_LINEJOIN} fill="none" />;
}

export function RedoGlyph({ strokeWidth = STROKE_WIDTH }: GlyphRenderProps) {
  return <Path d="m16 5 5 5-5 5m5-5H11a6 6 0 0 0-6 6v3"
    stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap={STROKE_LINECAP}
    strokeLinejoin={STROKE_LINEJOIN} fill="none" />;
}
