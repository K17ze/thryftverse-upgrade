import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { namespaceT, setI18nLocale } from '../i18n/i18n';
import type { SupportedLocale } from '../i18n';

/**
 * Round 39: the password-reset journey - ForgotPasswordScreen, its form and its resend action.
 *
 * The English below is the wording the screen itself carried before any of it was catalogued,
 * read out of the source and frozen here. A later reword fails this file. One deliberate
 * exception is recorded in UNIFIED: an empty-email error the screen phrased differently from the
 * sign-in screen in front of it. Same field, same failure, two sentences in one flow. It now says
 * what the rest of the flow says, which is also a text suggestion rather than a statement
 * (WCAG 2.2 SC 3.3.3). That change is asserted below so it cannot be mistaken for drift.
 */

const LANGUAGES: SupportedLocale[] = ['en', 'es', 'fr', 'de', 'ar', 'hi', 'zh', 'pt', 'ja', 'ru', 'tr', 'ko', 'id'];

const RESET_ENGLISH: Record<string, string> = {
  'reset.title': 'Reset Password',
  'reset.subtitle': "Enter your email address and we'll send you a link to reset your password.",
  'reset.sentTo': 'We have sent a password reset link to {{email}}.',
  'reset.spamHint': "Didn't receive it? Check your spam folder, then try resending.",
  'reset.action': 'Send Reset Link',
  'reset.actionInProgress': 'Sending...',
  'reset.resendAction': 'Resend reset link',
  'reset.resendActionInProgress': 'Resending...',
  'reset.resendActionHint': 'Sends another password reset link to your email',
  'reset.returnAction': 'Return to Login',
  'reset.sendFailed': 'Unable to send reset link right now.',
  'reset.resentConfirm': 'Reset link resent. Check your inbox and spam folder.',
  'reset.resendFailed': 'Unable to resend right now. Try again in a moment.',
};

// Copy this screen now borrows instead of re-translating. Same language, same words, one entry.
const REUSED: Record<string, string> = {
  'login.emailLabel': 'Email',
  'login.emailPlaceholder': 'Enter your email',
  'validation.emailInvalid': 'Enter a valid email address.',
};

// The one place where the screen's old wording and the app's existing wording disagreed.
const UNIFIED = {
  key: 'validation.emailRequired',
  wasOnThisScreen: 'Enter your email address.',
  nowSays: 'Email is required.',
};

const SCREEN = '../screens/ForgotPasswordScreen.tsx';

const readCatalogue = (lang: SupportedLocale) =>
  JSON.parse(readFileSync(new URL(`../i18n/locales/${lang}.json`, import.meta.url), 'utf8')) as Record<string, unknown>;

const readSource = (relative: string) => readFileSync(new URL(relative, import.meta.url), 'utf8');

