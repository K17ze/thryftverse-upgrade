import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

import {
  deriveMessageActions,
  type MessageContextCapabilities,
} from '../utils/messageContextMenuCapabilities';

/**
 * The contract behind the message long-press menu's vocabulary.
 *
 * `deriveMessageActions` decides which actions a message offers — that is its job, and it is
 * the owner of that decision. It used to also write the words on the rows: eleven finished
 * English strings ('Save in chat', 'Copy text', 'Ask agent about this', 'Delete message', …)
 * authored in a util that has no translation capability, rendered verbatim by
 * `src/components/chat/MessageContextMenu.tsx`, which *does* hold
 * `useAppTranslation('messaging')` and was already translating its own Cancel row. On a device
 * in any other language that menu showed its actions in English and its Cancel in the reader's
 * language — the same half-migration `surfaceVocabularyContract.test.ts` exists to catch, and
 * the same split inside one sheet that `src/components/chat/ChatActionSheet.tsx` had between two
 * `t()`-resolved attachment rows and three hand-written ones.
 *
 * Instagram's own message menu is built the other way round. Its long-press model
 * (`com.instagram.direct.messagethread.interaction.longpressaction.LongPressActionData`) carries
 * a label *resource id* and a row kind, and one component
 * (`com.instagram.direct.messagethread.messageactions.dialog.ContextMenuComponent`,
 * ComposeContextMenuComponent.kt:24) turns them into rows, inserting the separator between
 * action groups from the neighbouring row's kind and taking the danger treatment from the item's
 * own resource id. Read from the decompiled classes at
 * `C:\tmp\re-src\instagram\classes17\sources\X\C0bo3.java` and the parcel in
 * `classes18\sources\X\C0mKr.java:1022-1030`. The model names the action; the surface resolves
 * the copy. That is the ownership this file guards.
 *
 * The menu vocabulary is measured, not quoted: the cases below cover every branch of the real
 * function, including both label flips and the deleted-tombstone path, and every key it emits
 * must resolve in `src/i18n/locales/en.json` under the namespace the menu loads. A key added to
 * the model with no catalogue entry, a catalogue key removed from under it, a flip that resolves
 * both states to the same string, or a literal put back into the util all fail here.
 */

const CATALOGUE = JSON.parse(
  readFileSync(new URL('../i18n/locales/en.json', import.meta.url), 'utf8'),
) as Record<string, unknown>;

const MODEL_SOURCE = readFileSync(
  new URL('../utils/messageContextMenuCapabilities.ts', import.meta.url),
  'utf8',
);

const RENDERER_SOURCE = readFileSync(
  new URL('../components/chat/MessageContextMenu.tsx', import.meta.url),
  'utf8',
);

const at = (path: string): unknown =>
  path.split('.').reduce<unknown>((node, key) => {
    if (node && typeof node === 'object' && key in node) return (node as Record<string, unknown>)[key];
    return undefined;
  }, CATALOGUE);

/** A capability combination a real user can be looking at. Each one exercises a different
 *  branch of the derivation, so the set covers every label the menu can put on screen. */
const CAPABILITY_CASES: Array<{ name: string; caps: MessageContextCapabilities }> = [
  {
    name: 'incoming text message in a group the viewer administers',
    caps: { isOwnMessage: false, isFailed: false, messageText: 'is this still available', canSave: true, canPin: true },
  },
  {
    name: 'own sent text message inside the edit window',
    caps: { isOwnMessage: true, isFailed: false, messageText: 'shipping it tomorrow', canSave: true, canEdit: true },
  },
  {
    name: 'own failed message',
    caps: { isOwnMessage: true, isFailed: true, messageText: 'are you still there?' },
  },
  {
    name: 'a message already saved in chat',
    caps: { isOwnMessage: false, isFailed: false, messageText: 'sold it to a friend', canSave: true, isSaved: true },
  },
  {
    name: 'a message that is the current group pin',
    caps: { isOwnMessage: false, isFailed: false, messageText: 'meets at 8', canPin: true, isPinned: true },
  },
  {
    name: 'a message whose payload cannot survive a forward',
    caps: { isOwnMessage: true, isFailed: false, messageText: 'poll: which colour', canForward: false },
  },
  {
    name: 'an attachment message with no text',
    caps: { isOwnMessage: false, isFailed: false, messageText: undefined, canSave: true },
  },
  {
    name: 'a deleted-for-everyone tombstone the viewer had saved',
    caps: { isOwnMessage: false, isFailed: false, isDeletedMessage: true, canSave: true, isSaved: true },
  },
];

