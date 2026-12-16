/**
 * Chat outcome copy belongs to the catalogues, not to the hooks.
 *
 * The messaging send lifecycle is genuinely careful engineering: optimistic bubbles, a stable
 * clientMessageId reused on every retry so the server can deduplicate an unknown outcome, typed
 * resend paths per media kind, epoch guards so a stale response cannot flip a confirmed row back to
 * failed. What was missing was the words. `useConversationComposer` already reached its copy through
 * `namespaceT('messaging')`, while `useConversationMessages`, `useConversationCommerce` and
 * `useConversationAgents` — in the same directory, importing the same helper for other strings —
 * passed 19 English literals straight to the toast: "Upload failed. Tap media to retry.",
 * "Voice upload failed. Tap voice message to retry.", "Delete failed. The message may still be
 * visible to others.", "Could not accept offer. Try again." On a surface a person uses every day, in
 * twelve locales where no catalogue contained any of it.
 *
 * The distinctions are the point of this test, not incidental detail. A delete that removed the row
 * locally and one that removed it on the server are different truths and need different sentences; a
 * 403 "this message can no longer be edited" is not a network failure. Reusing one generic failure
 * string for all of them would be the same lie as a fabricated success.
 *
 * So: no chat hook may hand the toast an English literal, and every outcome key those hooks ask for
 * must resolve in all thirteen catalogues with the same placeholder set.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = path.resolve(__dirname, '..');
const CHAT_HOOKS_DIR = path.join(SRC, 'hooks/chat');

const HOOKS = [
  'useConversationMessages.ts',
  'useConversationCommerce.ts',
  'useConversationAgents.ts',
  'useConversationComposer.ts',
];

const LOCALES = ['en', 'fr', 'de', 'es', 'pt', 'hi', 'id', 'ja', 'ko', 'zh', 'ru', 'tr', 'ar'];

const read = (file: string) => readFileSync(file, 'utf8');

const flatten = (node: unknown, prefix = ''): Record<string, string> => {
  if (typeof node === 'string') return { [prefix]: node };
  if (!node || typeof node !== 'object' || node === null) return {};
  return Object.entries(node as Record<string, unknown>).reduce<Record<string, string>>((all, [key, value]) => ({
    ...all,
    ...flatten(value, prefix ? `${prefix}.${key}` : key),
  }), {});
};

const catalogues = LOCALES.map((locale) => ({
  locale,
  keys: flatten(JSON.parse(read(path.join(SRC, `i18n/locales/${locale}.json`)))),
}));

/** Every `show(...)` message argument in the chat hooks, as written. */
const toastArguments = (source: string): string[] => {
  const out: string[] = [];
  // Multi-line ternaries and template literals are exactly where a literal hides from a
  // single-line regex, so scan the whole argument span up to the severity argument.
  const re = /show\(([\s\S]{0,600}?),\s*["'](error|info|success|warning)["']/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) out.push(match[1]);
  return out;
};

describe('chat outcome copy contract', () => {
  it('no chat hook hands the toast an English sentence', () => {
    const offenders: string[] = [];
    for (const name of HOOKS) {
      const source = read(path.join(CHAT_HOOKS_DIR, name));
      for (const argument of toastArguments(source)) {
        // A quoted or backtick-quoted sentence in a toast position is copy the catalogues
        // cannot translate. A dotted translation key is the correct thing to pass here;
        // prose is not. Keys contain no spaces, sentences do.
        const literal = argument.match(/(["'`])[^"'`\n]{12,}\1/g);
        for (const candidate of literal ?? []) {
          const body = candidate.slice(1, -1);
          if (/^[\w.[\]]+$/.test(body)) continue;
          offenders.push(`${name}: ${candidate}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('every outcome key the chat hooks ask for exists in every catalogue', () => {
    const asked = new Set<string>();
    for (const name of HOOKS) {
      const source = read(path.join(CHAT_HOOKS_DIR, name));
      for (const match of source.matchAll(/namespaceT\(\s*'messaging'\s*\)\(\s*'([^']+)'\s*\)/g)) {
        asked.add(`messaging.${match[1]}`);
      }
    }
    expect(asked.size).toBeGreaterThan(0);
    for (const key of asked) {
      for (const catalogue of catalogues) {
        expect(catalogue.keys, `${catalogue.locale} is missing messaging.${key}`).toHaveProperty(key);
        expect(typeof catalogue.keys[key], `${catalogue.locale}: messaging.${key} is not a string`).toBe('string');
        expect(catalogue.keys[key].trim().length, `${catalogue.locale}: messaging.${key} is empty`).toBeGreaterThan(0);
      }
    }
  });

  it('the distinctions a failure can have are each stated separately', () => {
    const english = catalogues[0].keys;
    // These are not variations of one message. Each describes a different happened.
    const distinct = [
      'messaging.outcomes.editExpired',            // the window closed — not a connectivity problem
      'messaging.outcomes.editFailed',             // the request failed — retry is meaningful
      'messaging.outcomes.deleteEveryoneFailed',   // still visible to the other side
      'messaging.outcomes.deleteLocalOnly',        // gone here, unknown there
      'messaging.outcomes.deleteServerConfirmed',  // gone for both, unrecoverable
      'messaging.outcomes.deletePartial',          // some rows may remain
      'messaging.outcomes.mediaUploadFailed',
      'messaging.outcomes.documentUploadFailed',
      'messaging.outcomes.voiceUploadFailed',
    ];
    const values = distinct.map((key) => english[key]);
    for (const key of distinct) expect(english, `missing ${key}`).toHaveProperty(key);
    // Collapsing any two of these into one sentence loses the truth it carries.
    expect(new Set(values).size).toBe(distinct.length);
  });

  it('a failure that asks for a retry says how to retry', () => {
    const english = catalogues[0].keys;
    // The bubble is the affordance on media and voice rows; the wording must name it,
    // otherwise the person taps the row without knowing that is the recovery action.
    for (const key of ['messaging.outcomes.mediaUploadFailed', 'messaging.outcomes.voiceUploadFailed', 'messaging.outcomes.agentDraftSendFailed']) {
      expect(english[key].toLowerCase()).toContain('retry');
    }
  });

  it('the pending states a dropped send can be in are each stated separately', () => {
    const english = catalogues[0].keys;
    // queued and reconciling are different facts, and the bubble must not
    // blur them: the device was offline (the send never left, or its reply
    // was lost to the dropped link) versus the link was up and the server
    // may hold the message. Telling an offline user "confirming delivery"
    // about a message that was never sent is a fabricated claim — the same
    // lie as a fabricated success. couldntDeliver names the settled
    // failure a send reaches when its retries run out or the server
    // refuses. These keys are component-asked (the bubble's status
    // grammar), so the catalogue's per-locale fallback carries them; what
    // must hold in English is that each state has its own sentence.
    const pending = [
      'messaging.conversation.waitingForConnection',
      'messaging.conversation.confirmingDelivery',
      'messaging.conversation.couldntDeliver',
    ];
    for (const key of pending) expect(english, `missing ${key}`).toHaveProperty(key);
    const values = pending.map((key) => english[key]);
    for (const value of values) expect(String(value).trim().length).toBeGreaterThan(0);
    // Collapsing any two of these into one sentence loses the truth it carries.
    expect(new Set(values).size).toBe(pending.length);
  });

  it('no outcome string carries an untranslated placeholder mismatch', () => {
    const reference = catalogues[0].keys;
    const placeholders = (value: string) => (value.match(/\{\{[^}]+\}\}/g) ?? []).sort();
    for (const [key, value] of Object.entries(reference)) {
      if (!key.startsWith('messaging.outcomes.')) continue;
      const expected = placeholders(value);
      for (const catalogue of catalogues.slice(1)) {
        expect(placeholders(catalogue.keys[key] ?? ''), `${catalogue.locale}: messaging.${key} placeholders`).toEqual(expected);
      }
    }
  });
});
