import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { namespaceT } from '../i18n/i18n';

/**
 * The composer asks for words; this checks the catalogue has them.
 *
 * The composer is one of the few surfaces that writes its own copy in two directions at once: a
 * visible sentence (an offline notice, a delete confirmation, an agent chip) and an accessibility
 * name on a control nobody can see. Both are read from the `messaging` catalogue, and a key the
 * catalogue does not hold is not a silent gap — i18next answers a missing key with the key itself.
 * A missing visible string puts `conversation.someNotice` on screen. A missing accessible name puts
 * it in the screen-reader announcement, where nothing else describes the control at all, so the
 * defect is invisible to a sighted reviewer and total for the person relying on it.
 *
 * The keys are read out of the composer sources rather than listed here by hand, so the check
 * follows the surface: a new control that asks for a string the catalogue never got is caught the
 * same way.
 */
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const COMPOSER_SOURCES = [
  'components/chat/ChatComposer.tsx',
  'components/chat/ChatComposerBar.tsx',
  'hooks/chat/useConversationComposer.ts',
];

/**
 * `msg('a.b')`, `t('a.b')` and `namespaceT("messaging")("a.b")` — the three ways these files ask
 * the messaging namespace for copy. A dotted path is required, because these files translate through
 * a namespace-bound translator and never write a bare top-level key.
 */
const KEY_CALL = [
  /\b(?:msg|t)\(\s*(['"])([a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)\1/g,
  /namespaceT\(\s*(['"])messaging\1\)\(\s*(['"])([a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)\3/g,
];

function catalogueKeysRequestedBy(source: string): string[] {
  const keys = new Set<string>();
  for (const pattern of KEY_CALL) {
    for (const match of source.matchAll(pattern)) keys.add(match[2] ?? match[4]);
  }
  return [...keys].sort();
}

const tl = namespaceT('messaging');

/**
 * Ask a key the way a component has to.
 *
 * A key held only as a plural pair (`messagesDeleted_one`, `messagesDeleted_other`) has no bare
 * form at all: i18next reaches for it only when the caller passes `count`. Asking it bare returns
 * the key path, which would read as a missing translation when nothing is missing. The plural forms
 * are therefore read out of the catalogue first, so a key is asked in the one way it can be
 * answered. A key that resolves neither way is genuinely absent.
 */
const enCatalogue = JSON.parse(
  readFileSync(path.join(REPO_ROOT, 'src/i18n/locales/en.json'), 'utf8'),
) as Record<string, unknown>;

function catalogueNode(namespace: string, key: string): Record<string, unknown> | undefined {
  let node: unknown = enCatalogue[namespace];
  for (const part of key.split('.')) {
    if (!node || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node && typeof node === 'object' ? (node as Record<string, unknown>) : undefined;
}

/** The parent object a key lives in, plus its own name inside it. */
function pluralPairOwner(key: string): Record<string, unknown> | undefined {
  const parts = key.split('.');
  const name = parts.pop() as string;
  const parent = catalogueNode('messaging', parts.join('.'));
  const holdsOne = typeof parent?.[`${name}_one`] === 'string';
  const holdsOther = typeof parent?.[`${name}_other`] === 'string';
  return holdsOne && holdsOther ? parent : undefined;
}

// Interpolation values a translation call may actually carry. `unknown` is not
// one of them, and a `Record<string, unknown>` cannot be handed to the
// translator without asserting something the catalogue does not guarantee.
type Interpolation = Record<string, string | number | boolean>;

function resolveKey(key: string, options?: Interpolation): string {
  if (options === undefined && pluralPairOwner(key)) return tl(key, { count: 2 });
  return tl(key, options);
}

/** A translated string, never the key path that asked for it. */
function expectResolved(key: string, options?: Interpolation): void {
  const value = resolveKey(key, options);
  expect(value, `${key} renders as its own key path`).toBeTypeOf('string');
  expect(value.length, `${key} resolves to nothing`).toBeGreaterThan(0);
  expect(value).not.toBe(key);
  expect(value).not.toBe(`messaging:${key}`);
}

describe('composer copy resolves to real words', () => {
  it('the check can fail: a key the catalogue does not hold renders as itself', () => {
    // Proves the assertions below are doing work. i18next answers an unheld key with the key path,
    // which is what a composer control says when its copy was never written.
    expect(tl('compose.notARealComposerString')).toBe('compose.notARealComposerString');
  });

  it('every string the composer asks for exists in the catalogue', () => {
    const requested = COMPOSER_SOURCES.flatMap((file) =>
      catalogueKeysRequestedBy(readFileSync(path.join(REPO_ROOT, 'src', file), 'utf8')),
    );
    // A scan that found nothing would pass every assertion below by doing nothing.
    expect(requested.length).toBeGreaterThan(20);
    for (const key of requested) expectResolved(key);
  });

  it('holds the copy this surface stopped writing by hand', () => {
    // Each of these was a string literal in the component while the same sentence already existed in
    // thirteen languages. They are named individually so the scan above cannot lose them.
    const handWritten = [
      'conversation.offlineMessage',
      'conversation.messagesDeleted',
      'agentPicker.activeShortOne',
      'agentPicker.activeShortMany',
      'suggestedReplies.manage',
      'compose.sendA11y',
      'compose.sendingA11y',
      'compose.attachmentLimit',
      'compose.galleryPermission',
      'compose.galleryFailed',
      'compose.cameraPermission',
      'compose.cameraFailed',
      'compose.documentUnavailable',
    ];
    for (const key of handWritten) expectResolved(key);
  });

  it('does the plural grammar the undo banner used to hand-roll', () => {
    // `{count} message{count === 1 ? "" : "s"} deleted` is English grammar written in a component:
    // correct in English, wrong everywhere else, and untranslatable as written.
    expect(tl('conversation.messagesDeleted', { count: 1 })).toBe('1 message deleted');
    expect(tl('conversation.messagesDeleted', { count: 3 })).toBe('3 messages deleted');
  });

  it('states the agent count the way the chip claims to', () => {
    expect(tl('agentPicker.activeShortOne', { name: 'Aria' })).toBe('Aria active');
    expect(tl('agentPicker.activeShortMany', { count: 2 })).toBe('2 agents active');
  });

  it('names the limit a staged batch is capped at, with the number in the sentence', () => {
    const notice = tl('compose.attachmentLimit', { limit: 10 });
    expect(notice).toContain('10');
    expect(notice).not.toContain('{{limit}}');
  });

  it('names the send control while it is working, not only when it is idle', () => {
    // The label changes with the control's state; both halves must exist or a sending button
    // announces `compose.sendingA11y`.
    expect(tl('compose.sendA11y')).not.toBe(tl('compose.send'));
    expectResolved('compose.sendingA11y');
  });
});
