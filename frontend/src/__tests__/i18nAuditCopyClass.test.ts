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

/**
 * A file whose only reachable namespace is the flat table in src/i18n/index.ts.
 * Its keys resolve, and the wording its label hardcodes exists in a catalogue it
 * cannot see - which is the mechanical reason a screen looks like it has
 * untranslatable copy.
 */
const LEGACY_ONLY = [
  "import React from 'react';",
  "import { Pressable, Text } from 'react-native';",
  "import { t } from '../../../src/i18n';",
  '',
  'export function LegacyRow() {',
  '  return (',
  '    <Pressable',
  `      accessibilityLabel="Close picker"`,
  `      onPress={() => t('aiListing.a11y.closePicker')}>`,
  `      <Text>{t('listing.create.brand')}</Text>`,
  '    </Pressable>',
  '  );',
  '}',
  '',
].join('\n');

/**
 * A file whose translate function is bound under a short name because the file also
 * imports a second one. The app does this in the settings and my-profile screens
 * (`const { t: ts } = useAppTranslation('settings')`). Every call in it is
 * translated, and a scanner that knows only `t(` sees a file that never translates.
 */
const ALIAS_ONLY = [
  "import React from 'react';",
  "import { Pressable } from 'react-native';",
  "import { useAppTranslation } from '../../../src/i18n/useAppTranslation';",
  '',
  'export function AliasedRow() {',
  "  const { t: ts } = useAppTranslation('settings');",
  '  return (',
  "    <Pressable accessibilityLabel={ts('rows.deleteAccount')} onPress={() => ts('rows.deleteAccountSubtitle')} />",
  '  );',
  '}',
  '',
].join('\n');

/**
 * A file part-way through the move: the flat-table helper for the copy that has not
 * been written yet, the namespace hook for the copy that has. Both mechanisms in one
 * file is what an in-progress migration looks like, and the plan has to keep counting
 * what is left rather than lose the file from sight.
 */
const MID_MIGRATION = [
  "import React from 'react';",
  "import { Pressable } from 'react-native';",
  "import { t } from '../../../src/i18n';",
  "import { useAppTranslation } from '../../../src/i18n/useAppTranslation';",
  '',
  'export function HalfMoved() {',
  "  const { t: tr } = useAppTranslation('listing');",
  '  return (',
  "    <Pressable onPress={() => t('aiListing.a11y.closePicker')} accessibilityLabel={tr('create.brand')} />",
  '  );',
  '}',
  '',
].join('\n');

/**
 * The same mid-migration file after the leftover is named: the flat-table helper is
 * imported as legacyT so every call still reading it says so out loud. A reachability
 * test that only knows calls written t( would report those keys as resolving nowhere -
 * the opposite of the truth - and the audit would fail on a file that improved.
 */
const MID_MIGRATION_MARKED = [
  "import React from 'react';",
  "import { Pressable } from 'react-native';",
  "import { t as legacyT } from '../../../src/i18n';",
  "import { useAppTranslation } from '../../../src/i18n/useAppTranslation';",
  '',
  'export function HalfMovedMarked() {',
  "  const { t } = useAppTranslation('listing');",
  '  return (',
  "    <Pressable onPress={() => legacyT('aiListing.a11y.closePicker')} accessibilityLabel={t('create.brand')} />",
  '  );',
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
  reachableIn: string[];
};

type AuditJson = {
  filesRead: number;
  dead: unknown[];
  hardcodedAccessibilityCopy: Finding[];
  assembledAccessibilityCopy: { file: string; line: number; prop: string; text: string }[];
  filesReadingOnlyTheLegacyCatalogue: string[];
  duplicateUntranslatedCopy: { key: string; file: string; namespace: string; translateAs: string }[];
  legacyMigrationPlan: {
    file: string;
    asks: number;
    repointable: number;
    needsCopyWritten: number;
    midMigration: boolean;
  }[];
};

