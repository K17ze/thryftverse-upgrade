/**
 * Moodboard sheet copy contract.
 *
 * The four sheets mounted from the moodboard editor chrome (collaborators,
 * comments, version history, conflict resolution) used to carry their titles,
 * actions and state copy as English literals inside the component files —
 * while the editor screen around them already resolved every string through
 * the moodboard catalogue, and the catalogue block for these sheets had been
 * authored but never wired. A sheet that reads in one language beside an
 * editor that reads in the reader's is the exact split this repo's locale
 * contract family (privacySettingsCopyContract, effectsSurfaceLocaleContract)
 * exists to prevent.
 *
 * This guard names the catalogue keys and checks both halves of the wiring:
 * the catalogue answers them, and the sheet files reference the keys instead
 * of restating the words.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { namespaceT, setI18nLocale } from '../i18n/i18n';

const SHEETS = {
  collaborators: 'MoodboardCollaboratorSheet.tsx',
  comments: 'MoodboardCommentsSheet.tsx',
  versions: 'MoodboardVersionHistorySheet.tsx',
  conflict: 'MoodboardConflictCompareSheet.tsx',
  settings: 'MoodboardSettingsSheet.tsx',
} as const;

const readSheet = (file: string) =>
  fs.readFileSync(path.resolve(__dirname, '../components', file), 'utf8');

describe('Moodboard editor sheet copy contract', () => {
  it('resolves every sheet string through the moodboard catalogue', async () => {
    await setI18nLocale('en');
    const mb = namespaceT('moodboard');

    // The catalogue answers the keys the sheets reference — the thing the old
    // English literals were only ever standing in for.
    expect(mb('sheets.collaborators')).toBe('Collaborators');
    expect(mb('sheets.comments')).toBe('Comments');
    expect(mb('sheets.versions')).toBe('Version history');
    expect(mb('sheets.conflictTitle')).toBe('Resolve conflict');
    expect(mb('sheets.roleOwner')).toBe('Owner');
    expect(mb('sheets.roleEditor')).toBe('Editor');
    expect(mb('sheets.restoreMessage', { revision: 3 })).toContain('revision 3');
    expect(mb('sheets.itemCount', { count: 2 })).toBe('2 items');

    // The board settings sheet (name / description / visibility) resolves
    // its whole vocabulary — labels, the visibility pair, the scope hints
    // and the failure line — through the same catalogue.
    expect(mb('sheets.boardSettings')).toBe('Board settings');
    expect(mb('sheets.settingsName')).toBe('Name');
    expect(mb('sheets.settingsVisibilityPublic')).toBe('Public');
    expect(mb('sheets.settingsVisibilityPrivate')).toBe('Private');
    expect(mb('sheets.settingsPublicHint')).toContain('Anyone');
    expect(mb('sheets.settingsPrivateHint')).toContain('Only you');
    expect(mb('sheets.settingsSaveFailed')).toBe('Changes weren’t saved. Try again.');
    // The shared Save/Cancel verbs come from the common catalogue, not a
    // moodboard-local copy of them.
    expect(mb('common:buttons.save')).toBe('Save');
    expect(mb('common:buttons.cancel')).toBe('Cancel');
  });

  it('every sheet imports the catalogue and titles itself from a key', () => {
    for (const [name, file] of Object.entries(SHEETS)) {
      const content = readSheet(file);
      expect(content, `${name} must resolve copy via the catalogue`).toContain(
        "useAppTranslation('moodboard')",
      );
      // No hardcoded sheet title / placeholder / a11y literal survives.
      expect(content, `${name} must not carry a literal sheet title`).not.toMatch(
        /title="[A-Z][a-z]+[^"]*"/,
      );
      expect(content, `${name} must not carry a literal placeholder`).not.toMatch(
        /placeholder="[A-Z][a-z]+/,
      );
    }
  });
});