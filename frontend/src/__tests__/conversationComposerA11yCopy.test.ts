import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { SupportedLocale } from '../i18n';
import { namespaceT, setI18nLocale } from '../i18n/i18n';

/**
 * Screen-reader copy in the conversation composer.
 *
 * Two things were wrong here, and only one of them is about wording.
 *
 * The wordings were already translated. "Undo message deletion", "Dismiss suggested replies", its
 * hint, "Open agent management" and "New messages" are all in the maintained messaging namespace in
 * thirteen languages. The components wrote them as string literals instead, so a screen-reader user
 * heard English in a conversation whose messages were translated - and in one case the literal was
 * the visible text of the divider too, so the label and what you see could not be kept the same.
 *
 * The second problem is the renderer. Both files imported `t` from src/i18n, and src/i18n's own
 * comment states what that returns: the legacy function, single-brace substitution, no ICU plurals.
 * The agent indicator was built by hand from a ternary on `deployedAgents.length`, so its grammar
 * was whatever English looked like. It is now a real plural lookup.
 */

const LANGUAGES: SupportedLocale[] = ['en', 'es', 'fr', 'de', 'ar', 'hi', 'zh', 'pt', 'ja', 'ru', 'tr', 'ko', 'id'];
const CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other'];
const PROBE_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 20, 21, 22, 24, 100, 101, 102, 111, 999, 1000];
const reachable = (lang: SupportedLocale): Set<string> =>
  new Set<string>(PROBE_COUNTS.map((n) => new Intl.PluralRules(lang).select(n)));

const readCatalogue = (lang: SupportedLocale) =>
  JSON.parse(readFileSync(new URL(`../i18n/locales/${lang}.json`, import.meta.url), 'utf8')) as Record<string, unknown>;

const at = (catalogue: Record<string, unknown>, path: string): unknown =>
  path.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), catalogue);

const composerSource = readFileSync(new URL('../components/chat/ChatComposer.tsx', import.meta.url), 'utf8');

/**
 * Plural forms live as sibling keys - `activeAgents_one`, `activeAgents_other` - which is how the
 * runtime looks them up. Reading them as a nested object would find nothing and read that as absent
 * copy, so the shape the test assumes has to be the shape the catalogue stores.
 */
const pluralForms = (lang: SupportedLocale): Record<string, string> => {
  const group = (at(readCatalogue(lang), 'messaging.agentPicker') ?? {}) as Record<string, unknown>;
  const forms: Record<string, string> = {};
  for (const [key, value] of Object.entries(group)) {
    if (!key.startsWith('activeAgents_')) continue;
    if (typeof value === 'string') forms[key.slice('activeAgents_'.length)] = value;
  }
  return forms;
};
const messageItemSource = readFileSync(new URL('../components/chat/ChatMessageItem.tsx', import.meta.url), 'utf8');

// Copy that already existed in thirteen languages and was being written as a literal instead.
const ALREADY_TRANSLATED: Record<string, string> = {
  'conversation.undoMessageDeletion': 'Undo message deletion',
  'conversation.undo': 'Undo',
  'conversation.newMessages': 'New messages',
  'suggestedReplies.dismiss': 'Dismiss suggested replies',
  'suggestedReplies.dismissHint': 'Hides suggested replies for this conversation',
  'agentPicker.openManagement': 'Open agent management',
  'conversation.offlineMessage': 'You are offline. Messages will be sent when you reconnect.',
  'agentPicker.activeShortOne': '{{name}} active',
  'agentPicker.activeShortMany': '{{count}} agents active',
  'suggestedReplies.manage': 'Manage replies',
};