describe('the hardcoded screen-reader copy class', () => {
  let audit: AuditJson;

  beforeAll(() => {
    const dir = mkdtempSync(join(tmpdir(), 'i18n-audit-copy-'));
    writeFileSync(join(dir, 'TranslatingRow.tsx'), TRANSLATING_ROW);
    writeFileSync(join(dir, 'NestedReceipt.tsx'), NESTED_RECEIPT);
    writeFileSync(join(dir, 'NeverTranslates.tsx'), NEVER_TRANSLATES);
    writeFileSync(join(dir, 'LegacyOnly.tsx'), LEGACY_ONLY);
    writeFileSync(join(dir, 'AliasOnly.tsx'), ALIAS_ONLY);
    writeFileSync(join(dir, 'MidMigration.tsx'), MID_MIGRATION);
    writeFileSync(join(dir, 'MidMigrationMarked.tsx'), MID_MIGRATION_MARKED);

    const stdout = execFileSync(process.execPath, [SCRIPT, '--json', '--src', dir], {
      cwd: FRONTEND_ROOT,
      encoding: 'utf8',
    });
    audit = JSON.parse(stdout) as AuditJson;
  }, 30_000);

  it('reads only the files that already translate', () => {
    // 6 = the two that call t() through a hook, the one that calls the module-level
    // t, the one whose hook result is bound as ts, and the two mid-migration forms.
    // NeverTranslates.tsx holds the same literal and is skipped.
    expect(audit.filesRead).toBe(6);
    const files = new Set(audit.hardcodedAccessibilityCopy.map((f) => f.file.split('/').pop()));
    expect([...files]).toEqual(
      expect.arrayContaining(['TranslatingRow.tsx', 'NestedReceipt.tsx']),
    );
    expect(audit.hardcodedAccessibilityCopy.some((f) => f.file.endsWith('NeverTranslates.tsx'))).toBe(false);
    // And the fixtures do not manufacture dead keys either.
    expect(audit.dead).toEqual([]);
  });

  it('names a file that can only see the legacy catalogue, and the copy it cannot reach', () => {
    expect(audit.filesReadingOnlyTheLegacyCatalogue.map((f) => f.split('/').pop())).toEqual(['LegacyOnly.tsx']);

    // Its label hardcodes wording that the shared catalogue does hold. The audit
    // says both halves: the key, and that this file cannot reach it.
    const finding = audit.hardcodedAccessibilityCopy.find(
      (f) => f.file.endsWith('LegacyOnly.tsx') && f.text === 'Close picker',
    );
    expect(finding).toBeTruthy();
    expect(finding!.key).toBe('common:accessibility.closePicker');
    expect(finding!.unreachable).toBe(true);
    expect(finding!.reachableIn).toEqual(['translation']);
  });

  it('names a key that carries its own namespace in its name, and the form that gets the translated copy', () => {
    // t('listing.create.brand') resolves through the legacy table. The same
    // string is also kept, translated, as namespace listing / key create.brand.
    const duplicates = audit.duplicateUntranslatedCopy.filter((r) => r.file.endsWith('LegacyOnly.tsx'));
    expect(duplicates.map((r) => r.translateAs)).toEqual(['listing:create.brand']);
    expect(duplicates[0].namespace).toBe('listing');

    // It is not a broken lookup, and the audit must not report it as one.
    expect(audit.dead).toEqual([]);
  });

  it('follows a translate function bound under another name', () => {
    // ts('rows.deleteAccount') is translated copy. Reporting it as hardcoded English
    // is how the settings and my-profile screens were misread for the whole campaign.
    const fromAlias = audit.hardcodedAccessibilityCopy.filter((f) => f.file.endsWith('AliasOnly.tsx'));
    expect(fromAlias).toEqual([]);

    // The file is still read, and its keys are still checked: a name the scanner
    // does not know is not a licence to stop looking.
    const aliased = audit.hardcodedAccessibilityCopy.find((f) => f.file.endsWith('AliasOnly.tsx'));
    expect(aliased).toBeUndefined();
    expect(audit.dead.map((d) => (d as { key: string }).key)).not.toContain('rows.deleteAccount');
  });

  it('keeps a file that is part-way through the move in the plan', () => {
    // It reaches a namespaced catalogue now, so it is no longer legacy-only...
    expect(audit.filesReadingOnlyTheLegacyCatalogue.some((f) => f.endsWith('MidMigration.tsx'))).toBe(false);

    // ...and the copy it still asks the flat table for is still counted, with the
    // file marked as mid-migration rather than silently dropped from the work.
    const row = audit.legacyMigrationPlan.find((r) => r.file.endsWith('MidMigration.tsx'));
    expect(row).toBeTruthy();
    expect(row!.asks).toBe(1);
    expect(row!.repointable).toBe(0);
    expect(row!.needsCopyWritten).toBe(1);
    expect(row!.midMigration).toBe(true);
  });

  it('reads a leftover imported under a name, not only one imported as t', () => {
    // legacyT('aiListing.a11y.closePicker') is the same lookup as t(...) with the same
    // reachability. A scanner that only knows t( would call it a key that resolves
    // nowhere and fail the gate on a file that has improved.
    const marked = audit.legacyMigrationPlan.find((r) => r.file.endsWith('MidMigrationMarked.tsx'));
    expect(marked).toBeTruthy();
    expect(marked!.asks).toBe(1);
    expect(marked!.midMigration).toBe(true);
    expect(audit.filesReadingOnlyTheLegacyCatalogue.some((f) => f.endsWith('MidMigrationMarked.tsx'))).toBe(false);

    // Its translated label is not reported as hardcoded either: the alias is known to
    // the accessibility scan as well as the key scan.
    expect(audit.hardcodedAccessibilityCopy.some((f) => f.file.endsWith('MidMigrationMarked.tsx'))).toBe(false);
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
