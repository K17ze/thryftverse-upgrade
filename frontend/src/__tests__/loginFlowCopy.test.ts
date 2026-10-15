import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { namespaceT, setI18nLocale } from '../i18n/i18n';
import type { SupportedLocale } from '../i18n';
import {
  formatOtpErrorMessage,
  magicLinkInfoMessage,
  otpRequestInfoMessage,
  validateEmailForMagicLink,
  validateEmailForOtp,
  validateOtpCode,
  validateOtpTwoFactorInput,
  validatePasswordLogin,
} from '../components/login/loginViewModels';

/**
 * Round 38: the login flow itself - LoginScreen, its OTP and two-factor panels, the form and
 * submission hooks, and the plain message factory in loginViewModels.ts that produces every
 * validation sentence the flow can show.
 *
 * English copy was moved out of these files, not rewritten. Where a message was built by
 * concatenation ("{reason} Attempts left: {n}.", "at least 6 characters") it is now one
 * slotted key, and the tests below assert the assembled English is the original wording.
 */

const LANGUAGES: SupportedLocale[] = ['en', 'es', 'fr', 'de', 'ar', 'hi', 'zh', 'pt', 'ja', 'ru', 'tr', 'ko', 'id'];

// The English this flow produced before any of it was catalogued. Read out of the source at
// the time of the change and frozen here, so a later reword fails this file.
const AUTH_ENGLISH: Record<string, string> = {
  'login.title': 'Sign in',
  'login.emailLabel': 'Email',
  'login.emailPlaceholder': 'Enter your email',
  'login.passwordLabel': 'Password',
  'login.passwordPlaceholder': 'Enter your password',
  'login.forgotPassword': 'Forgot password?',
  'login.forgotPasswordHint': 'Opens password recovery flow',
  'login.action': 'Log In',
  'login.actionInProgress': 'Signing in...',
  'login.moreOptions': 'more options',
  'login.otpAction': 'Send OTP to Email',
  'login.otpActionInProgress': 'Sending OTP...',
  'login.otpActionHint': 'Sends a one-time code to your email so you can sign in without a password',
  'login.magicAction': 'Send Magic Link Instead',
  'login.magicActionInProgress': 'Sending magic link...',
  'login.magicActionHint': 'Sends a sign-in link to your email instead of a code',
  'login.otpFieldLabel': 'One-time code',
  'login.otpPlaceholder': 'Enter OTP',
  'login.verifyOtpAction': 'Verify OTP & Log In',
  'login.verifying': 'Verifying...',
  'login.otpRequired': 'Enter the OTP code from your email.',
  'login.otpSent': 'OTP sent to your email. Enter the code below.',
  'login.otpVerifyFailed': 'Unable to verify OTP right now.',
  'login.sendOtpFailed': 'Unable to send OTP right now.',
  'login.sendMagicFailed': 'Unable to send magic link right now.',
  'login.loginFailed': 'Unable to log in right now.',
  'login.failedWithAttempts': '{{message}} Attempts left: {{count}}.',
  'login.twoFactorContinue': 'Enter your authenticator code (or a recovery code) to continue.',
  'login.twoFactorRequired': 'Two-factor authentication is required. Enter the code from your authenticator app to continue.',
  'twoFactor.panelTitle': 'Two-factor authentication',
  'twoFactor.recoveryLabelOptional': 'Recovery code (optional)',
  'twoFactor.lostAccessHint': 'Lost access? Use a recovery code below instead.',
  'twoFactor.cancelLabel': 'Cancel two-factor',
  'twoFactor.cancelToOtpHint': 'Returns to the OTP input',
  'validation.fillBoth': 'Fill in both email and password.',
  'validation.emailRequired': 'Email is required.',
  'validation.passwordRequired': 'Password is required.',
  'validation.emailInvalid': 'Enter a valid email address.',
  'validation.passwordMin_one': 'Password must be at least {{count}} character.',
  'validation.passwordMin_other': 'Password must be at least {{count}} characters.',
  'validation.emailFirstForOtp': 'Enter your email first to receive an OTP code.',
  'validation.emailInvalidForOtp': 'Enter a valid email address before requesting OTP.',
  'validation.emailFirstForMagic': 'Enter your email first to request a magic link.',
  'validation.emailInvalidForMagic': 'Enter a valid email address before requesting a magic link.',
};

