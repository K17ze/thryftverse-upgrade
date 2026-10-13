/**
 * Galleria editorial body — the rules that keep a story's structure intact.
 *
 * Why this module exists. The desk composes a story as blocks: paragraphs,
 * subheads, a checklist of what to look for, a pull quote lifted from the
 * piece's own evidence with the line it came from credited. The public reader
 * renders those blocks, and migration 361 added `galleria_editorials.body_blocks`
 * to carry them. Until now the write path validated the blocks and then threw
 * them away: the INSERT and UPDATE stored only the flat `body_content` array, no
 * SELECT asked for `body_blocks`, and the response mapper never returned it. A
 * member could publish a story with a subhead and a credited quote, reload the
 * page, and read flat paragraphs — the structure survived composition but not
 * persistence.
 *
 * The rules, all of them deliberate:
 *
 * 1. Blocks are the source of truth when both forms arrive. `body_content` is
 *    then a plain-text *rendering* of them, so older readers, search indexing
 *    and any consumer of the flat column still get the whole text — but the two
 *    columns can never disagree, because only one is authoritative and the other
 *    is derived from it at write time.
 *
 * 2. A row with no blocks is a flat row, and migration 361 says so in its own
 *    comment ("the flat body_content is the whole story"). Those strings are
 *    read as blocks under one narrow, documented rule: a line starting `## ` is
 *    a subhead, consecutive `- ` lines are a list, a line starting `> ` is a
 *    quote. Nothing else is guessed — no font-size archaeology, no "short line
 *    must be a heading". A credited quote cannot be recovered from a flat row,
 *    because the credit was never in it.
 *
 * 3. Reading time is derived from the words that are actually on the page, with
 *    the same formula and the same clamp the desk shows the author while they
 *    type. Two places computing that number differently is how a reading time
 *    drifts away from the article beside it.
 *
 * 4. An omitted excerpt comes from the story's own opening rather than from an
 *    empty string. A card with no dek renders as a title floating in space; a
 *    dek derived from the opening paragraph is copy that resolves to the article
 *    under it. It is a fallback only — an author who wrote a dek keeps theirs.
 */

export type EditorialBlock =
  | { kind: 'p'; text: string }
  | { kind: 'h2'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'quote'; text: string; credit?: string };

const WORDS_PER_MINUTE = 200;
const READ_MINUTES_MAX = 120;
const EXCERPT_MAX = 200;

function text(block: EditorialBlock): string {
  return block.kind === 'list' ? block.items.join('\n') : block.text;
}

/** Blocks in, blocks out — with the emptiness removed. An empty paragraph is
 *  not content, and a stored row should not contain one. */
export function normalizeBlocks(blocks: readonly EditorialBlock[]): EditorialBlock[] {
  const out: EditorialBlock[] = [];
  for (const block of blocks) {
    if (!block || typeof block !== 'object') continue;
    if (block.kind === 'p' || block.kind === 'h2') {
      const t = block.text.trim();
      if (t) out.push({ kind: block.kind, text: t });
    } else if (block.kind === 'list') {
      const items = block.items.map((item) => item.trim()).filter(Boolean);
      if (items.length) out.push({ kind: 'list', items });
    } else if (block.kind === 'quote') {
      const t = block.text.trim();
      if (t) out.push({ kind: 'quote', text: t, credit: block.credit?.trim() || undefined });
    }
  }
  return out;
}

/** The narrow flat→structured reading described in the header. Applied only to
 *  rows that have no blocks at all. */
export function blocksFromFlatBody(content: readonly string[]): EditorialBlock[] {
  const out: EditorialBlock[] = [];
  let list: string[] | null = null;
  const flushList = () => {
    if (list?.length) out.push({ kind: 'list', items: list });
    list = null;
  };

  for (const raw of content) {
    const line = (raw ?? '').trim();
    if (!line) continue;

    if (line.startsWith('## ')) {
      flushList();
      out.push({ kind: 'h2', text: line.slice(3).trim() });
      continue;
    }
    if (line.startsWith('- ')) {
      (list ??= []).push(line.slice(2).trim());
      continue;
    }
    flushList();
    if (line.startsWith('> ')) {
      out.push({ kind: 'quote', text: line.slice(2).trim() });
      continue;
    }
    out.push({ kind: 'p', text: line });
  }
  flushList();
  return normalizeBlocks(out);
}