const emittedKeys = (): Set<string> => {
  const keys = new Set<string>();
  for (const scenario of CAPABILITY_CASES) {
    for (const action of deriveMessageActions(scenario.caps)) {
      expect(typeof action.labelKey, `${action.id} offers no catalogue key`).toBe('string');
      keys.add(action.labelKey);
    }
  }
  return keys;
};

describe('message action menu — the copy belongs to the catalogue', () => {
  it('offers no label the menu cannot resolve in the namespace it renders through', () => {
    const keys = emittedKeys();
    // The eight cases above are chosen to reach every branch, so a derivation that silently
    // stopped offering actions would vacuously satisfy the loop below.
    expect(keys.size).toBeGreaterThanOrEqual(12);

    for (const key of keys) {
      const value = at(`messaging.${key}`);
      expect(typeof value, `messaging.${key} is not in the catalogue the menu loads`).toBe('string');
      expect((value as string).trim().length, `messaging.${key} is empty`).toBeGreaterThan(0);
    }
  });

  it('names both states of a flip with distinct keys so the announced label is state-aware', () => {
    // The key is named after the action the row performs: an *unsaved* message is offered
    // "Save in chat", a saved one is offered "Unsave"; an unpinned message is offered
    // "Pin message", the current pin is offered "Unpin message".
    const saveRow = deriveMessageActions({ isOwnMessage: false, isFailed: false, canSave: true, isSaved: false }).find((a) => a.id === 'save');
    const unsaveRow = deriveMessageActions({ isOwnMessage: false, isFailed: false, canSave: true, isSaved: true }).find((a) => a.id === 'save');
    const pinRow = deriveMessageActions({ isOwnMessage: false, isFailed: false, canPin: true, isPinned: false }).find((a) => a.id === 'pin');
    const unpinRow = deriveMessageActions({ isOwnMessage: false, isFailed: false, canPin: true, isPinned: true }).find((a) => a.id === 'pin');

    expect([saveRow?.labelKey, unsaveRow?.labelKey, pinRow?.labelKey, unpinRow?.labelKey]).toEqual([
      'messageActions.save',
      'messageActions.unsave',
      'messageActions.pin',
      'messageActions.unpin',
    ]);

    // Distinct keys, and distinct words: a flip that resolves to the same string is the same
    // defect as a hardcoded label — the reader is told nothing about the current state.
    expect(at(`messaging.${saveRow?.labelKey}`)).not.toBe(at(`messaging.${unsaveRow?.labelKey}`));
    expect(at(`messaging.${pinRow?.labelKey}`)).not.toBe(at(`messaging.${unpinRow?.labelKey}`));
  });

  it('writes no finished word in the capability model and resolves every row through it', () => {
    expect(MODEL_SOURCE).not.toMatch(/\blabel:\s*['"]/);
    expect(RENDERER_SOURCE).toContain("useAppTranslation('messaging')");
    expect(RENDERER_SOURCE).toMatch(/accessibilityLabel=\{t\(action\.labelKey\)\}/);
    expect(RENDERER_SOURCE).toMatch(/\{t\(action\.labelKey\)\}/);
    // The menu is announced as the menu of choices it is, as the other menus in this app are.
    expect(RENDERER_SOURCE).toMatch(/accessibilityRole="menu"/);
    expect(RENDERER_SOURCE).toMatch(/accessibilityRole="menuitem"/);
    expect(RENDERER_SOURCE).toMatch(/accessibilityLabel=\{t\('messageActions\.menu'\)\}/);
  });

  it('keeps the attachment sheet on the same side of that line', () => {
    const sheet = readFileSync(new URL('../components/chat/ChatActionSheet.tsx', import.meta.url), 'utf8');
    expect(sheet).not.toMatch(/label:\s*['"]/);
    expect(sheet).not.toMatch(/description:\s*['"]/);

    for (const key of ['attachments.file', 'attachments.fileDescription', 'attachments.makeOffer', 'attachments.offerDescription', 'attachments.shareListing', 'attachments.shareListingDescription']) {
      const value = at(`messaging.${key}`);
      expect(typeof value, `messaging.${key} is not in the catalogue`).toBe('string');
      expect((value as string).trim().length, `messaging.${key} is empty`).toBeGreaterThan(0);
    }
  });
});
