/** Server mirror of the range normalization used by the editor and device export. */
export type TextColorRange = {
  start: number; end: number;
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
  const before = text.charCodeAt(offset - 1), after = text.charCodeAt(offset);
  return !(before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff);
}
function safeStart(text: string, offset: number) { return isPairBoundary(text, offset) ? offset : offset - 1; }
function safeEnd(text: string, offset: number) { return isPairBoundary(text, offset) ? offset : offset + 1; }
function sameFill(a: TextColorRange['fill'], b: TextColorRange['fill']) {
  return a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
}
function append(out: TextColorRange[], start: number, end: number, fill: TextColorRange['fill']) {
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
    const rawStart = integerOffset(range.start, 'Range start'), rawEnd = integerOffset(range.end, 'Range end');
    if (rawStart > rawEnd) throw new RangeError('Text color range start must not exceed its end.');
    const fill = validFill(range.fill);
    const start = safeStart(text, Math.max(0, Math.min(text.length, rawStart)));
    const end = rawStart === rawEnd ? start : safeEnd(text, Math.max(0, Math.min(text.length, rawEnd)));
    return { start, end, fill, order };
  }).filter(range => range.start < range.end);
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
  const active = new Set<number>(), out: TextColorRange[] = [];
  let cursor = 0, winner = -1;
  while (cursor < events.length) {
    const position = events[cursor]!.position;
    if (position > (events[cursor - 1]?.position ?? position) && winner >= 0) {
      append(out, events[cursor - 1]!.position, position, intervals[winner]!.fill);
    }
    while (cursor < events.length && events[cursor]!.position === position && !events[cursor]!.start) {
      active.delete(events[cursor]!.order); cursor++;
    }
    while (cursor < events.length && events[cursor]!.position === position && events[cursor]!.start) {
      active.add(events[cursor]!.order); cursor++;
    }
    winner = -1;
    for (const order of active) if (order > winner) winner = order;
  }
  if (out.length > MAX_TEXT_COLOR_RANGES) throw new RangeError(`At most ${MAX_TEXT_COLOR_RANGES} normalized text color ranges are supported.`);
  return out;
}

/** Split into source slices; offsets are resolved before any case transformation. */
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
