/**
 * Cross-boundary text parity contract.
 *
 * The app publishes its creator text system once, in
 * `frontend/modules/thryft-media-export/src/textTypography.ts`: the editor
 * preview, the device-side export renderer and the picker all read that table.
 * The server has to read it too — it rasterises the same layers into the
 * published image and video — but it runs in another package with its own
 * dependency graph, so it holds a mirror rather than an import.
 *
 * A mirror is only safe if it is measured. This test is that measurement. It
 * fails when:
 *   - the two tables name a different face, size, leading or tracking for the
 *     same style id, so the published artifact shows text the author never set;
 *   - the server names a face no file in `assets/creator-fonts` provides, which
 *     is exactly how `bubble`, `deco` and `signature` used to fail closed with
 *     "The authored text font is unavailable";
 *   - a bundled face has no provenance record, or provenance names a file that
 *     is not there — an OFL face shipped without its licence and version.
 *
 * The frontend side of the boundary is held by
 * `frontend/src/__tests__/textFaceParityContract.test.ts`. Together they make
 * the text system one system across the two packages.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { RESOLVABLE_FACES, TEXT_BOX_DEFAULTS, TEXT_REFERENCE_WIDTH, TEXT_STYLES } from '../lib/media/textTypography.js';

const here = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(here, '..', '..');
const repoRoot = resolve(backendRoot, '..', '..');
const fontAssetsDir = join(backendRoot, 'assets', 'creator-fonts');

/** The published table, read from the source the client and the device run. */
const frontendSource = readFileSync(
  join(repoRoot, 'frontend', 'modules', 'thryft-media-export', 'src', 'textTypography.ts'),
  'utf8',
);

interface PublishedStyle { fontId: string; size: number; lineHeight: number; spacing: number }

function readPublishedTable(source: string): { referenceWidth: number; styles: Record<string, PublishedStyle> } {
  const width = source.match(/export const TEXT_REFERENCE_WIDTH = (\d+);/);
  const block = source.match(/export const TEXT_STYLES = \{([\s\S]*?)\n\} as const;/);
  if (!width || !block) throw new Error('the published text table is no longer in the shape this contract reads');
  const styles: Record<string, PublishedStyle> = {};
  for (const line of block[1]!.split('\n')) {
    const entry = line.match(
      /^\s*([a-zA-Z]+): \{ fontId: '([A-Za-z0-9_]+)', size: (\d+(?:\.\d+)?), lineHeight: (\d+(?:\.\d+)?), spacing: (-?\d+(?:\.\d+)?) \},?$/,
    );
    if (!line.trim() || line.trim().startsWith('*') || line.trim().startsWith('/')) continue;
    if (!entry) throw new Error(`the published text table has a line this contract cannot read: ${line.trim()}`);
    styles[entry[1]!] = { fontId: entry[2]!, size: Number(entry[3]), lineHeight: Number(entry[4]), spacing: Number(entry[5]) };
  }
  return { referenceWidth: Number(width[1]), styles };
}

const published = readPublishedTable(frontendSource);

const provenance: Array<{ fontId: string; sourcePackage: string; version: string; sha256: string; licenseFile: string }> =
  JSON.parse(readFileSync(join(fontAssetsDir, 'provenance.json'), 'utf8'));

function sha256(path: string) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

describe('the server mirrors the published text table exactly', () => {
  it('uses the same authoring reference width, so coordinates mean the same thing on both sides', () => {
    expect(TEXT_REFERENCE_WIDTH).toBe(published.referenceWidth);
  });

  it('names the same style ids, in the same count, with the same face and the same numbers', () => {
    expect(Object.keys(TEXT_STYLES).sort()).toEqual(Object.keys(published.styles).sort());
    for (const [id, server] of Object.entries(TEXT_STYLES)) {
      const client = published.styles[id]!;
      expect(server, `style ${id} is not the published style`).toEqual(client);
    }
  });

  it('can only ever produce a face the table or its published weight variants name', () => {
    const declared = new Set<string>(Object.values(published.styles).map((style) => style.fontId));
    for (const face of RESOLVABLE_FACES) {
      // A weight/italic variant is legal only if its base face is a published
      // style face: the escalation can deepen a face the author chose, it can
      // never introduce one the table does not carry.
      const base = face.replace(/_(Italic)$/, '').replace(/_(700Bold|600SemiBold|400Regular)$/, '');
      const reachable = declared.has(face) || [...declared].some((name) => name.startsWith(`${base}_`));
      expect(reachable, `${face} is renderable here but no published style can ask for it`).toBe(true);
    }
  });
});

