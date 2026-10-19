/** A source-text interval using UTF-16 code-unit offsets and an sRGB fill. */
export type TextColorRange = {
  start: number;
  end: number;
  fill: { space: 'srgb'; r: number; g: number; b: number; a: number };
};

export const MAX_TEXT_COLOR_RANGES = 2048;

type Interval = { start: number; end: number; fill: TextColorRange['fill']; order: number };

function validFill(fill: unknown): TextColorRange['fill'] {
  if (!fill || typeof fill !== 'object') throw new TypeError('Text color fill must be an sRGB color.');
  const value = fill as Record<string, unknown>;
  if (value.space !== 'srgb' || !['r', 'g', 'b', 'a'].every(key => typeof value[key] === 'number'
    && Number.isFinite(value[key]) && (value[key] as number) >= 0 && (value[key] as number) <= 1)) {
    throw new RangeError('Text color channels must be finite sRGB values between 0 and 1.');
  }
  return { space: 'srgb', r: value.r as number, g: value.g as number, b: value.b as number, a: value.a as number };
}

function integerOffset(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
    throw new TypeError(`${label} must be a finite integer UTF-16 offset.`);
  }
  return value;
}

function isPairBoundary(text: string, offset: number): boolean {
  if (offset <= 0 || offset >= text.length) return true;
  const before = text.charCodeAt(offset - 1);
  const after = text.charCodeAt(offset);
  return !(before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff);
}

function safeStart(text: string, offset: number): number {
  return isPairBoundary(text, offset) ? offset : offset - 1;
}

function safeEnd(text: string, offset: number): number {
  return isPairBoundary(text, offset) ? offset : offset + 1;
}

function sameFill(a: TextColorRange['fill'], b: TextColorRange['fill']): boolean {
  return a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
}

function append(out: TextColorRange[], start: number, end: number, fill: TextColorRange['fill']): void {
  if (start >= end) return;
  const previous = out[out.length - 1];
  if (previous && previous.end === start && sameFill(previous.fill, fill)) previous.end = end;
  else out.push({ start, end, fill: { ...fill } });
}

function validateRanges(text: string, ranges: readonly TextColorRange[] | undefined): Interval[] {
  if (ranges === undefined) return [];
  if (!Array.isArray(ranges)) throw new TypeError('Text color ranges must be an array.');
  if (ranges.length > MAX_TEXT_COLOR_RANGES) throw new RangeError(`At most ${MAX_TEXT_COLOR_RANGES} text color ranges are supported.`);
  const validated = ranges.map((range, order) => {
    if (!range || typeof range !== 'object') throw new TypeError('Text color range must be an object.');
    const rawStart = integerOffset(range.start, 'Range start');
    const rawEnd = integerOffset(range.end, 'Range end');
    if (rawStart > rawEnd) throw new RangeError('Text color range start must not exceed its end.');
    const fill = validFill(range.fill);
    const start = safeStart(text, Math.max(0, Math.min(text.length, rawStart)));
    const end = rawStart === rawEnd ? start : safeEnd(text, Math.max(0, Math.min(text.length, rawEnd)));
    return { start, end, fill, order };
  }).filter(range => range.start < range.end);
  // Keep winner priority dense after dropping clipped/empty ranges; normalize indexes intervals by order.
  return validated.map((range, order) => ({ ...range, order }));
}

/** Resolve overlaps by latest input range, returning sorted non-overlapping intervals. */
export function normalizeTextColorRanges(text: string, ranges: readonly TextColorRange[] | undefined): TextColorRange[] {
  const intervals = validateRanges(text, ranges);
  if (!intervals.length) return [];
  const events = intervals.flatMap(interval => [
    { position: interval.start, order: interval.order, start: true },
    { position: interval.end, order: interval.order, start: false },
  ]).sort((a, b) => a.position - b.position || Number(a.start) - Number(b.start));
  const active = new Set<number>();
  const out: TextColorRange[] = [];
  let cursor = 0;
  let winner = -1;
  while (cursor < events.length) {
    const position = events[cursor].position;
    if (position > (events[cursor - 1]?.position ?? position) && winner >= 0) {
      const interval = intervals[winner];
      append(out, events[cursor - 1].position, position, interval.fill);
    }
    while (cursor < events.length && events[cursor].position === position && !events[cursor].start) {
      active.delete(events[cursor].order); cursor++;
    }
    while (cursor < events.length && events[cursor].position === position && events[cursor].start) {
      active.add(events[cursor].order); cursor++;
    }
    winner = -1;
    for (const order of active) if (order > winner) winner = order;
  }
  if (out.length > MAX_TEXT_COLOR_RANGES) throw new RangeError(`At most ${MAX_TEXT_COLOR_RANGES} normalized text color ranges are supported.`);
  return out;
}

