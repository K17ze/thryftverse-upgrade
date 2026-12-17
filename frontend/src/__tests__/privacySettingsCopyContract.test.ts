/**
 * The privacy & safety settings screen: a contract over what it can say.
 *
 * A settings surface is where a person goes to be told what is true about their
 * account. Three properties matter here and none of them are style:
 *
 * 1. Every sentence it renders must be reachable from the catalogue. This screen
 *    used to hold 27 hand-written strings while already calling t() for one of
 *    them, so a reader in any of thirteen locales got English for the parts that
 *    decide whether their shop is findable or their profile is private.
 * 2. A row must describe the state it is in. "Show when you're online and
 *    active" describes a switch; the reader needs to know what their account is
 *    currently doing to anyone else.
 * 3. Nothing may assert a state the app does not hold. The screen used to print
 *    "N of 4 protections active" — an aggregate built from four controls, one of
 *    which (two-factor) is not on this screen and cannot be changed from it, and
 *    whose count therefore asked the reader to trust a number they could not act
 *    on. The account-health summary is owned by SettingsHealthPills on the
 *    Settings index; a second, weaker copy of it here is what made the screen
 *    look assessed rather than actually assessed.
 *
 * The checks below are structural for the same reason the data-privacy contract
 * is: they fail when the copy or the state disappears, not when a test's
 * expectation was rewritten.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const SCREEN = read('../screens/PrivacySettingsScreen.tsx');

const en = JSON.parse(read('../i18n/locales/en.json'));

const HOOK_NAMESPACE = 'settings';

const resolveKey = (raw: string): boolean => {
  const colon = raw.indexOf(':');
  const askedNamespace = colon > 0 ? raw.slice(0, colon) : HOOK_NAMESPACE;
  const key = colon > 0 ? raw.slice(colon + 1) : raw;
  const catalogue = (en as Record<string, unknown>)[askedNamespace];
  if (!catalogue) return false;
  return key.split('.').reduce<unknown>((node, part) => {
    if (node && typeof node === 'object') return (node as Record<string, unknown>)[part];
    return undefined;
  }, catalogue) !== undefined;
};

const textOf = (raw: string): unknown => {
  const colon = raw.indexOf(':');
  const askedNamespace = colon > 0 ? raw.slice(0, colon) : HOOK_NAMESPACE;
  const key = colon > 0 ? raw.slice(colon + 1) : raw;
  return key.split('.').reduce<unknown>(
    (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
    (en as Record<string, unknown>)[askedNamespace],
  );
};

const askedKeys = (): string[] => {
  const out = new Set<string>();
  const pattern = /\bt\(\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\s*[,)]/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(SCREEN))) out.add(match[1].slice(1, -1));
  // Safety guidance is held as key names and resolved through t(tipKey); those
  // keys are part of the contract too.
  const keyArray = /const SAFETY_TIPS = \[([\s\S]*?)\] as const/.exec(SCREEN);
  if (keyArray) {
    for (const literal of keyArray[1].match(/'([^']+)'/g) ?? []) out.add(literal.slice(1, -1));
  }
  return [...out];
};

describe('privacy & safety settings copy contract', () => {
  it('every sentence it can render resolves in a catalogue the screen can reach', () => {
    const asked = askedKeys();
    const unresolvable = asked.filter((key) => !resolveKey(key));
    expect(unresolvable).toEqual([]);
    // Not a guard over nothing: this screen has to say a great deal.
    expect(asked.length).toBeGreaterThanOrEqual(25);
  });

  it('holds no visible copy written as a literal', () => {
    const literals: string[] = [];
    for (const prop of ['title', 'subtitle', 'label', 'accessibilityLabel', 'accessibilityHint', 'placeholder']) {
      const pattern = new RegExp(`${prop}=(["'])(?!\${)[^"']*\\1`, 'g');
      for (const match of SCREEN.match(pattern) ?? []) {
        const value = match.split('=').slice(1).join('=').slice(1, -1);
        if (value.trim().length > 0) literals.push(`${prop}=${value}`);
      }
    }
    expect(literals).toEqual([]);
    // No toast shown as a bare sentence, and no sentence assembled from pieces
    // a translator would have to reverse-engineer.
    expect(SCREEN).not.toMatch(/\bshow\(\s*['"`]/);
    expect(SCREEN).not.toMatch(/>[A-Za-z][A-Za-z0-9'’ .,-]{3,}</);
    expect(SCREEN).not.toMatch(/`[^`]*[A-Za-z]{4,}[^`]*\$\{/);
  });

  it('describes what each control currently does, not what the control is for', () => {
    for (const key of ['rows.privateProfileEnabled', 'rows.privateProfileDisabled', 'rows.activityStatusEnabled',
      'rows.activityStatusDisabled', 'rows.searchVisibilityEnabled', 'rows.searchVisibilityDisabled']) {
      const value = textOf(`settings:privacySettings.${key}`);
      expect(typeof value).toBe('string');
      // An Enabled/Disabled pair that says the same thing is not a state.
      expect(String(value).length).toBeGreaterThan(20);
    }
    expect(textOf('settings:privacySettings.rows.privateProfileEnabled')).not.toEqual(textOf('settings:privacySettings.rows.privateProfileDisabled'));
    expect(textOf('settings:privacySettings.rows.activityStatusEnabled')).not.toEqual(textOf('settings:privacySettings.rows.activityStatusDisabled'));
    expect(textOf('settings:privacySettings.rows.searchVisibilityEnabled')).not.toEqual(textOf('settings:privacySettings.rows.searchVisibilityDisabled'));
    // And the screen really does choose between them by the value it holds.
    for (const key of ['privateProfileEnabled', 'activityStatusEnabled', 'searchVisibilityEnabled']) {
      expect(SCREEN).toContain(`t('privacySettings.rows.${key}')`);
    }
  });

  it('describes the private-profile gate the app actually holds, not an approval mechanic', () => {
    // Property 3 applied to the catalogue itself. There is no follow-approval
    // flow anywhere in the backend — user_follows has no pending or approved
    // state — and the private-profile gate withholds social content (looks,
    // boards, the follower graph) while listings stay visible under the
    // commerce obligation. Copy that says "approved followers" asserts a state
    // the app does not hold, and hides what the toggle really does from the
    // owner deciding on the department's most trust-sensitive setting.
    const enabled = String(textOf('settings:privacySettings.rows.privateProfileEnabled'));
    expect(enabled).not.toMatch(/approved/i);
    // The copy names the real gate: the withheld surfaces and the
    // commerce-obligated ones that stay visible.
    expect(enabled).toMatch(/Looks/i);
    expect(enabled).toMatch(/Boards/i);
    expect(enabled).toMatch(/follower/i);
    expect(enabled).toMatch(/listings stay visible/i);
    // The same fabricated mechanic must not survive in the profile's gated
    // empty states — they name the follower boundary, never an approval queue.
    for (const key of ['states.gatedLooksTitle', 'states.gatedBoardsTitle']) {
      const value = String(textOf(`profile:${key}`));
      expect(value).not.toMatch(/approved/i);
      expect(value).toMatch(/followers/i);
    }
  });

  it('carries no aggregate that the reader cannot act on', () => {
    expect(SCREEN).not.toMatch(/posture/i);
    expect(SCREEN).not.toMatch(/protections active/);
    expect(SCREEN).not.toMatch(/activeCount|postureItems/);
    // Two-factor is a real control with a real screen. It is not counted here,
    // and it is not offered here either, because the Settings index owns it.
    expect(SCREEN).not.toMatch(/twoFactor|2FA/);
  });

  it('reuses the away vocabulary instead of writing a second description of a paused shop', () => {
    expect(SCREEN).toContain("t('myProfile:holiday.sheet.statusPausedUntil'");
    expect(SCREEN).toContain("t('myProfile:holiday.sheet.statusPaused')");
    expect(SCREEN).toContain("t('myProfile:holiday.sheet.statusEnded')");
    expect(SCREEN).toContain("t('myProfile:holiday.sheet.returnDateEmpty')");
    // The one thing this screen does add is what the control does when it is
    // off, which no other surface has a reason to say.
    expect(SCREEN).toContain("t('privacySettings.rows.holidayModeDisabled')");
    const own = Object.keys((textOf('settings:privacySettings') as Record<string, unknown>)).sort();
    expect(own).toContain('rows');
    expect(own).toContain('sections');
  });

  it('reports a rejected write instead of letting a switch slide back', () => {
    // Every path that persists through the store handles the failure the store
    // hands back, and names which kind of failure it was: a request never sent,
    // an answer that never came, and a refusal are three different things for
    // the reader to act on.
    expect(SCREEN.match(/try \{[\s\S]{0,60}?await updateAccountPreferences\(/g) ?? []).toHaveLength(3);
    expect(SCREEN.match(/classifyMutationFailure\(/g) ?? []).toHaveLength(2);
    expect(SCREEN).toContain("t('myProfile:holiday.saveFailed')");
    expect(SCREEN).toContain("t('myProfile:holiday.mutation.offline')");
    expect(SCREEN).toContain("t('myProfile:holiday.mutation.unconfirmed')");
    expect(SCREEN).toContain("t('privacySettings.toast.privateProfileFailed')");
    expect(SCREEN).toContain("t('privacySettings.mutation.offline')");
    expect(SCREEN).toContain("t('privacySettings.mutation.unconfirmed')");
    expect(SCREEN).toContain("t('privacySettings.toast.activityStatusFailed')");
    expect(SCREEN).toContain("t('privacySettings.toast.searchVisibilityFailed')");
  });

  it('says what is unavailable when the account read fails, where it would have been shown', () => {
    expect(SCREEN).toContain("t('privacySettings.rows.unavailableTitle')");
    const detail = String(textOf('settings:privacySettings.rows.unavailableDetail'));
    // The failure names the two controls it affects; a generic "something went
    // wrong" would leave the reader guessing which of five rows to distrust.
    expect(detail).toMatch(/Activity status/);
    expect(detail).toMatch(/search visibility/i);
    expect(detail).toMatch(/Your other settings are unchanged/i);
    // The rows that depend on it stop offering a value while they cannot answer.
    expect(SCREEN).toContain('syncing={activityStatusSyncing || awaitingServer}');
    expect(SCREEN).toContain('syncing={searchVisibilitySyncing || awaitingServer}');
    expect(SCREEN).toContain('disabled={fetchError}');
    expect(SCREEN).toContain("t('common:buttons.retry')");
  });

  it('keeps every destination this screen has always led to', () => {
    for (const route of ["navigate('ChatSettings')", "navigate('BlockedUsers')", "navigate('DataPrivacy')"]) {
      expect(SCREEN).toContain(route);
    }
    expect(SCREEN).toContain("t('rows.chatPrivacy')");
    expect(SCREEN).toContain("t('rows.dataPrivacy')");
    expect(SCREEN).toContain("t('rows.privacyPolicy')");
    expect(SCREEN).toContain("t('rows.termsOfService')");
    expect(SCREEN).toContain("t('rows.blockedUsers')");
    expect(SCREEN).toContain("t('rows.blockedCount'");
    // The shared legal documents now use the same titles the rest of the app
    // uses, instead of a fourth wording of their own.
    expect(SCREEN).not.toMatch(/Chat privacy/);
    expect(SCREEN).not.toMatch(/Analytics & data controls/);
  });

  it('does not draw a completed-state glyph next to guidance, or promise a review volume', () => {
    // A green checkmark beside advice reads as "you have done this".
    const safetyBlock = /<SettingsSection title=\{t\('privacySettings\.sections\.tradingSafely'\)\}>([\s\S]*?)<\/SettingsSection>/.exec(SCREEN);
    expect(safetyBlock).not.toBeNull();
    expect(String(safetyBlock?.[1])).not.toMatch(/checkmark-circle/);
    expect(String(safetyBlock?.[1])).not.toMatch(/successText/);
    expect(String(textOf('settings:privacySettings.safety.reportSuspicious'))).not.toMatch(/every report/i);
    expect(String(textOf('settings:privacySettings.safety.reportSuspicious'))).toMatch(/reviewed/);
  });
});
