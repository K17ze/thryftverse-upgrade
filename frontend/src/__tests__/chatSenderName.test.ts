import { afterAll, describe, expect, it } from 'vitest';
import type { SupportedLocale } from '../i18n';
import { namespaceT, setI18nLocale } from '../i18n/i18n';
import { hydrateConversationMessages } from '../components/chat/hydrateConversationMessages';
import { describeChatSenderName } from '../utils/chatSenderName';

/**
 * What a message author is called (src/utils/chatSenderName.ts).
 *
 * Four surfaces named the same thing four ways, and in twelve of the thirteen languages this app
 * ships every one of them was English: a hardcoded "System" and the flat table's English
 * "Thryft user" in message hydration, the flat table again in two reply previews, a hardcoded
 * "Member" for a group participant whose profile the app does not have, and a lowercase "you" on
 * the reader's own rows. The names come from the record. The words for the reader, for the system,
 * and for a person the record cannot name belong in the catalogue - and a name the record has must
 * never be replaced by one of those words.
 *
 * The active language is process-wide state. Every read here switches it, so the file puts the
 * default back when it is done instead of leaving whatever it last asked for behind.
 */

const LANGUAGES: SupportedLocale[] = ['en', 'es', 'fr', 'de', 'ar', 'hi', 'zh', 'pt', 'ja', 'ru', 'tr', 'ko', 'id'];

const speak = async (lang: SupportedLocale) => {
  await setI18nLocale(lang);
  return namespaceT('messaging');
};

const nameFor = async (lang: SupportedLocale, facts: Parameters<typeof describeChatSenderName>[1]) =>
  describeChatSenderName(await speak(lang), facts);

afterAll(async () => {
  await setI18nLocale('en');
});

describe('a name the record holds is the name that shows', () => {
  it('uses the display name from the record in every language', async () => {
    for (const lang of LANGUAGES) {
      const t = await speak(lang);
      expect(describeChatSenderName(t, { knownLabel: 'Ada Quinn', senderId: 'u_1' })).toBe('Ada Quinn');
      expect(
        describeChatSenderName(t, { senderId: 'u_1', names: new Map([['u_1', 'Ada Quinn']]) }),
      ).toBe('Ada Quinn');
    }
  });

  it('does not treat an empty string as a name', async () => {
    expect(await nameFor('en', { knownLabel: '   ', senderId: 'u_1', sender: 'other' })).toBe('Thryft user');
    expect(await nameFor('es', { knownLabel: '', senderId: 'u_1', sender: 'other' })).toBe('Usuario de Thryft');
  });
});

describe('the reader is named in their own language', () => {
  it('names the reader themself, not an unnamed stranger', async () => {
    expect(await nameFor('en', { sender: 'me', senderId: 'u_7' })).toBe('You');
    expect(await nameFor('de', { sender: 'me', senderId: 'u_7' })).toBe('Du');
    expect(await nameFor('ru', { sender: 'me', senderId: 'u_7' })).toBe('Вы');
    expect(await nameFor('zh', { sender: 'me', senderId: 'u_7' })).toBe('您');
    expect(await nameFor('ar', { senderId: 'me', sender: 'other' })).toBe('أنت');
  });

  it('resolves the reader by their own id when the row carries it', async () => {
    expect(await nameFor('ja', { senderId: 'u_7', currentUserId: 'u_7' })).toBe('あなた');
    expect(await nameFor('fr', { senderId: 'u_7', currentUserId: 'u_7' })).toBe('Vous');
  });

  it('keeps the account name when the reader has one', async () => {
    expect(await nameFor('de', { sender: 'me', knownLabel: 'adaquinn' })).toBe('adaquinn');
  });
});

describe('a row the system authored is not a person the app failed to name', () => {
  it('names the system in the reader\'s language', async () => {
    expect(await nameFor('en', { sender: 'system', isSystem: true })).toBe('System');
    expect(await nameFor('ja', { sender: 'other', isSystem: true, senderId: 'system' })).toBe('システム');
    expect(await nameFor('fr', { sender: 'system' })).toBe('Système');
    expect(await nameFor('ar', { sender: 'system' })).toBe('النظام');
    expect(await nameFor('de', { senderId: 'system', sender: 'other' })).toBe('System');
  });
});