const COMMON_ENGLISH: Record<string, string> = {
  goBack: 'Go back',
  backHint: 'Returns to the previous screen',
};

const AUTH_KEYS = Object.keys(AUTH_ENGLISH);

// Words two languages genuinely share. Not an untranslated string - the same loanword.
const SHARED_WORDS: Record<string, SupportedLocale[]> = {
  'login.emailLabel': ['id'],
};

const readCatalogue = (lang: SupportedLocale) =>
  JSON.parse(readFileSync(new URL(`../i18n/locales/${lang}.json`, import.meta.url), 'utf8')) as Record<string, unknown>;

const readSource = (relative: string) => readFileSync(new URL(relative, import.meta.url), 'utf8');

const text = (catalogue: Record<string, unknown>, dotted: string, where: string): string => {
  let node: unknown = catalogue;
  for (const part of dotted.split('.')) {
    if (typeof node !== 'object' || node === null) break;
    node = (node as Record<string, unknown>)[part];
  }
  expect(typeof node, where + ' ' + dotted).toBe('string');
  return node as string;
};

const maybeLeaf = (catalogue: Record<string, unknown>, dotted: string): string | undefined => {
  let node: unknown = catalogue;
  for (const part of dotted.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
};

// What a plural key must contain, per language. i18next selects a key by CLDR category, so a
// language needs a form for every category its own grammar produces in the range this app can
// ask about - plus "_other", which is its guaranteed fallback. A form for a category the
// language cannot produce is dead data and is not allowed either.
const PROBE_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 20, 21, 100, 101, 102, 111, 999];
const CLDR_CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other'];
const keyRequiredIn = (lang: SupportedLocale, key: string): boolean => {
  const plural = key.match(/^(.*)_([a-z]+)$/);
  if (!plural || !CLDR_CATEGORIES.includes(plural[2])) return true;
  if (plural[2] === 'other') return true;
  const reachable: Set<string> = new Set(PROBE_COUNTS.map((n) => new Intl.PluralRules(lang).select(n)));
  return reachable.has(plural[2]);
};

const withLocale = async <T>(lang: SupportedLocale, run: () => T): Promise<T> => {
  await setI18nLocale(lang);
  try {
    return run();
  } finally {
    await setI18nLocale('en');
  }
};

const CODE_FILES = [
  '../screens/LoginScreen.tsx',
  '../components/login/LoginTwoFactorFields.tsx',
  '../components/login/LoginOtpSection.tsx',
  '../components/login/loginViewModels.ts',
  '../hooks/login/useLoginFormState.ts',
  '../hooks/login/useLoginSubmission.ts',
];