const leaf = (catalogue: Record<string, unknown>, dotted: string): string | undefined => {
  let node: unknown = catalogue;
  for (const part of dotted.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
};

const required = (catalogue: Record<string, unknown>, dotted: string, where: string): string => {
  const value = leaf(catalogue, dotted);
  expect(typeof value, where + ' ' + dotted).toBe('string');
  return value as string;
};

const slots = (value: string) => [...value.matchAll(/\{\{[A-Za-z0-9_.]+\}\}/g)].map((m) => m[0]).sort().join('|');

const withLocale = async <T>(lang: SupportedLocale, run: () => T): Promise<T> => {
  await setI18nLocale(lang);
  try {
    return run();
  } finally {
    await setI18nLocale('en');
  }
};

// Every key the screen asks for, read out of the source rather than assumed from a list.
const referencedKeys = () => {
  const source = readSource(SCREEN);
  const found = new Set<string>();
  for (const match of source.matchAll(/\bt\('([A-Za-z0-9_.]+)'/g)) found.add(match[1]);
  return [...found].sort();
};

describe('the password-reset screen asks for keys that exist in every language', () => {
  it('references the auth namespace through the app translation hook', () => {
    const source = readSource(SCREEN);
    expect(source).toContain("useAppTranslation('auth')");
    expect(referencedKeys().length).toBeGreaterThanOrEqual(13);
  });

  it.each(LANGUAGES)('%s resolves every key the screen requests', async (lang) => {
    const keys = referencedKeys();
    const catalogue = readCatalogue(lang);
    const missing = keys.filter((key) => typeof leaf(catalogue, 'auth.' + key) !== 'string');
    expect(missing, lang + ' is missing: ' + missing.join(', ')).toEqual([]);
  });
});

describe('the English the screen wrote is the English the catalogue now holds', () => {
  const en = readCatalogue('en');

  it('carries every reset string unchanged', () => {
    for (const [key, value] of Object.entries(RESET_ENGLISH)) {
      expect(required(en, 'auth.' + key, 'en'), key).toBe(value);
    }
  });

  it('borrows the copy this flow already had instead of translating it twice', () => {
    for (const [key, value] of Object.entries(REUSED)) {
      expect(required(en, 'auth.' + key, 'en'), key).toBe(value);
    }
    expect(readSource(SCREEN)).toContain("t('" + UNIFIED.key + "')");
  });

  it('keeps the one deliberate unification recorded, not silent', () => {
    const enLeaves = Object.entries(RESET_ENGLISH).map(([, value]) => value);
    expect(enLeaves).not.toContain(UNIFIED.wasOnThisScreen);
    expect(leaf(en, 'auth.' + UNIFIED.key)).toBe(UNIFIED.nowSays);
    // The screen must not carry either wording as a literal any more.
    expect(readSource(SCREEN)).not.toContain(UNIFIED.wasOnThisScreen);
    expect(readSource(SCREEN)).not.toContain(UNIFIED.nowSays);
  });
});

describe('every language says it in its own words, with the same slots', () => {
  it.each(LANGUAGES)('%s matches the English slot set on every reset key', (lang) => {
    const catalogue = readCatalogue(lang);
    for (const [key, english] of Object.entries(RESET_ENGLISH)) {
      const value = required(catalogue, 'auth.' + key, lang);
      expect(slots(value), lang + ' ' + key).toBe(slots(english));
    }
  });

  it.each(LANGUAGES)('%s does not echo the English text', (lang) => {
    if (lang === 'en') return;
    const catalogue = readCatalogue(lang);
    for (const [key, english] of Object.entries(RESET_ENGLISH)) {
      const value = required(catalogue, 'auth.' + key, lang);
      expect(value === english, lang + ' ' + key + ' is the English string').toBe(false);
    }
  });

  it.each(LANGUAGES)('%s carries no unresolvable interpolation syntax', (lang) => {
    const catalogue = readCatalogue(lang);
    for (const key of Object.keys(RESET_ENGLISH)) {
      const value = required(catalogue, 'auth.' + key, lang);
      expect(value, lang + ' ' + key).not.toMatch(/(^|[^{])\{\{?[A-Za-z0-9_.]+\}([^}]|$)/);
      expect(value, lang + ' ' + key).not.toContain('${');
    }
  });

  it.each(LANGUAGES)('%s draws a busy label that is not the idle label', async (lang) => {
    await withLocale(lang, () => {
      const t = namespaceT('auth');
      const idle = t('reset.action');
      expect(typeof idle).toBe('string');
      expect(t('reset.actionInProgress'), lang + ': busy label equals idle label').not.toBe(idle);
      expect(t('reset.resendActionInProgress')).not.toBe(t('reset.resendAction'));
    });
  });

  it.each(LANGUAGES)('%s interpolates the address it confirms back to the user', async (lang) => {
    const address = 'buyer@example.com';
    await withLocale(lang, () => {
      const message = namespaceT('auth')('reset.sentTo', { email: address });
      expect(message, lang + ': the address did not reach the message').toContain(address);
      expect(message).not.toContain('{{');
      expect(message.length).toBeGreaterThan(address.length);
    });
  });
});

describe('the reset screen keeps one wording per idea', () => {
  it.each(LANGUAGES)('%s does not re-state a sentence the auth or common namespace already says', (lang) => {
    const catalogue = readCatalogue(lang);
    const others = new Map<string, string>();
    const walk = (node: unknown, prefix: string) => {
      if (typeof node === 'string') { others.set(node, prefix); return; }
      if (!node || typeof node !== 'object') return;
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) walk(v, prefix ? prefix + '.' + k : k);
    };
    for (const ns of ['auth', 'common']) {
      const sub = (catalogue as Record<string, unknown>)[ns];
      if (!sub || typeof sub !== 'object') continue;
      for (const [k, v] of Object.entries(sub as Record<string, unknown>)) {
        if (ns === 'auth' && k === 'reset') continue;
        walk(v, ns + '.' + k);
      }
    }
    const duplicated: string[] = [];
    for (const key of Object.keys(RESET_ENGLISH)) {
      const mine = leaf(catalogue, 'auth.' + key);
      const holder = typeof mine === 'string' ? others.get(mine) : undefined;
      if (holder) duplicated.push(`${key} duplicates ${holder}`);
    }
    expect(duplicated, lang + ': ' + duplicated.join(' | ')).toEqual([]);
  });
});

describe('the screen itself no longer carries copy', () => {
  const source = readSource(SCREEN);

  it('has no literal copy left in its messages, labels or placeholders', () => {
    // A setter called with a non-empty string literal is copy in this file. Called with the empty
    // string it is state clearing, which is what the screen does between attempts. The pattern is
    // written for any setter name on purpose: a narrower one matched "setXError(" and silently
    // missed "setErrorMsg(".
    expect(source).not.toMatch(/set[A-Za-z]*\(\s*['"`][^'"`]/);
    // An empty title="" is the header being deliberately suppressed, not copy left behind.
    expect(source).not.toMatch(/title="[^"]/);
    expect(source).not.toMatch(/label="[^"]/);
    expect(source).not.toMatch(/placeholder="[^"]/);
    expect(source).not.toMatch(/accessibilityLabel="[^"]/);
    expect(source).not.toMatch(/accessibilityHint="[^"]/);
  });

  it('keeps the accessibility hint and drops the label override that fought the visible title', () => {
    // WCAG 2.5.3 Label in Name: an accessibilityLabel that differs from the on-screen title makes
    // the control harder to find by voice. AppButton already labels from the title.
    expect(source).toContain("accessibilityHint={t('reset.resendActionHint')}");
    const resendBlock = source.slice(source.indexOf('title={isResending'), source.indexOf('accessibilityHint={t(\'reset.resendActionHint\')}'));
    expect(resendBlock).not.toContain('accessibilityLabel');
  });

  it('presents its heading the way the rest of the flow presents headings', () => {
    // The heading no longer carries a hard line break: a break position chosen for English is
    // wrong in every other language. A header role and a font-scale cap replace it, matching
    // the sign-in screen.
    expect(source).toMatch(/<Text style=\{styles\.title\} maxFontSizeMultiplier=\{MAX_FONT_SCALE\.utility\} accessibilityRole="header">\{t\('reset\.title'\)\}<\/Text>/);
    expect(source).not.toContain("{'\\n'}");
  });

  it('announces the confirmation it produces', () => {
    expect(source).toMatch(/styles\.successText\} maxFontSizeMultiplier=\{MAX_FONT_SCALE\.utility\} accessibilityLiveRegion="polite"/);
  });

  it('keeps English ellipses where the source wrote three dots and the translations use one character', () => {
    const en = readCatalogue('en');
    for (const key of ['reset.actionInProgress', 'reset.resendActionInProgress']) {
      expect(required(en, 'auth.' + key, 'en'), key).toContain('...');
    }
    for (const lang of LANGUAGES.filter((l) => l !== 'en')) {
      const catalogue = readCatalogue(lang);
      for (const key of ['reset.actionInProgress', 'reset.resendActionInProgress']) {
        expect(required(catalogue, 'auth.' + key, lang), lang + ' ' + key).toContain('…');
      }
    }
  });
});