/** Apply a color to a selection; a collapsed selection leaves existing intervals unchanged. */
export function applyTextColorRange(text: string, ranges: readonly TextColorRange[] | undefined,
  selection: { start: number; end: number }, fill: TextColorRange['fill']): TextColorRange[] {
  const current = normalizeTextColorRanges(text, ranges);
  if (!selection || typeof selection !== 'object') throw new TypeError('Text color selection must be an object.');
  const rawStart = integerOffset(selection.start, 'Selection start');
  const rawEnd = integerOffset(selection.end, 'Selection end');
  if (rawStart > rawEnd) throw new RangeError('Selection start must not exceed its end.');
  const color = validFill(fill);
  if (rawStart === rawEnd) return current;
  const start = safeStart(text, Math.max(0, Math.min(text.length, rawStart)));
  const end = safeEnd(text, Math.max(0, Math.min(text.length, rawEnd)));
  if (start >= end) return current;
  return normalizeTextColorRanges(text, [...current, { start, end, fill: color }]);
}

/** Preserve annotations outside the single contiguous edit; inserted text inherits adjacent color. */
export function rebaseTextColorRanges(previousText: string, nextText: string,
  ranges: readonly TextColorRange[] | undefined): TextColorRange[] {
  const oldRanges = normalizeTextColorRanges(previousText, ranges);
  let prefix = 0;
  while (prefix < previousText.length && prefix < nextText.length
    && previousText.charCodeAt(prefix) === nextText.charCodeAt(prefix)) prefix++;
  while (prefix > 0 && (!isPairBoundary(previousText, prefix) || !isPairBoundary(nextText, prefix))) prefix--;
  let suffix = 0;
  while (suffix < previousText.length - prefix && suffix < nextText.length - prefix
    && previousText.charCodeAt(previousText.length - suffix - 1) === nextText.charCodeAt(nextText.length - suffix - 1)) suffix++;
  while (suffix > 0 && (!isPairBoundary(previousText, previousText.length - suffix)
    || !isPairBoundary(nextText, nextText.length - suffix))) suffix--;
  const oldEnd = previousText.length - suffix;
  const newEnd = nextText.length - suffix;
  const delta = newEnd - oldEnd;
  const rebased: TextColorRange[] = [];
  for (const range of oldRanges) {
    if (range.start < prefix) rebased.push({ start: range.start, end: Math.min(range.end, prefix), fill: range.fill });
    if (range.end > oldEnd) rebased.push({ start: Math.max(range.start, oldEnd) + delta, end: range.end + delta, fill: range.fill });
  }
  if (newEnd > prefix) {
    const inherited = oldRanges.find(range => range.start <= prefix && prefix < range.end)
      ?? (oldEnd === prefix ? [...oldRanges].reverse().find(range => range.end === prefix) : undefined);
    if (inherited) rebased.push({ start: prefix, end: newEnd, fill: inherited.fill });
  }
  return normalizeTextColorRanges(nextText, rebased);
}

/** Split text into colored and uncolored source slices; offsets always remain source UTF-16 offsets. */
export function textColorSegments(text: string, ranges: readonly TextColorRange[] | undefined): Array<{ text: string; fill?: TextColorRange['fill'] }> {
  const normalized = normalizeTextColorRanges(text, ranges);
  const segments: Array<{ text: string; fill?: TextColorRange['fill'] }> = [];
  let offset = 0;
  for (const range of normalized) {
    if (offset < range.start) segments.push({ text: text.slice(offset, range.start) });
    segments.push({ text: text.slice(range.start, range.end), fill: range.fill });
    offset = range.end;
  }
  if (offset < text.length) segments.push({ text: text.slice(offset) });
  return segments;
}

/** Rebase annotations to the text returned by String.trim(). */
export function trimTextColorRanges(text: string, ranges: readonly TextColorRange[] | undefined): TextColorRange[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const start = text.length - text.trimStart().length;
  const end = start + trimmed.length;
  return normalizeTextColorRanges(trimmed, normalizeTextColorRanges(text, ranges)
    .filter(range => range.end > start && range.start < end)
    .map(range => ({ start: Math.max(range.start, start) - start, end: Math.min(range.end, end) - start, fill: range.fill })));
}
