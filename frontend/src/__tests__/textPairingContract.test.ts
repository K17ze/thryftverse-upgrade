/**
 * Every size and leading pairing that a component draws has to be a pairing the
 * design system publishes, or an adjustment the code names out loud.
 *
 * The measured pattern this replaces (docs/flagship-elevation/COMPONENT-GEOMETRY-BENCHMARK-2026-10.md,
 * "text pairing" section): a style block took its font size from a role and then
 * wrote its own number for the leading - sometimes another role's leading, most
 * often something no role publishes. 87 blocks did this. The leading ended up
 * tighter than the design system in 25 of them, including a 32-point display
 * title at 1.06 times its own size and 12-point card metadata at 1.17.
 *
 * The theme already publishes both a tight pairing for single-line chrome
 * (meta 12/16, label 12/16) and a comfortable one for running copy
 * (metaCopy 12/18, bodyCopy 14/22). So the fix was to name the pair that
 * already exists rather than invent a pairing per component.
 *
 * What is allowed, deliberately:
 *   - a leading taken from a role (TypographyV2.metaCopy.lineHeight), which is
 *     how the other 1,725 blocks in the app already do it;
 *   - an adjustment written in the open (TypographyV2.metaCopy.lineHeight + 2),
 *     because the deviation is then visible in the code and reviewable;
 *   - a pairing listed in REGISTER below, which names why it is not published.
 * What is not allowed: a bare number for leading next to a size, published or
 * literal, that no role publishes as a pair.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const testFile = fileURLToPath(import.meta.url);
const SRC = path.dirname(path.dirname(testFile));
const repoRoot = path.dirname(SRC);

const walk = (dir: string, acc: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else if (/\.(ts|tsx)$/.test(entry.name)) acc.push(full);
  }
  return acc;
};

const allFiles = walk(SRC);
const themeFiles = allFiles.filter((file) => /[\\/]theme[\\/]/.test(file));
// Fixtures that describe exported artwork are data for the export pipeline, not
// chrome drawn by the app, so they are not part of this gate.
const componentFiles = allFiles.filter(
  (file) => !/[\\/]theme[\\/]/.test(file) && !/[\\/]\_\_tests__?[\\/]/.test(file) && !/\.test\.tsx?$/.test(file),
);

// Pairings the design system publishes, read out of the theme itself.
const ROLE_PAIR = /([a-zA-Z][\w]*)\s*:\s*\{[^{}]{0,400}?size:\s*(\d+(?:\.\d+)?)[^{}]{0,400}?lineHeight:\s*(\d+(?:\.\d+)?)[^{}]{0,400}?\}/g;
const published = new Map<string, { role: string; size: number; leading: number }>();
const rolesByName = new Map<string, number>();
for (const file of themeFiles) {
  const text = readFileSync(file, 'utf8');
  ROLE_PAIR.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ROLE_PAIR.exec(text)) !== null) {
    const name = match[1];
    const size = Number(match[2]);
    const leading = Number(match[3]);
    if (size < 6 || size > 60 || leading < 6 || leading > 90) continue;
    published.set(`${size}/${leading}`, { role: name, size, leading });
    rolesByName.set(name, size);
  }
}

// Pairings kept on purpose, each with the reason it is not in the scale. A new
// entry here is a design decision, not a way to make a test pass.
const REGISTER: Record<string, string> = {};

const BLOCK = /([a-zA-Z][\w]*):\s*\{[^{}]{0,700}?\}/g;
const SIZE = /fontSize:\s*(?:(\d+(?:\.\d+)?)|([A-Za-z][\w]*)\.([a-zA-Z][\w]*)\.size)/;
const LEADING = /lineHeight:\s*(?:(\d+(?:\.\d+)?)|([A-Za-z][\w]*)\.([a-zA-Z][\w]*)\.lineHeight(\s*[+\-*]\s*\d+)?)/;

const offenders: { file: string; line: number; key: string; size: number; leading: number }[] = [];
for (const file of componentFiles) {
  const text = readFileSync(file, 'utf8');
  if (!/lineHeight:\s*\d/.test(text)) continue;
  const relative = path.relative(SRC, file).replace(/\\/g, '/');

  BLOCK.lastIndex = 0;
  let block: RegExpExecArray | null;
  while ((block = BLOCK.exec(text)) !== null) {
    const body = block[0];
    const leading = LEADING.exec(body);
    if (!leading) continue;
    // A leading written as a role adjustment is allowed by design.
    if (!leading[1]) continue;
    const size = SIZE.exec(body);
    if (!size) continue;
    const literalSize = size[1] !== undefined ? Number(size[1]) : null;
    const roleSize = size[3] !== undefined ? rolesByName.get(size[3]) ?? null : null;
    const renderedSize = literalSize ?? roleSize;
    if (renderedSize === null) continue;
    const renderedLeading = Number(leading[1]);
    if (published.has(`${renderedSize}/${renderedLeading}`)) continue;
    if (REGISTER[relative]) continue;
    offenders.push({
      file: relative,
      line: text.slice(0, block.index).split('\n').length,
      key: block[1],
      size: renderedSize,
      leading: renderedLeading,
    });
  }
}

describe('text pairing comes from published pairs', () => {
  it('the theme publishes both a tight and a comfortable pairing for small text', () => {
    // The codemod that removed the hand-written pairings relied on these two
    // existing. If either is removed the mapping silently breaks.
    expect(published.get('12/16')).toBeTruthy();
    expect(published.get('12/18')).toBeTruthy();
    expect(published.get('14/22')).toBeTruthy();
  });

  it('no component pairs a size with a leading the design system does not publish', () => {
    const detail = offenders.map((offender) => `${offender.file}:${offender.line} ${offender.key} size=${offender.size} leading=${offender.leading}`).join('\n');
    expect(offenders, `unpublished size and leading pairings:\n${detail}`).toHaveLength(0);
  });

  it('every registered pairing states a reason', () => {
    for (const [file, reason] of Object.entries(REGISTER)) {
      expect(reason.length, `${file} is registered without a reason`).toBeGreaterThan(30);
      const exists = componentFiles.some((candidate) => path.relative(SRC, candidate).replace(/\\/g, '/') === file);
      expect(exists, `${file} is registered but no longer exists`).toBe(true);
    }
  });

  it('the roles the pairing depends on are still published under the same names', () => {
    for (const name of ['meta', 'metaCopy', 'body', 'bodyCopy', 'display', 'screenTitle', 'bodyStrong']) {
      expect(rolesByName.has(name), `role ${name} is no longer published in the theme`).toBe(true);
    }
  });
});