describe('a participant the record cannot name is not invented', () => {
  it('says the app cannot name them, in the reader\'s language', async () => {
    expect(await nameFor('en', { senderId: 'u_999', sender: 'other' })).toBe('Thryft user');
    expect(await nameFor('tr', { senderId: 'u_999', sender: 'other' })).toBe('Thryft kullanıcısı');
    expect(await nameFor('ko', { senderId: 'u_999', sender: 'other' })).toBe('Thryft 사용자');
    expect(await nameFor('hi', { senderId: 'u_999', sender: 'other' })).toBe('Thryft उपयोगकर्ता');
  });
});

describe('the deleted-message row speaks the reader\'s language', () => {
  it('resolves both tombstone wordings in all thirteen languages', async () => {
    const englishT = await speak('en');
    const english = [englishT('conversation.messageDeleted'), englishT('conversation.youDeletedMessage')];

    for (const lang of LANGUAGES) {
      const t = await speak(lang);
      const deleted = t('conversation.messageDeleted');
      const byYou = t('conversation.youDeletedMessage');
      expect(deleted.length).toBeGreaterThan(0);
      expect(byYou.length).toBeGreaterThan(0);
      expect(deleted).not.toBe('messaging:conversation.messageDeleted');
      expect(byYou).not.toBe('messaging:conversation.youDeletedMessage');
      if (lang !== 'en') {
        expect(deleted).not.toBe(english[0]);
        expect(byYou).not.toBe(english[1]);
      }
    }
  });

  it('matches the wording the catalogue holds', async () => {
    expect((await speak('de'))('conversation.messageDeleted')).toBe('Diese Nachricht wurde gelöscht');
    expect((await speak('ko'))('conversation.youDeletedMessage')).toBe('메시지를 삭제했습니다');
    expect((await speak('hi'))('conversation.messageDeleted')).toBe('यह संदेश हटा दिया गया था');
  });
});

describe('message hydration names authors through the resolver', () => {
  const entries = [
    { id: 'm1', senderId: 'bot_1', timestamp: '2026-10-24T10:00:00.000Z', text: 'Searching for you' },
    { id: 'm2', senderId: 'u_42', timestamp: '2026-10-24T10:01:00.000Z', text: 'Ships tomorrow' },
    { id: 'm3', senderId: 'u_7', timestamp: '2026-10-24T10:02:00.000Z', text: 'Adding a photo' },
    { id: 'm4', senderId: 'u_unknown', timestamp: '2026-10-24T10:03:00.000Z', isSystem: true, text: 'Ada joined' },
    { id: 'm5', senderId: 'u_no_profile', timestamp: '2026-10-24T10:04:00.000Z', text: 'Is this available?' },
  ];

  const hydrate = async (lang: SupportedLocale) => {
    await setI18nLocale(lang);
    return hydrateConversationMessages(
      entries,
      new Map([['bot_1', 'Thryft Agent']]),
      new Map<string, string>([['u_42', 'Ada Quinn'], ['u_7', '']]),
      'u_7',
    );
  };

  it('keeps record names and falls back to the reader\'s words for the rest', async () => {
    const labels = (await hydrate('de')).map((message) => message.senderLabel);

    expect(labels[0]).toBe('Thryft Agent');
    expect(labels[1]).toBe('Ada Quinn');
    // An empty username in the record is not a name; the reader is not a stranger in their own
    // conversation.
    expect(labels[2]).toBe('Du');
    expect(labels[3]).toBe('System');
    expect(labels[4]).toBe('Thryft-Nutzer');
  });

  it('does not answer in English for a reader who chose another language', async () => {
    const labels = (await hydrate('ja')).map((message) => message.senderLabel);

    expect(labels[1]).toBe('Ada Quinn');
    expect(labels[2]).toBe('あなた');
    expect(labels[3]).toBe('システム');
    expect(labels[4]).toBe('Thryftユーザー');
  });
});
