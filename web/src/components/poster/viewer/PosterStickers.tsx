'use client';

/**
 * PosterStickers — interactive sticker layer over the active frame.
 * Web port of the native PosterStickerLayer's interactive types:
 * poll, quiz, question and style_vote render as translucent cards at
 * their authored (x, y) frame coordinates; tapping opens the
 * interaction panel. Non-interactive types (text, mention, listing…)
 * are outside this port's scope and render nothing.
 */

import type { PosterSticker } from '@/lib/data/fixtures-posters';

export const INTERACTIVE_STICKER_TYPES = new Set([
  'poll',
  'quiz',
  'question',
  'style_vote',
]);

const TYPE_LABEL: Record<string, string> = {
  poll: 'Poll',
  quiz: 'Quiz',
  question: 'Question',
  style_vote: 'Style vote',
};

interface PosterStickersProps {
  stickers: PosterSticker[];
  onStickerTap: (sticker: PosterSticker) => void;
}

export function PosterStickers({ stickers, onStickerTap }: PosterStickersProps) {
  const interactive = stickers.filter((s) => INTERACTIVE_STICKER_TYPES.has(s.type));
  if (interactive.length === 0) return null;

  return (
    <>
      {interactive.map((sticker) => (
        <button
          key={sticker.id}
          type="button"
          onClick={() => onStickerTap(sticker)}
          aria-label={
            sticker.payload.question
              ? `${TYPE_LABEL[sticker.type] ?? 'Sticker'}: ${sticker.payload.question}`
              : (TYPE_LABEL[sticker.type] ?? 'Sticker')
          }
          className="pressable absolute z-elevated flex min-w-40 max-w-64 -translate-x-1/2 -translate-y-1/2 flex-col items-stretch gap-1.5 rounded-lg bg-overlay px-3 py-2.5 text-left shadow-floating"
          style={{ left: `${sticker.x * 100}%`, top: `${sticker.y * 100}%` }}
        >
          {sticker.payload.question ? (
            <span className="text-center text-body font-semibold text-scrim-text-primary">
              {sticker.payload.question}
            </span>
          ) : null}
          {sticker.payload.options?.map((opt) => (
            <span
              key={opt.id}
              className="rounded-full bg-scrim-text-primary/15 px-3 py-1.5 text-center text-meta font-medium text-scrim-text-primary"
            >
              {opt.label}
            </span>
          ))}
          {sticker.type === 'question' ? (
            <span className="rounded-full bg-scrim-text-primary/15 px-3 py-1.5 text-center text-meta font-medium text-scrim-text-secondary">
              Tap to answer
            </span>
          ) : null}
        </button>
      ))}
    </>
  );
}