describe('the labels that were already translated are now used as keys', () => {
  it.each(Object.entries(ALREADY_TRANSLATED))('%s exists in all thirteen languages', (key) => {
    const missing = LANGUAGES.filter((lang) => typeof at(readCatalogue(lang), 'messaging.' + key) !== 'string');
    expect(missing, 'missing in: ' + missing.join(', ')).toEqual([]);
  });

  it('and the composer reads them from the namespace instead of writing them out', () => {
    expect(composerSource).toContain("useAppTranslation('messaging')");
    for (const wording of Object.values(ALREADY_TRANSLATED)) {
      expect(composerSource, 'still written as a literal: ' + wording).not.toContain('"' + wording + '"');
      expect(composerSource).not.toContain('>' + wording + '<');
    }
    for (const key of ['conversation.undoMessageDeletion', 'conversation.undo', 'suggestedReplies.dismiss', 'suggestedReplies.dismissHint', 'agentPicker.openManagement', 'agentPicker.activeAgents', 'conversation.offlineMessage', 'agentPicker.activeShortOne', 'agentPicker.activeShortMany', 'suggestedReplies.manage']) {
      expect(composerSource, 'no call for ' + key).toContain("msg('" + key + "'");
    }
  });

  it('the unread divider says the same thing to a screen reader as it shows', () => {
    expect(messageItemSource).toContain("useAppTranslation('messaging')");
    expect(messageItemSource).toContain("msg('conversation.newMessages')");
    expect(messageItemSource, 'the divider still writes its own label').not.toContain('accessibilityLabel="New messages"');
    expect(messageItemSource, 'the divider still renders English text').not.toContain('>\n          New messages\n        </Text>');
    // One key feeds both, so the visible text and the announced text cannot drift apart.
    const uses = (messageItemSource.match(/msg\('conversation\.newMessages'\)/g) ?? []).length;
    expect(uses).toBe(1);
    expect(messageItemSource).toContain('accessibilityLabel={label}');
    expect(messageItemSource).toContain('{label}');
  });
});

describe('the agent indicator uses the language runtime for its grammar', () => {
  const base = 'agentPicker.activeAgents';

  it.each(LANGUAGES)('%s holds exactly the plural forms its grammar can ask for', (lang) => {
    const group = pluralForms(lang);
    const forms = Object.keys(group);
    const canSelect = reachable(lang);
    expect(forms, lang + ' has no _other form').toContain('other');
    const missing = [...canSelect].filter((c) => typeof group[c] !== 'string');
    expect(missing, lang + ' missing forms: ' + missing.join(', ')).toEqual([]);
    // _other is the runtime's fallback when a category form is absent, so it is kept everywhere even
    // where the integer counts this call passes never select it - Russian selects other only for
    // fractions. A form for any *other* unreachable category is copy the grammar will never read.
    const extra = forms.filter((f) => CATEGORIES.includes(f) && !canSelect.has(f) && f !== 'other');
    expect(extra, lang + ' carries forms its grammar never selects: ' + extra.join(', ')).toEqual([]);
  });

  it('no form is an empty string, and every slot is one the call site passes', () => {
    for (const lang of LANGUAGES) {
      const group = pluralForms(lang);
      for (const [form, value] of Object.entries(group)) {
        const text = value as string;
        expect(text.trim().length, lang + ' ' + form + ' is empty').toBeGreaterThan(0);
        const slots = [...text.matchAll(/\{\{([A-Za-z0-9_]+)\}\}/g)].map((m) => m[1]);
        expect([...new Set(slots)].sort(), lang + ' ' + form + ' uses an unknown slot').toEqual(
          [...new Set(slots.filter((s) => s === 'count' || s === 'name'))].sort(),
        );
        expect(text).not.toMatch(/(?<!\{)\{(?!\{)/);
      }
    }
  });

  it('and the runtime resolves the form a language actually needs for each count', async () => {
    for (const lang of LANGUAGES) {
      await setI18nLocale(lang);
      try {
        const t = namespaceT('messaging');
        const rules = new Intl.PluralRules(lang);
        for (const count of [1, 2, 3, 5, 11, 21, 101]) {
          const value = t(base, { count, name: 'Aria' });
          expect(value, lang + ' could not resolve ' + base + ' for ' + count).not.toBe(base);
          expect(value.trim().length).toBeGreaterThan(0);
          const category = rules.select(count);
          const authored = pluralForms(lang)[category];
          if (typeof authored === 'string') {
            // Fill the slots the same way the runtime would and compare the whole sentence, so a
            // fallback to English or to another category's text cannot pass as the right form.
            const expected = authored.replace(/\{\{name\}\}/g, 'Aria').replace(/\{\{count\}\}/g, String(count));
            expect(value, lang + ' ' + category + ' did not resolve to that form').toBe(expected);
          }
          expect(value).not.toContain('{{');
        }
      } finally {
        await setI18nLocale('en');
      }
    }
  });

  it('the composer no longer computes the plural itself', () => {
    expect(composerSource).not.toContain('agents are active. Tap to manage agents.');
    expect(composerSource).not.toContain('is active. Tap to manage agents.');
    expect(composerSource).toContain("msg('agentPicker.activeAgents', { count: deployedAgents.length })");
    // `{count} message{count === 1 ? "" : "s"} deleted` was English grammar written in a component.
    // The catalogue holds this key only as a plural pair, so the call must pass `count` or the
    // banner renders the key path itself.
    expect(composerSource).not.toContain('} deleted');
    expect(composerSource).toContain("msg('conversation.messagesDeleted', { count: recentlyDeletedCount })");
  });
});
