import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { highlightModeFor } from './inlineTextAppearance';
import type { HighlightMode } from './inlineTextAppearance';
import { normalizeTextColorRanges, rebaseTextColorRanges } from '../../../../modules/thryft-media-export/src/textColorRanges';
export type { HighlightMode } from './inlineTextAppearance';

type TextLayer = Extract<CreatorLayer, { type: 'text' }>;
export interface InlineTextDraft {
  value: string;
  preset: NonNullable<TextLayer['payload']['textStyle']>;
  alignment: 'left' | 'center' | 'right';
  highlight: HighlightMode;
  /** Explicit user color, independent of a highlight's suggested ink. */
  fill?: TextLayer['payload']['fill'];
  /** Explicit user color for the caption box, independent of `fill`. */
  boxColor?: TextLayer['payload']['fill'];
  colorRanges?: TextLayer['payload']['colorRanges'];
}

/** One mounted editor owns one draft. The canvas keys it by document/page/layer. */
export function useInlineTextSession(layer: TextLayer) {
  const [draft, setDraft] = useState<InlineTextDraft>(() => ({
    value: layer.payload.text,
    preset: layer.payload.textStyle ?? 'clean',
    alignment: layer.payload.alignment === 'justify' ? 'left' : layer.payload.alignment ?? 'center',
    highlight: highlightModeFor(layer.payload),
    colorRanges: normalizeTextColorRanges(layer.payload.text, layer.payload.colorRanges),
  }));
  const latest = useRef(draft);
  const live = useRef(true);
  const completed = useRef(false);
  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  const update = useCallback((patch: Partial<InlineTextDraft> | ((current: InlineTextDraft) => Partial<InlineTextDraft>)) => {
    if (!live.current || completed.current) return;
    const changes = typeof patch === 'function' ? patch(latest.current) : patch;
    const colorRanges = changes.value !== undefined && changes.value !== latest.current.value
      && !Object.prototype.hasOwnProperty.call(changes, 'colorRanges')
      ? rebaseTextColorRanges(latest.current.value, changes.value, latest.current.colorRanges)
      : latest.current.colorRanges;
    latest.current = { ...latest.current, colorRanges, ...changes };
    setDraft(latest.current);
  }, []);

  // Native completion can precede React's render of the last input event.
  // Claim synchronously so Done, blur, submit and Cancel cannot write twice.
  const finish = useCallback((nativeText?: string): InlineTextDraft | null => {
    if (!live.current || completed.current) return null;
    completed.current = true;
    const value = nativeText ?? latest.current.value;
    return { ...latest.current, value,
      colorRanges: rebaseTextColorRanges(latest.current.value, value, latest.current.colorRanges) };
  }, []);

  return { draft, update, finish };
}

export function textMeasurementKey(draft: InlineTextDraft, width: number, height: number, typography: readonly (string | number | boolean)[] = []): string {
  return JSON.stringify([draft.value, draft.preset, draft.alignment, draft.highlight, width, height, ...typography]);
}
