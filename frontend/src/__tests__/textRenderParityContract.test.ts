/**
 * Text-render parity contract: a document feature is read from the document.
 *
 * Four renderers draw one text layer in this repository:
 *   - the canvas the user composes on     frontend/src/creator/canvas/layers/TextLayerContent.tsx
 *   - the sheet the user edits in         frontend/src/creator/tools/text/InlineTextEditor.tsx
 *   - the on-device export                frontend/modules/thryft-media-export/src/textRenderer.ts
 *   - the server render on publish        backend/api/src/lib/media/creatorTextRenderer.ts
 * Two of them used to treat a flag that lives on the text payload —
 * `underline` — as available only to layers that carry an authoring record,
 * so a document produced by import or by migration showed an underline while
 * it was being edited and on publish, and lost it on the canvas and in the
 * exported frame. The same mistake earlier in this campaign gated `layer.scale`
 * on authorship and made an exported frame draw a scaled box with unscaled
 * glyphs (fixed in a1167ff0).
 *
 * The rule the contract holds: `fontReferenceWidth` is an input to
 * `resolveTextTypography`, which is where the legacy-versus-authored split is
 * allowed to exist. It is not a gate that switches a document feature off in
 * a renderer. `TEXT_RENDERER_FILES` is exhaustive on purpose — adding a fifth
 * renderer means adding it here, and the test says so rather than missing it.
 *
 * What this test does not claim: it reads source text. The behaviour it
 * describes is proved for the export path by
 * frontend/src/creator/export/__tests__/imageExportRendering.test.ts and for
 * the server path by backend/api/src/__tests__/creatorTextRenderer.test.ts.
 * The canvas path has no device here, so it is held by this contract and by
 * nothing stronger.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const testFile = fileURLToPath(import.meta.url);
const repoRoot = path.resolve(path.dirname(testFile), '..', '..', '..');
const read = (relative: string) => readFileSync(path.join(repoRoot, relative), 'utf8');

/** Every place in this repository that draws a document's text. */
const TEXT_RENDERER_FILES = [
  'frontend/src/creator/canvas/layers/TextLayerContent.tsx',
  'frontend/src/creator/tools/text/InlineTextEditor.tsx',
  'frontend/modules/thryft-media-export/src/textRenderer.ts',
  'backend/api/src/lib/media/creatorTextRenderer.ts',
] as const;

/**
 * A gate that reads as "this document feature applies only to authored
 * layers". The authoring width is legitimate as a resolver argument and as a
 * legacy-only fallback for the retired `textEffect` mirrors; it is not
 * legitimate in front of a field the text payload owns.
 */
const AUTHORED_ONLY_GATE = /fontReferenceWidth\s*!==\s*undefined\s*&&\s*[^\n]*\b(underline|bold|italic|stroke|shadow|background|alignment|letterSpacing|lineHeight|fontSize)\b/g;