/** The plain-text rendering of a structured body, for the flat column. A credit
 *  stays on the same line as the line it credits: separated from its quote it
 *  is just an em-dash fragment. */
export function flatBodyFromBlocks(blocks: readonly EditorialBlock[]): string[] {
  const lines: string[] = [];
  for (const block of blocks) {
    if (block.kind === 'p' || block.kind === 'h2') {
      lines.push(block.kind === 'h2' ? `## ${block.text}` : block.text);
    } else if (block.kind === 'list') {
      for (const item of block.items) lines.push(`- ${item}`);
    } else if (block.kind === 'quote') {
      lines.push(block.credit ? `> ${block.text} — ${block.credit}` : `> ${block.text}`);
    }
  }
  return lines;
}

/** Identical to `readMinutesFor` in web/src/lib/data/fixtures-media.ts on
 *  purpose: the desk and the API must not compute that number differently. */
export function readTimeMinutesFor(blocks: readonly EditorialBlock[]): number {
  const words = blocks.map(text).join(' ').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.min(READ_MINUTES_MAX, Math.round(words / WORDS_PER_MINUTE)));
}

/** A dek from the opening paragraph, ending at a sentence boundary rather than
 *  mid-word. Headings are skipped — a subhead is not a summary. */
export function excerptFromBlocks(blocks: readonly EditorialBlock[]): string {
  const opening = blocks.find((block) => block.kind === 'p' || block.kind === 'quote');
  if (!opening) return '';
  const source = text(opening).replace(/\s+/g, ' ').trim();
  if (source.length <= EXCERPT_MAX) return source;
  const cut = source.slice(0, EXCERPT_MAX);
  const boundary = Math.max(
    cut.lastIndexOf('. '),
    cut.lastIndexOf('! '),
    cut.lastIndexOf('? '),
    cut.lastIndexOf(' '),
  );
  return `${cut.slice(0, boundary > 60 ? boundary + 1 : EXCERPT_MAX - 1).trimEnd()}…`;
}

export interface EditorialBodyInput {
  /** The structured body, if the client sent one. */
  blocks?: readonly EditorialBlock[] | null;
  /** The flat body, if the client sent one. */
  content?: readonly string[] | null;
}

/** One body out of whichever representation arrived, so the two stored columns
 *  cannot disagree. Blocks win; a flat body is read as blocks; an empty body is
 *  an empty body, not an invented one. */
export function resolveEditorialBody(input: EditorialBodyInput): EditorialBlock[] {
  const blocks = normalizeBlocks(input.blocks ?? []);
  if (blocks.length) return blocks;
  return blocksFromFlatBody(input.content ?? []);
}

/** What a stored row means: blocks if the row has them, otherwise the flat
 *  column is the whole story. */
export function editorialBodyFromRow(row: {
  body_blocks?: unknown;
  body_content?: string | null;
}): EditorialBlock[] {
  const stored = (() => {
    if (Array.isArray(row.body_blocks)) return row.body_blocks as EditorialBlock[];
    if (typeof row.body_blocks === 'string') {
      try {
        const parsed = JSON.parse(row.body_blocks);
        return Array.isArray(parsed) ? (parsed as EditorialBlock[]) : [];
      } catch {
        return [];
      }
    }
    return [];
  })();
  if (stored.length) return normalizeBlocks(stored);

  const flat = (() => {
    if (!row.body_content) return [];
    try {
      const parsed = JSON.parse(row.body_content);
      return Array.isArray(parsed) ? parsed.map((v) => String(v)) : [String(row.body_content)];
    } catch {
      // A body written before the column held JSON is one plain paragraph.
      return [row.body_content];
    }
  })();
  return blocksFromFlatBody(flat);
}
