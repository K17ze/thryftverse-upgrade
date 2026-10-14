/**
 * The hardcoded screen-reader copy class, on fixtures.
 *
 * check-i18n-usage.mjs reports a screen-reader label or hint written as a
 * literal in a file that already translates other copy, and says for each one
 * whether that wording already exists as a key the file could call. The lint
 * rule for untranslated strings is configured to exclude accessibilityLabel /
 * accessibilityHint / accessibilityValue (eslint.config.mjs), so this class is
 * invisible to it: the only thing standing between the class and a wrong number
 * is this test.
 *
 * --src points the code side at these fixtures while the catalogues stay the
 * app's real ones, so the wording-to-key half of the rule is verified against
 * the catalogue it will actually be used against. The wordings chosen here are
 * chat copy that predates this test.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const FRONTEND_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SCRIPT = join(FRONTEND_ROOT, 'scripts', 'check-i18n-usage.mjs');

/* Fixtures are built from lines so a backtick can appear inside them. */
const QUOTE = String.fromCharCode(96);

const TRANSLATING_ROW = [
  "import React from 'react';",
  "import { Pressable } from 'react-native';",
  "import { useAppTranslation } from '../../../src/i18n/useAppTranslation';",
  '',
  'export function Row({ term }: { term: string }) {',
  "  const { t } = useAppTranslation('messaging');",
  '  return (',
  '    <>',
  `      <Pressable accessibilityLabel="Open photo" onPress={() => t('messageActions.openVideo')} />`,
  `      <Pressable accessibilityLabel="View order" />`,
  `      <Pressable accessibilityLabel={t('sharedMedia.deselect')} />`,
  `      <Pressable accessibilityLabel="Toggle the pinned state of this thread" />`,
  '      <Pressable accessibilityLabel={' + QUOTE + 'Search ${term}' + QUOTE + '} />',
  '    </>',
  '  );',
  '}',
  '',
].join('\n');

/** The shape the class had to read to fix MessageBubble's receipt labels. */
const NESTED_RECEIPT = [
  "import React from 'react';",
  "import { AppIcon } from '../../../src/components/AppIcon';",
  "import { useAppTranslation } from '../../../src/i18n/useAppTranslation';",
  '',
  'export function Receipt({ status }: { status: string }) {',
  "  const { t } = useAppTranslation('messaging');",
  '  return (',
  '    <AppIcon',
  '      name="checkmark"',
  '      accessibilityLabel={',
  "        status === 'read'",
  "          ? 'Open document'",
  "          : status === 'delivered'",
  "            ? 'Open photo'",
  "            : 'Open video'",
  '      }',
  `      accessibilityHint={t('messageActions.openPhotoHint')}`,
  '    />',
  '  );',
  '}',
  '',
].join('\n');

/** A file that never translates: the class is about the files that do. */
const NEVER_TRANSLATES = [
  "import React from 'react';",
  "import { Pressable } from 'react-native';",
  '',
  'export function Quiet() {',
  '  return <Pressable accessibilityLabel="Open photo" />;',
  '}',
  '',
].join('\n');

type Finding = {
  file: string;
  line: number;
  prop: string;
  text: string;
  key: string | null;
  existsIn: string | null;
  unreachable: boolean;
};

type AuditJson = {
  filesRead: number;
  dead: unknown[];
  hardcodedAccessibilityCopy: Finding[];
  assembledAccessibilityCopy: { file: string; line: number; prop: string; text: string }[];
};

describe('the hardcoded screen-reader copy class', () => {
  let audit: AuditJson;

  beforeAll(() => {
    const dir = mkdtempSync(join(tmpdir(), 'i18n-audit-copy-'));
    writeFileSync(join(dir, 'TranslatingRow.tsx'), TRANSLATING_ROW);
    writeFileSync(join(dir, 'NestedReceipt.tsx'), NESTED_RECEIPT);
    writeFileSync(join(dir, 'NeverTranslates.tsx'), NEVER_TRANSLATES);

    const stdout = execFileSync(process.execPath, [SCRIPT, '--json', '--src', dir], {
      cwd: FRONTEND_ROOT,
      encoding: 'utf8',
    });
    audit = JSON.parse(stdout) as AuditJson;
  }, 30_000);

  it('reads only the files that already translate', () => {
    expect(audit.filesRead).toBe(2);
    const files = new Set(audit.hardcodedAccessibilityCopy.map((f) => f.file.split('/').pop()));
    expect([...files]).toEqual(
      expect.arrayContaining(['TranslatingRow.tsx', 'NestedReceipt.tsx']),
    );
    expect(audit.hardcodedAccessibilityCopy.some((f) => f.file.endsWith('NeverTranslates.tsx'))).toBe(false);
    // And the fixtures do not manufacture dead keys either.
    expect(audit.dead).toEqual([]);
  });

  it('names the key when the wording is already copy the file can call', () => {
    const byWording = new Map(audit.hardcodedAccessibilityCopy.map((f) => [f.text, f]));
    expect(byWording.get('Open photo')?.key).toBe('messageActions.openPhoto');
    expect(byWording.get('Open photo')?.existsIn).toBe('messaging');
    expect(byWording.get('View order')?.key).toBe('orders.viewOrder');
  });

  it('reads every branch of a label chosen by a condition', () => {
    const nested = audit.hardcodedAccessibilityCopy.filter((f) => f.file.endsWith('NestedReceipt.tsx'));
    expect(nested.map((f) => f.text).sort()).toEqual(['Open document', 'Open photo', 'Open video']);
    expect(nested.every((f) => f.key !== null)).toBe(true);
  });

  it('does not report a value that already comes from a translate call', () => {
    expect(audit.hardcodedAccessibilityCopy.some((f) => f.text === 'Deselect')).toBe(false);
    expect(audit.hardcodedAccessibilityCopy.some((f) => f.text === 'Opens the photo')).toBe(false);
  });

  it('says plainly when wording exists nowhere, so the fix is to write it', () => {
    const unwritten = audit.hardcodedAccessibilityCopy.find(
      (f) => f.text === 'Toggle the pinned state of this thread',
    );
    expect(unwritten).toBeTruthy();
    expect(unwritten!.key).toBeNull();
    expect(unwritten!.existsIn).toBeNull();
  });

  it('counts a label assembled at runtime as its own class', () => {
    const assembled = audit.assembledAccessibilityCopy;
    expect(assembled).toHaveLength(1);
    expect(assembled[0].text).toBe('Search ${term}');
    expect(assembled[0].prop).toBe('accessibilityLabel');
    // and not twice: an assembled label is never also reported as a literal
    expect(audit.hardcodedAccessibilityCopy.some((f) => f.text.startsWith('Search '))).toBe(false);
  });

  it('refuses a --src without a directory', () => {
    let failure: { status?: number } | null = null;
    try {
      execFileSync(process.execPath, [SCRIPT, '--json', '--src'], {
        cwd: FRONTEND_ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      failure = error as { status?: number };
    }
    expect(failure?.status).toBe(2);
  });
});
