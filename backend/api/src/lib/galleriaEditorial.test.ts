/**
 * Behaviour tests for the editorial body rules (see galleriaEditorial.ts).
 *
 * These are the properties the persistence path depends on, so they are tested
 * here rather than through a database: a story's structure has to survive the
 * write, the two stored columns must not be able to disagree, and a legacy flat
 * row must be read as flat rather than reinterpreted.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  blocksFromFlatBody,
  editorialBodyFromRow,
  excerptFromBlocks,
  flatBodyFromBlocks,
  normalizeBlocks,
  readTimeMinutesFor,
  resolveEditorialBody,
  type EditorialBlock,
} from './galleriaEditorial.js';

// ── 1. Structure survives ────────────────────────────────────────────────────

test('a structured body keeps its subheads, its list and its credited quote', () => {
  const blocks: EditorialBlock[] = [
    { kind: 'p', text: 'A coat has one good week.' },
    { kind: 'h2', text: 'What to look for' },
    { kind: 'list', items: ['the seam', 'the label', 'the lining'] },
    { kind: 'quote', text: 'Sold in nine minutes.', credit: 'listing 4412' },
  ];
  const resolved = resolveEditorialBody({ blocks });

  assert.deepEqual(resolved, blocks);
  assert.equal(resolved[3].kind === 'quote' ? resolved[3].credit : undefined, 'listing 4412');
});

test('the flat rendering of a body carries the same structure in plain text', () => {
  const flat = flatBodyFromBlocks([
    { kind: 'p', text: 'One.' },
    { kind: 'h2', text: 'Detail' },
    { kind: 'list', items: ['a', 'b'] },
    { kind: 'quote', text: 'A line.', credit: 'a listing' },
  ]);

  assert.deepEqual(flat, ['One.', '## Detail', '- a', '- b', '> A line. — a listing']);
});

test('a quote without a credit is not given one', () => {
  const flat = flatBodyFromBlocks([{ kind: 'quote', text: 'A line.' }]);
  assert.deepEqual(flat, ['> A line.']);
});

// ── 2. The two columns cannot disagree ───────────────────────────────────────

test('when a client sends both forms, blocks win and the flat column is derived from them', () => {
  const blocks: EditorialBlock[] = [{ kind: 'h2', text: 'True heading' }];
  const resolved = resolveEditorialBody({ blocks, content: ['an older flat body'] });

  assert.deepEqual(resolved, blocks);
  // The stored flat column is therefore the rendering of the blocks, never the
  // stale strings a client happened to also send.
  assert.deepEqual(flatBodyFromBlocks(resolved), ['## True heading']);
});

test('empty blocks are removed rather than stored, so a saved story has no hollow paragraphs', () => {
  const cleaned = normalizeBlocks([
    { kind: 'p', text: '   ' },
    { kind: 'p', text: 'real' },
    { kind: 'list', items: ['', '  '] },
    { kind: 'quote', text: 'x', credit: '   ' },
  ]);

  assert.deepEqual(cleaned, [
    { kind: 'p', text: 'real' },
    { kind: 'quote', text: 'x', credit: undefined },
  ]);
});

// ── 3. A flat row stays a flat row ───────────────────────────────────────────

test('a legacy row with no blocks is read under the one documented rule, nothing more', () => {
  const blocks = blocksFromFlatBody([
    '## The honest part',
    'A paragraph that happens to be short.',
    '   ',
    '- first thing',
    '- second thing',
    '> “It sold in a morning.”',
    'back to prose',
  ]);

  assert.deepEqual(blocks, [
    { kind: 'h2', text: 'The honest part' },
    { kind: 'p', text: 'A paragraph that happens to be short.' },
    { kind: 'list', items: ['first thing', 'second thing'] },
    { kind: 'quote', text: '“It sold in a morning.”', credit: undefined },
    { kind: 'p', text: 'back to prose' },
  ]);
});

test('no heading is inferred from a short line, and no list from a hyphen inside a sentence', () => {
  const blocks = blocksFromFlatBody(['Short.', 'Notes - all of them - about the lining.']);

  assert.deepEqual(blocks, [
    { kind: 'p', text: 'Short.' },
    { kind: 'p', text: 'Notes - all of them - about the lining.' },
  ]);
});

test('a credit cannot be invented for a row that never stored one', () => {
  const [quote] = blocksFromFlatBody(['> A line from the story.']);
  assert.equal(quote.kind, 'quote');
  assert.equal(quote.kind === 'quote' ? quote.credit : 'present', undefined);
});

test('a row whose body predates the JSON column is one paragraph, not a parse error', () => {
  const blocks = editorialBodyFromRow({ body_content: 'Written before the column existed.' });
  assert.deepEqual(blocks, [{ kind: 'p', text: 'Written before the column existed.' }]);
});

test('a stored row is read from its blocks when it has them', () => {
  const blocks = editorialBodyFromRow({
    body_blocks: [{ kind: 'h2', text: 'Stored' }],
    body_content: JSON.stringify(['stale flat body']),
  });
  assert.deepEqual(blocks, [{ kind: 'h2', text: 'Stored' }]);
});

// ── 4. Reading time and dek ──────────────────────────────────────────────────

test('reading time comes from the words on the page, with the desk’s own formula', () => {
  const words = Array.from({ length: 400 }, () => 'word').join(' ');
  assert.equal(readTimeMinutesFor([{ kind: 'p', text: words }]), 2);
  // 200 wpm, rounded, clamped to the API’s own 1..120 — identical to
  // readMinutesFor in the web desk, so the number the author sees is the
  // number that gets stored.
  assert.equal(readTimeMinutesFor([{ kind: 'p', text: 'one two three' }]), 1);
  // 30,000 words is 150 minutes at 200 wpm; the clamp is the API's own ceiling,
  // so what is stored can never be a number the column would reject.
  const longBody = Array.from({ length: 30_000 }, () => 'word').join(' ');
  assert.equal(readTimeMinutesFor([{ kind: 'list', items: [longBody] }]), 120);
});

test('an omitted dek falls back to the story’s own opening, never to invented copy', () => {
  const dek = excerptFromBlocks([
    { kind: 'p', text: 'The archive coat arrived with a torn lining.' },
    { kind: 'p', text: 'ignored' },
  ]);
  assert.equal(dek, 'The archive coat arrived with a torn lining.');
});

test('a heading is not treated as a summary', () => {
  const dek = excerptFromBlocks([
    { kind: 'h2', text: 'What to look for' },
    { kind: 'p', text: 'The lining is the tell.' },
  ]);
  assert.equal(dek, 'The lining is the tell.');
});

test('a long opening is cut at a boundary and marked as cut', () => {
  const long = `First sentence ends here. ${'tail '.repeat(80)}`;
  const dek = excerptFromBlocks([{ kind: 'p', text: long }]);
  assert.ok(dek.length <= 201);
  assert.ok(dek.endsWith('…'));
  assert.ok(dek.startsWith('First sentence ends here.'));
});

test('an empty story yields an empty body, not a fabricated one', () => {
  assert.deepEqual(resolveEditorialBody({ blocks: [], content: [] }), []);
  assert.equal(excerptFromBlocks([]), '');
  assert.deepEqual(flatBodyFromBlocks([]), []);
});