describe('a text renderer may not gate a document feature on authorship', () => {
  it('names every renderer that draws document text, so the list cannot drift silently', () => {
    for (const file of TEXT_RENDERER_FILES) {
      const source = read(file);
      expect(source, `${file} no longer looks like a text renderer`).toMatch(/textDecorationLine|underline|TextDecoration|underline="single"/);
    }
    // The resolver is the one place the split is allowed to live, and it is
    // not in the renderer list.
    expect(read('frontend/modules/thryft-media-export/src/textTypography.ts'))
      .toMatch(/payload\.fontReferenceWidth !== undefined/);
  });

  it('no renderer turns a payload-owned flag off because the layer was never authored', () => {
    const offenders: string[] = [];
    for (const file of TEXT_RENDERER_FILES) {
      const source = read(file);
      for (const match of source.matchAll(AUTHORED_ONLY_GATE)) {
        const line = source.slice(0, match.index).split(/\r?\n/).length;
        offenders.push(`${file}:${line} ${match[0].trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the underline the schema publishes is read from the payload by all four', () => {
    const canvas = read('frontend/src/creator/canvas/layers/TextLayerContent.tsx');
    const editor = read('frontend/src/creator/tools/text/InlineTextEditor.tsx');
    const device = read('frontend/modules/thryft-media-export/src/textRenderer.ts');
    const server = read('backend/api/src/lib/media/creatorTextRenderer.ts');

    expect(canvas).toMatch(/textDecorationLine: payload\.underline \? 'underline' : 'none'/);
    expect(editor).toMatch(/textDecorationLine: payload\.underline \? 'underline' : 'none'/);
    expect(device).toMatch(/decoration: p\.underline \? TextDecoration\.Underline : TextDecoration\.NoDecoration/);
    expect(server).toMatch(/p\.underline \? ' underline="single"' : ''/);

    // And the field really is owned by the text payload, not by an authoring
    // record, which is why none of the four may gate it.
    expect(read('frontend/src/creator/core/projectStore/composition/layers.ts'))
      .toMatch(/underline: z\.boolean\(\)\.optional\(\)/);
  });
});

/**
 * The inset reserved between a text layer's box edge and the glyphs laid out
 * inside it is subtracted from the box to get the width a paragraph wraps to.
 * Three renderers each had their own copy — 12/8 on the canvas, 10/6 in the
 * on-device export, 10/6 on the server — so one caption with nothing behind
 * it (no `background`, the ordinary case) broke across different lines
 * depending on which renderer drew it. The published value is the one the
 * document schema already defaults to, and the migration that turns a legacy
 * `backgroundColor` into a `background` already writes.
 */
describe('the inset a text box reserves is published once', () => {
  const shared = read('frontend/modules/thryft-media-export/src/textTypography.ts');
  const device = read('frontend/modules/thryft-media-export/src/textRenderer.ts');
  const fit = read('frontend/src/creator/core/projectStore/composition/textLayerFit.ts');
  const canvas = read('frontend/src/creator/canvas/layers/TextLayerContent.tsx');

  it('publishes one inset, at the value the document schema itself defaults to', () => {
    expect(shared).toMatch(/export const TEXT_BOX_DEFAULTS = \{ paddingX: 8, paddingY: 4, radius: 4 \} as const;/);
    const schema = read('frontend/src/creator/core/projectStore/composition/layers.ts');
    expect(schema).toMatch(/radius: z\.number\(\)\.min\(0\)\.default\(4\)/);
    expect(schema).toMatch(/paddingX: z\.number\(\)\.min\(0\)\.default\(8\)/);
    expect(schema).toMatch(/paddingY: z\.number\(\)\.min\(0\)\.default\(4\)/);
    // And the migration that gives a legacy caption a background writes the
    // same numbers, so a historical document is not a special case.
    expect(read('frontend/src/creator/core/projectStore/composition/migrations.ts'))
      .toMatch(/radius: 4,\s*\n\s*paddingX: 8,\s*\n\s*paddingY: 4,/);
  });

  it('no renderer keeps a private copy of it', () => {
    expect(device).toMatch(/p\.background\?\.paddingX \?\? TEXT_BOX_DEFAULTS\.paddingX/);
    expect(device).toMatch(/p\.background\?\.paddingY \?\? TEXT_BOX_DEFAULTS\.paddingY/);
    expect(device).toMatch(/p\.background\?\.radius \?\? TEXT_BOX_DEFAULTS\.radius/);
    expect(fit).toMatch(/export const TEXT_LAYER_PAD_X = TEXT_BOX_DEFAULTS\.paddingX/);
    expect(fit).toMatch(/export const TEXT_LAYER_PAD_Y = TEXT_BOX_DEFAULTS\.paddingY/);
    // The canvas draws with the same inset the commit-time fit sizes the box
    // with, and still lets the document override it per layer.
    expect(canvas).toMatch(/TEXT_LAYER_PAD_X \* unitScale/);
    expect(canvas).toMatch(/payload\.background\.paddingX \* unitScale/);
    for (const [name, source] of [['export renderer', device], ['fit helper', fit]] as const) {
      const own = source.match(/padding[XY] \?\? \d+/g) ?? [];
      expect(own, `${name} carries its own inset literal again: ${own.join(', ')}`).toEqual([]);
    }
  });

  it('the server renderer that publishes the document keeps the same inset', () => {
    // Read from this contract rather than from the server's own parity test,
    // so the rule holds even if that test is reworked. The server may name the
    // published constant or state the published numbers, but it may not carry
    // a third copy of them.
    const server = read('backend/api/src/lib/media/creatorTextRenderer.ts');
    const namesIt = /TEXT_BOX_DEFAULTS\.paddingX/.test(server);
    const numbers = [...server.matchAll(/number\(background\?\.paddingX,\s*(\d+)\)/g)].map((m) => Number(m[1]));
    expect(namesIt || numbers, 'the server text renderer neither names the published inset nor states it').toBe(true);
    if (!namesIt) expect(numbers).toEqual([8]);
  });
});