describe('every face the server can draw is bundled and attributed', () => {
  const bundled = new Set(readdirSync(fontAssetsDir).filter((name) => name.endsWith('.ttf')).map((name) => name.replace(/\.ttf$/, '')));

  it('bundles a file for every face the resolver can produce', () => {
    const missing = [...RESOLVABLE_FACES].filter((face) => !bundled.has(face));
    expect(missing, `these faces are named by the text system but not shipped: ${missing.join(', ')}`).toEqual([]);
  });

  it('bundles no face the resolver would never produce', () => {
    const orphan = [...bundled].filter((face) => !RESOLVABLE_FACES.has(face));
    expect(orphan, `these font files ship with the API but no style can reach them: ${orphan.join(', ')}`).toEqual([]);
  });

  it('records every bundled face in provenance, at the hash the file actually has', () => {
    const recorded = new Map(provenance.map((entry) => [entry.fontId, entry]));
    for (const face of bundled) {
      const entry = recorded.get(face);
      expect(entry, `${face}.ttf is shipped without a provenance record`).toBeDefined();
      expect(sha256(join(fontAssetsDir, `${face}.ttf`)), `${face}.ttf does not match its recorded hash`).toBe(entry!.sha256);
    }
    for (const entry of provenance) {
      expect(bundled.has(entry.fontId), `provenance names ${entry.fontId}, which is not shipped`).toBe(true);
      expect(entry.sourcePackage, `${entry.fontId} has no source package`).toMatch(/^@expo-google-fonts\/[a-z-]+$/);
      expect(entry.version, `${entry.fontId} has no version`).toMatch(/^\d+\.\d+\.\d+$/);
      expect(exists(join(fontAssetsDir, entry.licenseFile)), `${entry.fontId} ships without its licence text`).toBe(true);
    }
  });
});

describe('the inset a text box reserves is one number, published once', () => {
  const publishedBox = frontendSource.match(
    /export const TEXT_BOX_DEFAULTS = \{ paddingX: (\d+), paddingY: (\d+), radius: (\d+) \} as const;/,
  );
  const schema = readFileSync(join(repoRoot, 'frontend', 'src', 'creator', 'core', 'projectStore', 'composition', 'layers.ts'), 'utf8');

  it('mirrors the published inset exactly, the same way the style table is mirrored', () => {
    if (!publishedBox) throw new Error('the published text-box inset is no longer in the shape this contract reads');
    expect(TEXT_BOX_DEFAULTS).toEqual({
      paddingX: Number(publishedBox[1]), paddingY: Number(publishedBox[2]), radius: Number(publishedBox[3]),
    });
  });

  it('the published inset is the value the document schema itself defaults to', () => {
    // A background created through the schema, or by the payload migration,
    // arrives carrying these numbers. If the schema's defaults moved, this
    // contract is where that would be noticed.
    expect(schema).toMatch(/radius: z\.number\(\)\.min\(0\)\.default\(4\)/);
    expect(schema).toMatch(/paddingX: z\.number\(\)\.min\(0\)\.default\(8\)/);
    expect(schema).toMatch(/paddingY: z\.number\(\)\.min\(0\)\.default\(4\)/);
    expect([TEXT_BOX_DEFAULTS.paddingX, TEXT_BOX_DEFAULTS.paddingY, TEXT_BOX_DEFAULTS.radius]).toEqual([8, 4, 4]);
  });

  it('the server text renderer names the published inset instead of keeping its own copy', () => {
    const renderer = readFileSync(join(backendRoot, 'src', 'lib', 'media', 'creatorTextRenderer.ts'), 'utf8');
    expect(renderer).toMatch(/TEXT_BOX_DEFAULTS\.paddingX/);
    expect(renderer).toMatch(/TEXT_BOX_DEFAULTS\.paddingY/);
    expect(renderer).not.toMatch(/number\(background\?\.paddingX,\s*\d+\)/);
  });
});

function exists(path: string) {
  try {
    readFileSync(path);
    return true;
  } catch {
    return false;
  }
}