describe('login flow copy is catalogued in every supported language', () => {
  it('carries every key in all thirteen catalogues', () => {
    expect(AUTH_KEYS).toHaveLength(44);
    expect(Object.keys(COMMON_ENGLISH)).toHaveLength(2);
    for (const lang of LANGUAGES) {
      const catalogue = readCatalogue(lang);
      for (const key of AUTH_KEYS) {
        if (!keyRequiredIn(lang, key)) continue;
        text(catalogue, 'auth.' + key, lang);
      }
      for (const key of Object.keys(COMMON_ENGLISH)) text(catalogue, 'common.accessibility.' + key, lang);
    }
  });

  it('holds exactly the wording the flow already produced', () => {
    const en = readCatalogue('en');
    for (const key of AUTH_KEYS) expect(text(en, 'auth.' + key, 'en'), key).toBe(AUTH_ENGLISH[key]);
    for (const key of Object.keys(COMMON_ENGLISH)) {
      expect(text(en, 'common.accessibility.' + key, 'en'), key).toBe(COMMON_ENGLISH[key]);
    }
  });

  it('does not answer any other language in English', () => {
    for (const lang of LANGUAGES) {
      if (lang === 'en') continue;
      const catalogue = readCatalogue(lang);
      for (const key of AUTH_KEYS) {
        if ((SHARED_WORDS[key] ?? []).includes(lang)) continue;
        const value = maybeLeaf(catalogue, 'auth.' + key);
        if (value === undefined) continue;
        expect(value, lang + ' ' + key).not.toBe(AUTH_ENGLISH[key]);
      }
    }
  });

  it('keeps every slot, in every language, with nothing left in single braces', () => {
    const slots = (value: string) => [...value.matchAll(/\{\{[A-Za-z0-9_.]+\}\}/g)].map((m) => m[0]).sort().join('|');
    for (const lang of LANGUAGES) {
      const catalogue = readCatalogue(lang);
      for (const key of AUTH_KEYS) {
        const value = maybeLeaf(catalogue, 'auth.' + key);
        if (value === undefined) continue;
        const plural = key.match(/_(zero|one|two|few|many|other)$/);
        if (plural) {
          // A plural form either interpolates the number or, when that language spells small
          // numbers as words (Arabic's dual), it interpolates nothing. Both are allowed; the
          // resolution test is what proves the sentence actually renders.
          expect(value.includes('{{count}}') || !/\{\{/.test(value), lang + ' ' + key).toBe(true);
        } else {
          expect(slots(value), lang + ' ' + key).toBe(slots(AUTH_ENGLISH[key]));
        }
        expect(value, lang + ' ' + key).not.toMatch(/(^|[^{])\{\{?[A-Za-z0-9_.]+\}([^}]|$)/);
      }
    }
  });

  it('a password-length rule resolves in the reader language at every count that language asks for', async () => {
    // The screen path can only ever ask for the minimum length, so the counts a language's
    // grammar can produce are exercised through the same key the screens use.
    const COUNTS = [1, 2, 3, 4, 6, 8, 11, 21, 101, 111];
    const english: Record<number, string> = {};
    for (const count of COUNTS) {
      english[count] = await withLocale('en', () => namespaceT('auth')('validation.passwordMin', { count }));
    }
    const screenPath = await withLocale('en', () => validatePasswordLogin('someone@example.com', '123')!.passwordError);
    expect(screenPath).toBe('Password must be at least 6 characters.');

    for (const lang of LANGUAGES) {
      const resolved = await withLocale(lang, () => COUNTS.map((count) => namespaceT('auth')('validation.passwordMin', { count })));
      const inAppCopy = await withLocale(lang, () => validatePasswordLogin('someone@example.com', '123')!.passwordError);
      for (const value of resolved) {
        expect(value, lang).not.toContain('{{');
        expect(value, lang).not.toBe('');
        if (lang !== 'en') expect(value, lang).not.toContain('characters');
      }
      expect(inAppCopy, lang).not.toBe('');
      if (lang !== 'en') expect(inAppCopy, lang).not.toBe(english[6]);
    }
  });

  it('a plural form exists only for a grammar that can ask for it', () => {
    for (const lang of LANGUAGES) {
      const catalogue = readCatalogue(lang);
      for (const category of CLDR_CATEGORIES) {
        const key = 'validation.passwordMin_' + category;
        const value = maybeLeaf(catalogue, 'auth.' + key);
        if (keyRequiredIn(lang, key)) {
          expect(value, lang + ' needs ' + category).toBeDefined();
        } else {
          expect(value, lang + ' carries a plural form it cannot reach: ' + category).toBeUndefined();
        }
      }
    }
  });

  it('the old key name is gone from every catalogue', () => {
    for (const lang of LANGUAGES) {
      expect(maybeLeaf(readCatalogue(lang), 'auth.login.otpAttemptsLeft'), lang).toBeUndefined();
    }
  });

  it('the English assembled from the plural pair is the sentence the flow used before', async () => {
    const six = await withLocale('en', () => validatePasswordLogin('someone@example.com', '123')!.passwordError);
    expect(six).toBe('Password must be at least 6 characters.');
    const one = await withLocale('en', () => namespaceT('auth')('validation.passwordMin', { count: 1 }));
    expect(one).toBe('Password must be at least 1 character.');
  });

  it('an OTP failure carries the reason and the remaining attempts together', async () => {
    for (const lang of LANGUAGES) {
      const { reason, message } = await withLocale(lang, () => {
        const t = namespaceT('auth');
        return { reason: t('login.otpVerifyFailed'), message: formatOtpErrorMessage({ message: t('login.otpVerifyFailed'), attemptsRemaining: 3 }) };
      });
      expect(message, lang).toContain('3');
      expect(message, lang).not.toContain('{{count}}');
      expect(message, lang).not.toContain('{{message}}');
      // The reason the server gave is kept in whatever language it arrived in; only the
      // sentence around it belongs to the app.
      expect(message, lang).toContain(reason);
      if (lang !== 'en') expect(message, lang).not.toContain(AUTH_ENGLISH['login.otpVerifyFailed']);
      expect(message.length, lang).toBeGreaterThan(reason.length);
    }
  });

  it('validation failures and success signals answer in the language being read', async () => {
    for (const lang of ['es', 'fr', 'de', 'hi', 'ja', 'id'] as SupportedLocale[]) {
      const compared = await withLocale(lang, () => {
        const t = namespaceT('auth');
        return {
          expectations: {
            fillBoth: t('validation.fillBoth'),
            emailInvalidForOtp: t('validation.emailInvalidForOtp'),
            emailFirstForMagic: t('validation.emailFirstForMagic'),
            otpRequired: t('login.otpRequired'),
            recoveryRequired: t('twoFactor.recoveryRequired'),
            authenticatorRequired: t('twoFactor.authenticatorRequired'),
            otpSent: t('login.otpSent'),
          },
          produced: {
            bothEmpty: validatePasswordLogin('', '')!.errorMsg,
            badEmail: validateEmailForOtp('not-an-email'),
            noEmailForMagic: validateEmailForMagicLink(''),
            shortOtp: validateOtpCode('12'),
            noRecovery: validateOtpTwoFactorInput({ useRecovery: true, twoFactorCode: '', recoveryCode: '' }),
            noAuthenticator: validateOtpTwoFactorInput({ useRecovery: false, twoFactorCode: '12', recoveryCode: '' }),
            sent: otpRequestInfoMessage({}),
          },
        };
      });
      const { expectations, produced: results } = compared;
      expect(results.bothEmpty, lang).toBe(expectations.fillBoth);
      expect(results.badEmail, lang).toBe(expectations.emailInvalidForOtp);
      expect(results.noEmailForMagic, lang).toBe(expectations.emailFirstForMagic);
      expect(results.shortOtp, lang).toBe(expectations.otpRequired);
      expect(results.noRecovery, lang).toBe(expectations.recoveryRequired);
      expect(results.noAuthenticator, lang).toBe(expectations.authenticatorRequired);
      expect(results.sent, lang).toBe(expectations.otpSent);
      expect(results.bothEmpty, lang).not.toContain('Fill in both email and password.');
    }
  });

  it('the server-provided reason is kept, and only the sentence around it is translated', async () => {
    const reason = 'Challenge expired.';
    const withReason = await withLocale('de', () => formatOtpErrorMessage({ message: reason, attemptsRemaining: 2 }));
    expect(withReason).toContain(reason);
    expect(withReason).toContain('2');
    const plain = await withLocale('de', () => formatOtpErrorMessage({ message: reason }));
    expect(plain).toBe(reason);
    // The magic-link confirmation is whatever the backend said. It is not our copy to translate.
    expect(await withLocale('de', () => magicLinkInfoMessage({ message: reason }))).toBe(reason);
  });

  it('the login screens and hooks no longer hold the copy they hand to the catalogue', () => {
    const moved = [
      'Sign in',
      '"Email"',
      'Enter your email',
      'Enter your password',
      'Forgot password?',
      "'Log In'",
      'Signing in...',
      'more options',
      'Send OTP to Email',
      'Sending OTP...',
      'Send Magic Link Instead',
      'Sending magic link...',
      'One-time code',
      'Enter OTP',
      'Verify OTP & Log In',
      'Verify two-factor code',
      'Cancel two-factor',
      'Two-factor authentication<',
      'Recovery code (optional)',
      'Lost access? Use a recovery code below instead.',
      'Enter the code from your authenticator app to continue signing in.',
      'Enter the OTP code from your email.',
      'Enter your authenticator code (or a recovery code) to continue.',
      'Two-factor authentication is required.',
      'Fill in both email and password.',
      'Email is required.',
      'Password is required.',
      'Enter a valid email address.',
      'Password must be at least 6 characters.',
      'Enter the 6-digit code from your authenticator app.',
      'OTP sent to your email. Enter the code below.',
      'Unable to verify OTP right now.',
      'Unable to send OTP right now.',
      'Unable to send magic link right now.',
      'Unable to log in right now.',
      'Unable to verify two-factor code.',
      'Attempts left: ',
      'Send one-time passcode to email',
      'Verify OTP and log in',
      '"Go back"',
      'Returns to the previous screen',
    ];
    for (const file of CODE_FILES) {
      const source = readSource(file);
      for (const phrase of moved) {
        expect(source, file + ' still contains ' + phrase).not.toContain(phrase);
      }
    }
  });

  it('the 2FA panel reuses the labels the sign-in front door already had', () => {
    const en = readCatalogue('en');
    const panel = readSource('../components/login/LoginTwoFactorFields.tsx');
    expect(text(en, 'auth.twoFactor.authenticatorLabel', 'en')).toBe('Authenticator code');
    expect(text(en, 'auth.twoFactor.body', 'en')).toBe('Enter the code from your authenticator app to continue signing in.');
    expect(text(en, 'common.buttons.verify', 'en')).toBe('Verify');
    expect(text(en, 'common.buttons.cancel', 'en')).toBe('Cancel');
    // Reused, not duplicated: no second key for wording the app already had.
    expect(panel).not.toMatch(/title=\{isVerifying \?[^}]*'Verify'\}/);
    expect(panel).toContain("t('common:buttons.verify')");
    expect(panel).toContain("t('common:buttons.cancel')");
    expect(panel).toContain("t('twoFactor.authenticatorLabel')");
  });

  it('no translator is created at module scope in the plain modules', () => {
    for (const file of CODE_FILES) {
      expect(readSource(file)).not.toMatch(/^const \w+ = namespaceT\('auth'\);/m);
    }
  });

  it('the accessible name of every login button is the text printed on it', () => {
    const screen = readSource('../screens/LoginScreen.tsx');
    const otp = readSource('../components/login/LoginOtpSection.tsx');
    const twoFactor = readSource('../components/login/LoginTwoFactorFields.tsx');
    // AppButton derives accessibilityLabel from its title. Overriding it with a longer
    // description makes the announced name differ from the printed one (WCAG SC 2.5.3).
    expect(screen).not.toMatch(/accessibilityLabel="Log in"/);
    expect(screen).not.toMatch(/accessibilityLabel="Send one-time passcode to email"/);
    expect(otp).not.toMatch(/accessibilityLabel="Verify OTP and log in"/);
    expect(twoFactor).not.toMatch(/accessibilityLabel="Verify two-factor code"/);
    // Hints stay where the consequence of pressing is not obvious from the name.
    expect(screen).toContain("accessibilityHint={t('login.otpActionHint')}");
    expect(screen).toContain("accessibilityHint={t('login.magicActionHint')}");
    expect(twoFactor).toContain("accessibilityHint={t('twoFactor.cancelToOtpHint')}");
  });

  it('code-format masks stay as written, because they show a format rather than say something', () => {
    const twoFactor = readSource('../components/login/LoginTwoFactorFields.tsx');
    for (const mask of ['"123456"', '"000000"', '"ABCD-1234"', '"XXXX-XXXX-XXXX-XXXX"']) {
      expect(twoFactor, mask).toContain(mask);
    }
  });
});
