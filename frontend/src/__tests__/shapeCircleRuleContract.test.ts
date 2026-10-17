/**
 * Shape contract: a circle is a pill.
 *
 * A circular element used to take half of its own size from the stylesheet -
 * a 44-point avatar given a 22-point corner - which joins two numbers that have
 * to be edited together: change the size and the circle silently becomes a
 * rounded square. The theme already names this shape (Radius.full in
 * theme/designTokens.ts, the pillAvatar role in theme/surfaceRadiusRules.ts), and
 * React Native clamps a corner radius to half the smaller side, so the token
 * renders the same circle at the same size.
 *
 * The gate is a scan of the app's own stylesheets. It fails with the file and the
 * line, because a rule that cannot be pointed at is not a rule.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const testFile = fileURLToPath(import.meta.url);
const SRC = path.dirname(path.dirname(testFile));
const repoRoot = path.dirname(SRC);

const designTokens = readFileSync(path.join(SRC, 'theme', 'designTokens.ts'), 'utf8');
const shapeRules = readFileSync(path.join(SRC, 'theme', 'surfaceRadiusRules.ts'), 'utf8');

const walk = (dir: string, acc: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else if (/\.(ts|tsx)$/.test(entry.name)) acc.push(full);
  }
  return acc;
};

const SIZE_RE = /(width|height|minWidth|minHeight|size):\s*(\d+(?:\.\d+)?)/g;
const RADIUS_RE = /borderRadius:\s*(\d+(?:\.\d+)?)\s*(?:\/\s*2)?/g;

type HalvedCircle = { file: string; line: number; text: string };

const findHalvedCircles = (): HalvedCircle[] => {
  const found: HalvedCircle[] = [];
  for (const file of walk(SRC)) {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const matches = line.match(RADIUS_RE) ?? [];
      if (matches.length !== 1) continue;
      const literal = matches[0];
      const declared = Number(/(\d+(?:\.\d+)?)/.exec(literal)?.[1]);
      if (!Number.isFinite(declared)) continue;
      const writtenAsDivision = /\bborderRadius:\s*\d+(?:\.\d+)?\s*\/\s*2\b/.test(line);

      const window = lines.slice(Math.max(0, i - 8), Math.min(lines.length, i + 4)).join('\n');
      const sizes: number[] = [];
      SIZE_RE.lastIndex = 0;
      let sizeMatch: RegExpExecArray | null;
      while ((sizeMatch = SIZE_RE.exec(window)) !== null) sizes.push(Number(sizeMatch[2]));

      const halvedFromOwnSize = sizes.some((size) => Math.abs(size / 2 - declared) < 0.01);
      if (writtenAsDivision || halvedFromOwnSize) {
        found.push({ file: file.slice(repoRoot.length + 1), line: i + 1, text: line.trim().slice(0, 140) });
      }
    }
  }
  return found;
};

describe('shape contract - circles come from the shape system', () => {
  it('no stylesheet draws a circle by halving an element size', () => {
    const found = findHalvedCircles();
    expect(
      found.map((site) => `${site.file}:${site.line}  ${site.text}`).join('\n'),
      'a circular element must use Radius.full instead of half of its own width or height',
    ).toBe('');
  });

  it('the shape system documents the rule it expects components to follow', () => {
    expect(shapeRules).toContain('CIRCLE RULE - a circle is a pill');
    expect(shapeRules).toContain('export const CIRCLE_SHAPE_TOKEN = Radius.full;');
    expect(designTokens).toContain('full: 999');
  });

  it('the pill shape stays the same value the role table publishes', () => {
    expect(shapeRules).toContain('pillAvatar: Radius.full');
    expect(shapeRules).toContain('MAX_NON_AVATAR_RADII_PER_VIEWPORT = 2');
  });

  it('the surfaces that used to halve their size now name the shape', () => {
    const migrated = [
      'src/components/chat/ForwardSheet.tsx',
      'src/components/common/AppIconButton.tsx',
      'src/components/groupchat/GroupInfoHero.tsx',
      'src/components/groupchat/GroupMemberRow.tsx',
      'src/components/groupchat/GroupMediaStrip.tsx',
      'src/components/groupchatinfo/EditGroupMediaSection.tsx',
      'src/components/SyncStatusBadge.tsx',
      'src/components/coown/asset-detail/AssetMarketSection.tsx',
      'src/components/orders/OrderSaleReceiptSection.tsx',
      'src/creator/poster/PosterComposerStyles.ts',
    ];
    for (const relative of migrated) {
      const source = readFileSync(`${repoRoot}/${relative}`, 'utf8');
      expect(source, `${relative} should take the circle shape from Radius.full`).toContain('borderRadius: Radius.full');
    }
  });
});
